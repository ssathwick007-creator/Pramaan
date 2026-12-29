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
from app.core.rate_limit import agent_rate_limiter, login_rate_limiter
from app.main import app
from app.models import Base, BusinessMembership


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


def _gemini_json_resp(payload: dict) -> MagicMock:
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "candidates": [{"content": {"parts": [{"text": json.dumps(payload)}]}}]
    }
    return resp


def _doc_payload(
    *,
    doc_number: str,
    doc_date: str,
    po_ref: str = "PO-2026-600",
    inv_ref: str | None = None,
    subtotal: str | None = "100000.00",
    gst_amount: str | None = "18000.00",
    grand_total: str | None = "118000.00",
    qty: str = "100",
    unit_price: str | None = "1000.00",
    delivered_qty: str | None = None,
    received_qty: str | None = None,
    doc_number_conf: float = 0.98,
    qty_conf: float = 0.97,
) -> dict:
    def _f(val: str | None, conf: float = 0.96, page: int = 1) -> dict:
        return {
            "value": val,
            "confidence": conf if val is not None else 0.0,
            "source_page": page if val is not None else None,
            "source_snippet": val,
        }

    return {
        "document_number": _f(doc_number, doc_number_conf),
        "document_date": _f(doc_date),
        "po_reference": _f(po_ref),
        "invoice_reference": _f(inv_ref),
        "buyer_name": _f("Kaveri Heavy Engineering"),
        "buyer_gstin": _f("27AABCK1234F1Z5"),
        "supplier_name": _f("Apex Precision Works"),
        "supplier_gstin": _f(None),
        "currency": _f("INR"),
        "taxable_amount": _f(subtotal),
        "gst_total": _f(gst_amount),
        "cgst_amount": _f(None),
        "sgst_amount": _f(None),
        "igst_amount": _f(gst_amount),
        "grand_total": _f(grand_total),
        "payment_terms": _f("Net 30"),
        "total_delivered_quantity": _f(delivered_qty),
        "total_received_quantity": _f(received_qty),
        "line_items": [
            {
                "line_number": 1,
                "product_code": "VLV-100",
                "description": "Precision Industrial Valve",
                "quantity": qty,
                "unit": "PCS",
                "unit_price": unit_price,
                "taxable_amount": subtotal,
                "gst_rate": "18" if gst_amount else None,
                "gst_amount": gst_amount,
                "total_amount": grand_total,
                "delivered_quantity": delivered_qty,
                "received_quantity": received_qty,
                "confidence": qty_conf,
                "source_page": 1,
                "source_snippet": "Precision Industrial Valve",
            }
        ],
    }


