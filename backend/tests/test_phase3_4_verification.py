from datetime import date
from decimal import Decimal
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from alembic import command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient
import pymupdf
from sqlalchemy import create_engine, event, inspect, select
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_db
from app.core.config import BACKEND_ROOT, get_settings
from app.core.rate_limit import login_rate_limiter
from app.main import app
from app.models import Base, BusinessMembership
from app.services.verification_rules import (
    DocEvidence,
    FieldEvidence,
    LineItemEvidence,
    TransactionContextInput,
    evaluate_cross_document_verification,
)


def _fe(
    key: str,
    label: str,
    value: str | None,
    *,
    conf: float = 0.95,
    review_status: str = "pending",
    page: int = 1,
) -> FieldEvidence:
    return FieldEvidence(
        field_key=key,
        field_label=label,
        value=value,
        confidence=conf if value is not None else 0.0,
        review_status=review_status,
        source_page=page if value is not None else None,
    )


def _make_pdf(lines: list[str]) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    y = 64
    for line in lines:
        page.insert_text((54, y), line, fontsize=11)
        y += 18
    raw = doc.tobytes()
    doc.close()
    return raw


def _gemini_resp(payload: dict) -> MagicMock:
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "candidates": [{"content": {"parts": [{"text": json.dumps(payload)}]}}]
    }
    return resp


class Phase34RuleUnitTests(unittest.TestCase):
    """Pure deterministic unit tests for cross-document verification rules."""

    def _base_txn(self) -> TransactionContextInput:
        return TransactionContextInput(
            transaction_id="txn-1",
            transaction_code="TXN-2026-001",
            po_number="PO-2026-100",
            po_date=date(2026, 10, 1),
            invoice_number="INV-2026-100",
            invoice_date=date(2026, 10, 15),
            buyer_name="Acme Assemblies Ltd",
            buyer_gstin="27AABCA1234F1Z5",
            supplier_name="Shakti Forge Pvt Ltd",
            supplier_gstin="27AABCS4512K1Z8",
            claimed_amount=Decimal("118000.00"),
            currency="INR",
        )

    def _base_docs(
        self,
        *,
        dc1_delivered: str = "60",
        dc2_delivered: str = "40",
        grn_received: str = "100",
        inv_price: str = "1000.00",
        inv_grand_total: str = "118000.00",
        inv_date: str = "2026-10-15",
        inv_po_conf: float = 0.96,
        inv_po_review: str = "pending",
        include_grn: bool = True,
    ) -> list[DocEvidence]:
        po = DocEvidence(
            document_id="doc-po",
            title="PO #100",
            category="purchase_order",
            version_number=1,
            extraction_run_id="run-po",
            extraction_status="completed",
            extraction_review_status="pending_review",
            overall_confidence=0.96,
            fields={
                "document_number": _fe("document_number", "Document Number", "PO-2026-100"),
                "document_date": _fe("document_date", "Document Date", "2026-10-01"),
                "buyer_gstin": _fe("buyer_gstin", "Buyer GSTIN", "27AABCA1234F1Z5"),
                "supplier_gstin": _fe("supplier_gstin", "Supplier GSTIN", "27AABCS4512K1Z8"),
                "grand_total": _fe("grand_total", "Grand Total", "118000.00"),
            },
            line_items=[
                LineItemEvidence(
                    line_number=1,
                    product_code="SHA-401",
                    description="Precision Alloy Shaft",
                    quantity=Decimal("100"),
                    unit="Pcs",
                    unit_price=Decimal("1000.00"),
                    taxable_amount=Decimal("100000.00"),
                    gst_rate=Decimal("18"),
                    gst_amount=Decimal("18000.00"),
                    total_amount=Decimal("118000.00"),
                    delivered_quantity=None,
                    received_quantity=None,
                    confidence=0.96,
                    review_status="pending",
                    source_page=1,
                )
            ],
        )

        inv = DocEvidence(
            document_id="doc-inv",
            title="Tax Invoice #100",
            category="tax_invoice",
            version_number=1,
            extraction_run_id="run-inv",
            extraction_status="completed",
            extraction_review_status="pending_review",
            overall_confidence=0.96,
            fields={
                "document_number": _fe("document_number", "Document Number", "INV-2026-100"),
                "document_date": _fe("document_date", "Document Date", inv_date),
                "po_reference": _fe(
                    "po_reference",
                    "PO Reference",
                    "PO-2026-100",
                    conf=inv_po_conf,
                    review_status=inv_po_review,
                ),
                "buyer_gstin": _fe("buyer_gstin", "Buyer GSTIN", "27AABCA1234F1Z5"),
                "supplier_gstin": _fe("supplier_gstin", "Supplier GSTIN", "27AABCS4512K1Z8"),
                "taxable_amount": _fe("taxable_amount", "Taxable Amount", "100000.00"),
                "gst_total": _fe("gst_total", "Total GST", "18000.00"),
                "grand_total": _fe("grand_total", "Grand Total", inv_grand_total),
            },
            line_items=[
                LineItemEvidence(
                    line_number=1,
                    product_code="SHA-401",
                    description="Precision Alloy Shaft",
                    quantity=Decimal("100"),
                    unit="Pcs",
                    unit_price=Decimal(inv_price),
                    taxable_amount=Decimal("100000.00"),
                    gst_rate=Decimal("18"),
                    gst_amount=Decimal("18000.00"),
                    total_amount=Decimal(inv_grand_total),
                    delivered_quantity=None,
                    received_quantity=None,
                    confidence=0.96,
                    review_status="pending",
                    source_page=1,
                )
            ],
        )

        dc1 = DocEvidence(
            document_id="doc-dc1",
            title="Delivery Challan 1",
            category="delivery_challan",
            version_number=1,
            extraction_run_id="run-dc1",
            extraction_status="completed",
            extraction_review_status="pending_review",
            overall_confidence=0.92,
            fields={"document_number": _fe("document_number", "Document Number", "DC-1")},
            line_items=[
                LineItemEvidence(
                    line_number=1,
                    product_code="SHA-401",
                    description="Precision Alloy Shaft",
                    quantity=None,
                    unit="Pcs",
                    unit_price=None,
                    taxable_amount=None,
                    gst_rate=None,
                    gst_amount=None,
                    total_amount=None,
                    delivered_quantity=Decimal(dc1_delivered),
                    received_quantity=None,
                    confidence=0.92,
                    review_status="pending",
                    source_page=1,
                )
            ],
        )

        dc2 = DocEvidence(
            document_id="doc-dc2",
            title="Delivery Challan 2",
            category="delivery_challan",
            version_number=1,
            extraction_run_id="run-dc2",
            extraction_status="completed",
            extraction_review_status="pending_review",
            overall_confidence=0.92,
            fields={"document_number": _fe("document_number", "Document Number", "DC-2")},
            line_items=[
                LineItemEvidence(
                    line_number=1,
                    product_code="SHA-401",
                    description="Precision Alloy Shaft",
                    quantity=None,
                    unit="Pcs",
                    unit_price=None,
                    taxable_amount=None,
                    gst_rate=None,
                    gst_amount=None,
                    total_amount=None,
                    delivered_quantity=Decimal(dc2_delivered),
                    received_quantity=None,
                    confidence=0.92,
                    review_status="pending",
                    source_page=1,
                )
            ],
        )

        docs = [po, inv, dc1, dc2]
        if include_grn:
            docs.append(
                DocEvidence(
                    document_id="doc-grn",
                    title="GRN #1",
                    category="goods_receipt_note",
                    version_number=1,
                    extraction_run_id="run-grn",
                    extraction_status="completed",
                    extraction_review_status="pending_review",
                    overall_confidence=0.92,
                    fields={"document_number": _fe("document_number", "Document Number", "GRN-1")},
                    line_items=[
                        LineItemEvidence(
                            line_number=1,
                            product_code="SHA-401",
                            description="Precision Alloy Shaft",
                            quantity=None,
                            unit="Pcs",
                            unit_price=None,
                            taxable_amount=None,
                            gst_rate=None,
                            gst_amount=None,
                            total_amount=None,
                            delivered_quantity=Decimal("100"),
                            received_quantity=Decimal(grn_received),
                            confidence=0.92,
                            review_status="pending",
                            source_page=1,
                        )
                    ],
                )
            )
        return docs

    def test_full_three_way_match_with_two_challans(self) -> None:
        result = evaluate_cross_document_verification(self._base_txn(), self._base_docs())
        self.assertEqual(result.overall_status, "verified")
        self.assertEqual(len(result.line_comparisons), 1)
        line = result.line_comparisons[0]
        self.assertEqual(line.match_status, "matched")
        self.assertEqual(line.cumulative_delivered_qty, Decimal("100"))
        self.assertEqual(line.grn_received_qty, Decimal("100"))

    def test_partial_delivery_and_short_grn_and_price_mismatch(self) -> None:
        partial_res = evaluate_cross_document_verification(
            self._base_txn(),
            self._base_docs(dc1_delivered="60", dc2_delivered="20", grn_received="80"),
        )
        self.assertEqual(partial_res.overall_status, "attention_required")
        self.assertEqual(partial_res.line_comparisons[0].match_status, "partial")

        short_res = evaluate_cross_document_verification(
            self._base_txn(),
            self._base_docs(grn_received="94"),
        )
        self.assertEqual(short_res.overall_status, "mismatch_detected")
        codes = {f.rule_code: f for f in short_res.findings}
        self.assertEqual(codes["CHALLAN_VS_GRN_RECEIPT"].status, "fail")

        price_res = evaluate_cross_document_verification(
            self._base_txn(),
            self._base_docs(inv_price="1250.00", inv_grand_total="135000.00", inv_date="2026-09-25"),
        )
        self.assertEqual(price_res.overall_status, "mismatch_detected")
        p_codes = {f.rule_code: f for f in price_res.findings}
        self.assertEqual(p_codes["PO_VS_INV_LINE_PRICING"].status, "fail")
        self.assertEqual(p_codes["INV_VS_PO_AMOUNT"].status, "fail")
        self.assertEqual(p_codes["INV_ARITHMETIC_CHECK"].status, "fail")
        self.assertEqual(p_codes["CHRONOLOGY_PO_VS_INVOICE"].status, "fail")

    def test_missing_doc_uncertain_extraction_and_human_correction(self) -> None:
        missing_grn = evaluate_cross_document_verification(
            self._base_txn(),
            self._base_docs(include_grn=False),
        )
        self.assertEqual(missing_grn.overall_status, "incomplete")
        m_codes = {f.rule_code: f for f in missing_grn.findings}
        self.assertEqual(m_codes["COMPLETENESS_GOODS_RECEIPT_NOTE"].status, "missing")

        uncertain_res = evaluate_cross_document_verification(
            self._base_txn(),
            self._base_docs(inv_po_conf=0.52, inv_po_review="pending"),
        )
        self.assertEqual(uncertain_res.overall_status, "attention_required")
        u_codes = {f.rule_code: f for f in uncertain_res.findings}
        self.assertEqual(u_codes["PO_INV_REFERENCE_MATCH"].status, "uncertain")

        human_fixed = evaluate_cross_document_verification(
            self._base_txn(),
            self._base_docs(inv_po_conf=0.52, inv_po_review="corrected"),
        )
        self.assertEqual(human_fixed.overall_status, "verified")