class Phase36ReadinessEngineTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._db_path = Path(self._tmpdir.name) / "test_phase3_6.db"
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
        agent_rate_limiter.clear_all()

        self._settings = get_settings()
        self._orig_storage = self._settings.document_storage_dir
        self._orig_key = self._settings.gemini_api_key
        self._orig_retries = self._settings.extraction_max_retries
        self._settings.document_storage_dir = str(self._storage_dir)
        self._settings.gemini_api_key = "test-phase3-6-key"
        self._settings.extraction_max_retries = 1

    def tearDown(self) -> None:
        self._settings.document_storage_dir = self._orig_storage
        self._settings.gemini_api_key = self._orig_key
        self._settings.extraction_max_retries = self._orig_retries
        app.dependency_overrides.clear()
        login_rate_limiter.clear_all()
        agent_rate_limiter.clear_all()
        self.engine.dispose()
        self._tmpdir.cleanup()

    def _register_and_txn(
        self,
        email: str,
        business_name: str,
        *,
        invoice_no: str = "INV-2026-600",
    ) -> tuple[TestClient, str, dict, str]:
        client = TestClient(app)
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Readiness Owner",
                "business_name": business_name,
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
                "title": "Industrial Valves Batch 6",
                "buyer_name": "Kaveri Heavy Engineering",
                "buyer_gstin": "27AABCK1234F1Z5",
                "po_number": "PO-2026-600",
                "po_date": "2026-10-01",
                "invoice_number": invoice_no,
                "invoice_date": "2026-10-15",
                "claimed_amount": "118000.00",
                "currency": "INR",
                "status": "active",
            },
        )
        self.assertEqual(tx.status_code, 201, tx.text)
        return client, csrf, reg.json(), tx.json()["id"]

    def _upload_and_extract(
        self,
        client: TestClient,
        csrf: str,
        txn_id: str,
        *,
        category: str,
        filename: str,
        payload: dict,
        lines: list[str] | None = None,
    ) -> tuple[str, dict]:
        up = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={
                "file": (
                    filename,
                    _make_pdf(
                        lines
                        or [
                            f"PRAMAAN Trade Document {filename} for PO-2026-600",
                            "Buyer: Kaveri Heavy Engineering | Supplier: Apex Precision Works",
                            "Line 1: Precision Industrial Valve VLV-100 PCS INR 118000.00",
                        ]
                    ),
                    "application/pdf",
                )
            },
            data={"category": category},
        )
        self.assertEqual(up.status_code, 201, up.text)
        doc_id = up.json()["id"]
        with patch(
            "app.services.ai_extraction_service._http_post",
            return_value=_gemini_json_resp(payload),
        ):
            ext = client.post(
                f"/api/v1/documents/{doc_id}/extract",
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(ext.status_code, 200, ext.text)
        return doc_id, ext.json()

    def test_empty_missing_grn_partial_multiple_dc_and_ready_lifecycle_with_history(self) -> None:
        client, csrf, _reg, txn_id = self._register_and_txn(
            "readiness1@example.com", "Apex Precision Works"
        )

        # 1. Empty transaction -> INSUFFICIENT_INFORMATION
        r_empty = client.get(f"/api/v1/transactions/{txn_id}/readiness")
        self.assertEqual(r_empty.status_code, 200, r_empty.text)
        empty_data = r_empty.json()
        self.assertEqual(empty_data["readiness_status"], "INSUFFICIENT_INFORMATION")
        self.assertIsNone(empty_data["quantity_reconciliation"]["ordered_total"])
        self.assertIsNone(empty_data["quantity_reconciliation"]["received_total"])
        self.assertIn("approval", empty_data["non_approval_disclaimer"].lower())

        # Record historical checkpoint 1 (INSUFFICIENT_INFORMATION)
        c1 = client.post(
            f"/api/v1/transactions/{txn_id}/readiness/assess",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(c1.status_code, 200, c1.text)
        self.assertEqual(len(c1.json()["assessment_history"]), 1)
        self.assertEqual(
            c1.json()["assessment_history"][0]["readiness_status"],
            "INSUFFICIENT_INFORMATION",
        )

        # 2. Upload PO (100), Invoice (100), DC-1 (60), DC-2 (40), verify with GRN missing
        # -> Zero confirmed mismatches, but GRN missing -> INSUFFICIENT_INFORMATION
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="purchase_order",
            filename="po.pdf",
            payload=_doc_payload(doc_number="PO-2026-600", doc_date="2026-10-01", qty="100"),
        )
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="tax_invoice",
            filename="inv.pdf",
            payload=_doc_payload(
                doc_number="INV-2026-600",
                doc_date="2026-10-15",
                inv_ref="INV-2026-600",
                qty="100",
            ),
        )
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="delivery_challan",
            filename="dc1.pdf",
            payload=_doc_payload(
                doc_number="DC-001",
                doc_date="2026-10-10",
                subtotal=None,
                gst_amount=None,
                grand_total=None,
                unit_price=None,
                qty="60",
                delivered_qty="60",
            ),
        )

        # With DC-1 (60) only and no GRN yet -> verify gives warning for partial delivery (60 < 100) -> ACTION_REQUIRED
        v1 = client.post(
            f"/api/v1/transactions/{txn_id}/verify",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(v1.status_code, 200, v1.text)
        r_partial = client.get(f"/api/v1/transactions/{txn_id}/readiness")
        self.assertEqual(r_partial.status_code, 200, r_partial.text)
        partial_data = r_partial.json()
        self.assertEqual(partial_data["readiness_status"], "ACTION_REQUIRED")
        self.assertEqual(partial_data["quantity_reconciliation"]["ordered_total"], "100")
        self.assertEqual(partial_data["quantity_reconciliation"]["delivered_total"], "60")
        self.assertIsNone(partial_data["quantity_reconciliation"]["received_total"])

        # Add DC-2 (40) so cumulative delivered == 100, re-verify while GRN still missing
        # -> Zero mismatches, missing GRN -> INSUFFICIENT_INFORMATION
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="delivery_challan",
            filename="dc2.pdf",
            payload=_doc_payload(
                doc_number="DC-002",
                doc_date="2026-10-12",
                subtotal=None,
                gst_amount=None,
                grand_total=None,
                unit_price=None,
                qty="40",
                delivered_qty="40",
            ),
        )
        # Immediately after adding DC-2 before re-verify, verification is stale -> ACTION_REQUIRED
        r_stale = client.get(f"/api/v1/transactions/{txn_id}/readiness")
        self.assertEqual(r_stale.status_code, 200)
        self.assertTrue(r_stale.json()["verification_freshness"]["is_stale"])
        self.assertEqual(r_stale.json()["readiness_status"], "ACTION_REQUIRED")

        # Re-verify with DC1(60) + DC2(40) = 100, GRN still missing -> INSUFFICIENT_INFORMATION
        v2 = client.post(
            f"/api/v1/transactions/{txn_id}/verify",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(v2.status_code, 200)
        r_missing_grn = client.get(f"/api/v1/transactions/{txn_id}/readiness")
        self.assertEqual(r_missing_grn.status_code, 200)
        self.assertEqual(r_missing_grn.json()["readiness_status"], "INSUFFICIENT_INFORMATION")
        self.assertEqual(r_missing_grn.json()["quantity_reconciliation"]["delivered_total"], "100")
        self.assertIsNone(r_missing_grn.json()["quantity_reconciliation"]["received_total"])

        # Upload GRN (100) and verify -> READY_FOR_REVIEW
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="goods_receipt_note",
            filename="grn.pdf",
            payload=_doc_payload(
                doc_number="GRN-001",
                doc_date="2026-10-14",
                subtotal=None,
                gst_amount=None,
                grand_total=None,
                unit_price=None,
                qty="100",
                received_qty="100",
            ),
        )
        v3 = client.post(
            f"/api/v1/transactions/{txn_id}/verify",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(v3.status_code, 200, v3.text)
        self.assertEqual(v3.json()["overall_status"], "verified")

        c2 = client.post(
            f"/api/v1/transactions/{txn_id}/readiness/assess",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(c2.status_code, 200, c2.text)
        ready_data = c2.json()
        self.assertEqual(ready_data["readiness_status"], "READY_FOR_REVIEW")
        self.assertFalse(ready_data["verification_freshness"]["is_stale"])
        self.assertEqual(ready_data["discrepancy_count"], 0)
        self.assertEqual(ready_data["missing_evidence_count"], 0)
        self.assertEqual(ready_data["uncertain_count"], 0)
        self.assertEqual(ready_data["quantity_reconciliation"]["received_total"], "100")
        self.assertEqual(len(ready_data["assessment_history"]), 2)
        self.assertEqual(ready_data["assessment_history"][0]["readiness_status"], "READY_FOR_REVIEW")
        self.assertEqual(
            ready_data["assessment_history"][1]["readiness_status"],
            "INSUFFICIENT_INFORMATION",
        )

        # Portfolio overview reflects counts accurately
        ov = client.get("/api/v1/readiness/overview")
        self.assertEqual(ov.status_code, 200, ov.text)
        self.assertEqual(ov.json()["total_transactions"], 1)
        self.assertEqual(ov.json()["ready_for_review_count"], 1)
        self.assertEqual(ov.json()["action_required_count"], 0)
        self.assertEqual(ov.json()["insufficient_information_count"], 0)

    def test_low_confidence_human_correction_and_invoice_mismatch(self) -> None:
        client, csrf, _reg, txn_id = self._register_and_txn(
            "readiness2@example.com", "Precision Gears Pvt Ltd"
        )
        # Upload PO cleanly
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="purchase_order",
            filename="po.pdf",
            payload=_doc_payload(doc_number="PO-2026-600", doc_date="2026-10-01", qty="100"),
        )
        # Invoice has low-confidence PO ref (0.45) AND wrong unit price (1200 instead of 1000)
        inv_payload = _doc_payload(
            doc_number="INV-2026-600",
            doc_date="2026-10-15",
            inv_ref="INV-2026-600",
            qty="100",
            unit_price="1200.00",
            subtotal="120000.00",
            gst_amount="21600.00",
            grand_total="141600.00",
        )
        inv_payload["po_reference"] = {
            "value": "PO-WRONG",
            "confidence": 0.45,
            "source_page": 1,
            "source_snippet": "PO-WRONG",
        }
        _inv_doc_id, inv_ext = self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="tax_invoice",
            filename="inv.pdf",
            payload=inv_payload,
        )
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="delivery_challan",
            filename="dc.pdf",
            payload=_doc_payload(
                doc_number="DC-10",
                doc_date="2026-10-12",
                subtotal=None,
                gst_amount=None,
                grand_total=None,
                unit_price=None,
                qty="100",
                delivered_qty="100",
            ),
        )
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="goods_receipt_note",
            filename="grn.pdf",
            payload=_doc_payload(
                doc_number="GRN-10",
                doc_date="2026-10-14",
                subtotal=None,
                gst_amount=None,
                grand_total=None,
                unit_price=None,
                qty="100",
                received_qty="100",
            ),
        )
        client.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf})

        r1 = client.get(f"/api/v1/transactions/{txn_id}/readiness")
        self.assertEqual(r1.status_code, 200)
        d1 = r1.json()
        self.assertEqual(d1["readiness_status"], "ACTION_REQUIRED")
        self.assertGreater(d1["uncertain_count"], 0)
        self.assertGreater(d1["discrepancy_count"], 0)

        # Human corrects PO ref, unit price, and totals back to matching values -> re-verify -> READY_FOR_REVIEW
        run_id = inv_ext["id"]
        po_ref_field = next(f for f in inv_ext["fields"] if f["field_key"] == "po_reference")
        sub_field = next(f for f in inv_ext["fields"] if f["field_key"] == "taxable_amount")
        gst_field = next(f for f in inv_ext["fields"] if f["field_key"] == "gst_total")
        igst_field = next(f for f in inv_ext["fields"] if f["field_key"] == "igst_amount")
        gt_field = next(f for f in inv_ext["fields"] if f["field_key"] == "grand_total")
        li_id = inv_ext["line_items"][0]["id"]

        for fid, val in [
            (po_ref_field["id"], "PO-2026-600"),
            (sub_field["id"], "100000.00"),
            (gst_field["id"], "18000.00"),
            (igst_field["id"], "18000.00"),
            (gt_field["id"], "118000.00"),
        ]:
            patch_f = client.patch(
                f"/api/v1/extractions/{run_id}/fields/{fid}",
                headers={"X-CSRF-Token": csrf},
                json={"review_status": "corrected", "corrected_value": val},
            )
            self.assertEqual(patch_f.status_code, 200, patch_f.text)

        patch_li = client.patch(
            f"/api/v1/extractions/{run_id}/line-items/{li_id}",
            headers={"X-CSRF-Token": csrf},
            json={
                "review_status": "corrected",
                "unit_price": "1000.00",
                "taxable_amount": "100000.00",
                "gst_amount": "18000.00",
                "total_amount": "118000.00",
            },
        )
        self.assertEqual(patch_li.status_code, 200, patch_li.text)

        # Before re-verify, readiness reflects stale verification -> ACTION_REQUIRED
        r_mid = client.get(f"/api/v1/transactions/{txn_id}/readiness")
        self.assertEqual(r_mid.status_code, 200)
        self.assertTrue(r_mid.json()["verification_freshness"]["is_stale"])
        self.assertEqual(r_mid.json()["readiness_status"], "ACTION_REQUIRED")

        # Re-verify -> READY_FOR_REVIEW
        v_clean = client.post(
            f"/api/v1/transactions/{txn_id}/verify",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(v_clean.status_code, 200, v_clean.text)
        r_final = client.get(f"/api/v1/transactions/{txn_id}/readiness")
        self.assertEqual(r_final.status_code, 200)
        self.assertEqual(r_final.json()["readiness_status"], "READY_FOR_REVIEW")
        self.assertGreaterEqual(r_final.json()["human_corrected_count"], 1)

    def test_security_unauth_csrf_rbac_and_cross_business_isolation(self) -> None:
        c1, csrf1, _r1, txn1 = self._register_and_txn(
            "biz1_readiness@example.com", "Supplier Alpha"
        )
        c2, csrf2, reg2, _txn2 = self._register_and_txn(
            "biz2_readiness@example.com", "Supplier Beta", invoice_no="INV-2026-999"
        )

        # Unauthenticated rejected
        anon = TestClient(app)
        self.assertEqual(anon.get("/api/v1/readiness/overview").status_code, 401)
        self.assertEqual(anon.get(f"/api/v1/transactions/{txn1}/readiness").status_code, 401)
        self.assertEqual(anon.post(f"/api/v1/transactions/{txn1}/readiness/assess").status_code, 401)

        # Missing CSRF rejected on mutation
        self.assertEqual(
            c1.post(f"/api/v1/transactions/{txn1}/readiness/assess").status_code,
            403,
        )

        # Cross-business isolation returns 404
        self.assertEqual(c2.get(f"/api/v1/transactions/{txn1}/readiness").status_code, 404)
        self.assertEqual(
            c2.post(
                f"/api/v1/transactions/{txn1}/readiness/assess",
                headers={"X-CSRF-Token": csrf2},
            ).status_code,
            404,
        )

        # Member role can read readiness overview/detail but cannot record checkpoint (403)
        with self.TestSessionLocal() as db:
            mem = db.scalar(
                select(BusinessMembership).where(
                    BusinessMembership.user_id == reg2["user"]["id"]
                )
            )
            assert mem is not None
            mem.role = "member"
            db.commit()

        self.assertEqual(c2.get("/api/v1/readiness/overview").status_code, 200)
        self.assertEqual(
            c2.post(
                f"/api/v1/transactions/{_txn2}/readiness/assess",
                headers={"X-CSRF-Token": csrf2},
            ).status_code,
            403,
        )
        # Restore c1 sanity
        self.assertEqual(
            c1.post(
                f"/api/v1/transactions/{txn1}/readiness/assess",
                headers={"X-CSRF-Token": csrf1},
            ).status_code,
            200,
        )

    def test_alembic_phase3_6_migration_upgrade_and_downgrade(self) -> None:
        with tempfile.TemporaryDirectory() as mig_dir:
            mig_db = Path(mig_dir) / "alembic_phase3_6.db"
            db_url = f"sqlite:///{mig_db.as_posix()}"
            cfg = AlembicConfig(str(BACKEND_ROOT / "alembic.ini"))
            cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))

            with patch.dict("os.environ", {"DATABASE_URL": db_url}):
                get_settings.cache_clear()
                try:
                    command.upgrade(cfg, "head")
                    eng = create_engine(db_url)
                    try:
                        tables = set(inspect(eng).get_table_names())
                        self.assertIn("readiness_assessments", tables)
                    finally:
                        eng.dispose()

                    command.downgrade(cfg, "2edbd51960e1")
                    eng2 = create_engine(db_url)
                    try:
                        tables_after = set(inspect(eng2).get_table_names())
                        self.assertNotIn("readiness_assessments", tables_after)
                    finally:
                        eng2.dispose()

                    command.upgrade(cfg, "head")
                finally:
                    get_settings.cache_clear()