class Phase34VerificationApiTests(unittest.TestCase):
    """End-to-end API, DB persistence, staleness, isolation, and Alembic migration tests."""

    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._db_path = Path(self._tmpdir.name) / "test_phase3_4.db"
        self._storage_dir = Path(self._tmpdir.name) / "vault" / "documents"

        self.engine = create_engine(
            f"sqlite:///{self._db_path.as_posix()}",
            connect_args={"check_same_thread": False},
        )

        @event.listens_for(self.engine, "connect")
        def _fk_on(dbapi_conn, _record) -> None:
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        Base.metadata.create_all(bind=self.engine)
        self.TestSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=self.engine)

        def override_get_db():
            db = self.TestSessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_get_db
        login_rate_limiter.clear_all()

        self._settings = get_settings()
        self._orig_storage = self._settings.document_storage_dir
        self._orig_key = self._settings.gemini_api_key
        self._settings.document_storage_dir = str(self._storage_dir)
        self._settings.gemini_api_key = "test-phase3-4-key"

    def tearDown(self) -> None:
        self._settings.document_storage_dir = self._orig_storage
        self._settings.gemini_api_key = self._orig_key
        app.dependency_overrides.clear()
        login_rate_limiter.clear_all()
        self.engine.dispose()
        self._tmpdir.cleanup()

    def _register_and_txn(self, email: str, name: str) -> tuple[TestClient, str, dict, str]:
        client = TestClient(app)
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Verify Owner",
                "business_name": name,
                "email": email,
                "password": "StrongPassword123",
                "confirm_password": "StrongPassword123",
                "accept_terms": True,
            },
        )
        self.assertEqual(reg.status_code, 201, reg.text)
        csrf = reg.json()["csrf_token"]
        tx = client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf},
            json={
                "title": "Verification Lot",
                "buyer_name": "Acme Buyer",
                "po_number": "PO-100",
                "po_date": "2026-10-01",
                "invoice_number": f"INV-{email.split('@')[0]}",
                "invoice_date": "2026-10-10",
                "claimed_amount": "11800.00",
                "currency": "INR",
                "status": "active",
            },
        )
        self.assertEqual(tx.status_code, 201, tx.text)
        return client, csrf, reg.json(), tx.json()["id"]

    def test_verify_stale_detection_correction_and_security(self) -> None:
        client_a, csrf_a, reg_a, txn_id = self._register_and_txn("owner@verify.in", "Verify Works")

        po_pdf = _make_pdf(["PURCHASE ORDER PO-100", "Item A 10 Pcs 1000.00 Total 11800.00"])
        inv_pdf = _make_pdf(["TAX INVOICE INV-100", "PO Ref PO-999", "Item A 10 Pcs 1000.00 Total 11800.00"])

        up_po = client_a.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf_a},
            files={"file": ("po.pdf", po_pdf, "application/pdf")},
            data={"category": "purchase_order"},
        )
        up_inv = client_a.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf_a},
            files={"file": ("inv.pdf", inv_pdf, "application/pdf")},
            data={"category": "tax_invoice"},
        )
        po_id = up_po.json()["id"]
        inv_id = up_inv.json()["id"]

        po_payload = {
            "document_number": {"value": "PO-100", "confidence": 0.96, "source_page": 1, "source_snippet": "PO-100"},
            "document_date": {"value": "2026-10-01", "confidence": 0.96, "source_page": 1, "source_snippet": "2026-10-01"},
            "grand_total": {"value": "11800.00", "confidence": 0.96, "source_page": 1, "source_snippet": "11800.00"},
            "line_items": [
                {"line_number": 1, "product_code": "ITM-A", "description": "Item A", "quantity": "10", "unit": "Pcs", "unit_price": "1000.00", "taxable_amount": "10000.00", "gst_amount": "1800.00", "total_amount": "11800.00", "confidence": 0.95, "source_page": 1}
            ],
        }
        inv_payload = {
            "document_number": {"value": "INV-100", "confidence": 0.96, "source_page": 1, "source_snippet": "INV-100"},
            "document_date": {"value": "2026-10-10", "confidence": 0.96, "source_page": 1, "source_snippet": "2026-10-10"},
            "po_reference": {"value": "PO-999", "confidence": 0.96, "source_page": 1, "source_snippet": "PO-999"},
            "taxable_amount": {"value": "10000.00", "confidence": 0.96, "source_page": 1, "source_snippet": "10000.00"},
            "gst_total": {"value": "1800.00", "confidence": 0.96, "source_page": 1, "source_snippet": "1800.00"},
            "grand_total": {"value": "11800.00", "confidence": 0.96, "source_page": 1, "source_snippet": "11800.00"},
            "line_items": po_payload["line_items"],
        }

        with patch(
            "app.services.ai_extraction_service._http_post",
            side_effect=[_gemini_resp(po_payload), _gemini_resp(inv_payload)],
        ):
            client_a.post(f"/api/v1/documents/{po_id}/extract", headers={"X-CSRF-Token": csrf_a})
            inv_ext = client_a.post(f"/api/v1/documents/{inv_id}/extract", headers={"X-CSRF-Token": csrf_a}).json()

        # Run initial verification -> PO reference mismatch detected
        v1 = client_a.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf_a})
        self.assertEqual(v1.status_code, 200, v1.text)
        v1_body = v1.json()
        self.assertEqual(v1_body["overall_status"], "mismatch_detected")
        self.assertFalse(v1_body["is_stale"])

        # Human corrects Invoice's PO reference from PO-999 -> PO-100
        po_ref_field = next(f for f in inv_ext["fields"] if f["field_key"] == "po_reference")
        client_a.patch(
            f"/api/v1/extractions/{inv_ext['id']}/fields/{po_ref_field['id']}",
            headers={"X-CSRF-Token": csrf_a},
            json={"corrected_value": "PO-100", "review_status": "corrected"},
        )

        # Latest verification run is now flagged stale!
        stale_get = client_a.get(f"/api/v1/transactions/{txn_id}/verification").json()
        self.assertTrue(stale_get["is_stale"])

        # Re-run verification -> PO reference mismatch clears!
        v2 = client_a.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf_a}).json()
        self.assertFalse(v2["is_stale"])
        v2_findings = {f["rule_code"]: f for f in v2["findings"]}
        self.assertEqual(v2_findings["PO_INV_REFERENCE_MATCH"]["status"], "pass")

        # Overview & History endpoints
        self.assertEqual(len(client_a.get(f"/api/v1/transactions/{txn_id}/verifications").json()["runs"]), 2)
        overview = client_a.get("/api/v1/verification/overview").json()
        self.assertEqual(overview["total_transactions"], 1)

        # CSRF & Cross-business isolation & Member role authorization
        self.assertEqual(client_a.post(f"/api/v1/transactions/{txn_id}/verify").status_code, 403)

        client_b, csrf_b, _, _ = self._register_and_txn("beta@verify.in", "Beta Works")
        self.assertEqual(client_b.get(f"/api/v1/transactions/{txn_id}/verification").status_code, 404)
        self.assertEqual(client_b.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf_b}).status_code, 404)

        with self.TestSessionLocal() as db:
            m = db.scalar(select(BusinessMembership).where(BusinessMembership.business_id == reg_a["business"]["id"]))
            assert m is not None
            m.role = "member"
            db.commit()

        self.assertEqual(client_a.get(f"/api/v1/transactions/{txn_id}/verification").status_code, 200)
        self.assertEqual(client_a.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf_a}).status_code, 403)

    def test_alembic_phase3_4_migration_upgrade_and_downgrade(self) -> None:
        with tempfile.TemporaryDirectory() as mig_dir:
            mig_db = Path(mig_dir) / "mig_phase3_4.db"
            db_url = f"sqlite:///{mig_db.as_posix()}"
            alembic_cfg = AlembicConfig(str(BACKEND_ROOT / "alembic.ini"))
            alembic_cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))

            with patch.dict("os.environ", {"DATABASE_URL": db_url}):
                get_settings.cache_clear()
                try:
                    command.upgrade(alembic_cfg, "head")
                    eng = create_engine(db_url)
                    try:
                        tables = set(inspect(eng).get_table_names())
                        self.assertTrue(
                            {
                                "verification_runs",
                                "verification_findings",
                                "verification_line_comparisons",
                            }.issubset(tables)
                        )
                    finally:
                        eng.dispose()

                    command.downgrade(alembic_cfg, "d15d2f3bf652")
                    eng2 = create_engine(db_url)
                    try:
                        tables_after = set(inspect(eng2).get_table_names())
                        self.assertNotIn("verification_runs", tables_after)
                        self.assertNotIn("verification_findings", tables_after)
                        self.assertNotIn("verification_line_comparisons", tables_after)
                    finally:
                        eng2.dispose()

                    command.upgrade(alembic_cfg, "head")
                finally:
                    get_settings.cache_clear()

    def test_incomplete_verification_propagates_to_analytics_and_agent(self) -> None:
        client, csrf, _reg, txn_id = self._register_and_txn("inc@verify.in", "Incomplete Check LLP")
        ver = client.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf})
        self.assertEqual(ver.status_code, 200, ver.text)
        self.assertEqual(ver.json()["overall_status"], "incomplete")

        analytics = client.get("/api/v1/transactions/analytics?range=30d")
        self.assertEqual(analytics.status_code, 200, analytics.text)
        abody = analytics.json()
        self.assertEqual(abody["incomplete_claims"], 1)
        self.assertEqual(abody["attention_claims"], 1)
        self.assertEqual(abody["pending_claims"], 0)
        self.assertEqual(abody["recent_transactions"][0]["verification_status"], "incomplete")

        agent_sum = client.get(f"/api/v1/transactions/{txn_id}/agent/summary")
        self.assertEqual(agent_sum.status_code, 200, agent_sum.text)
        self.assertEqual(agent_sum.json()["verification_status"], "incomplete")

        from types import SimpleNamespace
        from app.schemas.agent import AgentSummaryResponse
        from app.services.agent_service import _build_analytical_dossier

        summary_model = AgentSummaryResponse.model_validate(agent_sum.json())
        fake_ctx = SimpleNamespace(
            summary=summary_model,
            verification_is_stale=False,
        )
        tx_snap, _, _, conclusion = _build_analytical_dossier(fake_ctx)  # type: ignore[arg-type]
        self.assertEqual(tx_snap.verification_status, "Incomplete Evidence")
        self.assertEqual(conclusion, "Incomplete Evidence")
