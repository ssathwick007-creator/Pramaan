from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import io
import tempfile
from pathlib import Path
import unittest

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_db
from app.core.config import get_settings
from app.core.rate_limit import login_rate_limiter
from app.main import app
from app.models import (
    Base,
    DocumentExtractionRun,
    ExtractedField,
    ExtractedLineItem,
)
from app.services.verification_rules import (
    DocEvidence,
    FieldEvidence,
    TransactionContextInput,
    evaluate_cross_document_verification,
)


def _pdf_bytes(text: str) -> bytes:
    return (
        f"%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
        f"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"
        f"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R >> endobj\n"
        f"4 0 obj << /Length {len(text) + 33} >> stream\nBT /F1 12 Tf 20 100 Td ({text}) Tj ET\nendstream\nendobj\n"
        f"xref\n0 5\n0000000000 65535 f \ntrailer << /Size 5 /Root 1 0 R >>\nstartxref\n220\n%%EOF\n"
    ).encode("latin-1")


class Phase7InsightsSearchRadarTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        db_path = Path(self._tmpdir.name) / "test_phase7.db"
        self.storage_dir = Path(self._tmpdir.name) / "storage"
        self.storage_dir.mkdir(parents=True, exist_ok=True)
        self.engine = create_engine(
            f"sqlite:///{db_path.as_posix()}",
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
        self._orig_storage_dir = self._settings.document_storage_dir
        self._settings.document_storage_dir = str(self.storage_dir)
        self.client = TestClient(app)

    def tearDown(self) -> None:
        self.client.close()
        self._settings.document_storage_dir = self._orig_storage_dir
        app.dependency_overrides.clear()
        login_rate_limiter.clear_all()
        self.engine.dispose()
        self._tmpdir.cleanup()

    def _register(self, email: str, business_name: str) -> tuple[TestClient, dict, str]:
        c = TestClient(app)
        resp = c.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Ananya Rao",
                "business_name": business_name,
                "email": email,
                "password": "StrongPassword123",
                "confirm_password": "StrongPassword123",
                "accept_terms": True,
            },
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        data = resp.json()
        return c, data, data["csrf_token"]

    def test_evidence_map_compare_risk_radar_and_intelligent_search(self) -> None:
        client_a, sess_a, csrf_a = self._register("owner@zenith-msme.in", "Zenith Precision Ltd")
        biz_id = sess_a["business"]["id"]

        past_due = (datetime.now(timezone.utc).date() - timedelta(days=5)).isoformat()
        txn_resp = client_a.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf_a},
            json={
                "title": "CNC Gear Assembly",
                "po_number": "PO-ZEN-500",
                "po_date": "2026-10-01",
                "invoice_number": "INV-ZEN-77",
                "invoice_date": "2026-10-06",
                "buyer_name": "Bharat Heavy Equipments",
                "buyer_gstin": "29AABCB1122K1Z9",
                "claimed_amount": "75000.00",
                "currency": "INR",
                "payment_due_date": past_due,
                "status": "active",
            },
        )
        self.assertEqual(txn_resp.status_code, 201, txn_resp.text)
        txn = txn_resp.json()

        po_doc = client_a.post(
            f"/api/v1/transactions/{txn['id']}/documents",
            headers={"X-CSRF-Token": csrf_a},
            data={"category": "purchase_order", "title": "PO Zenith 500"},
            files={"file": ("po500.pdf", io.BytesIO(_pdf_bytes("PO-ZEN-500")), "application/pdf")},
        ).json()

        inv_doc = client_a.post(
            f"/api/v1/transactions/{txn['id']}/documents",
            headers={"X-CSRF-Token": csrf_a},
            data={"category": "tax_invoice", "title": "Tax Invoice 77"},
            files={"file": ("inv77.pdf", io.BytesIO(_pdf_bytes("INV-ZEN-77")), "application/pdf")},
        ).json()

        # Populate realistic extraction fields & line items (Invoice total 82000 vs PO 75000)
        with self.TestSessionLocal() as db:
            run_po = DocumentExtractionRun(
                business_id=biz_id,
                transaction_id=txn["id"],
                document_id=po_doc["id"],
                version_number=1,
                sha256_hash=po_doc["sha256_hash"],
                document_category="purchase_order",
                extraction_method="pdf_text",
                ai_provider="gemini",
                ai_model="gemini-2.5-flash",
                processing_status="completed",
                review_status="accepted",
                overall_confidence=0.96,
                missing_fields_json=[],
                page_count=1,
                completed_at=datetime.now(timezone.utc),
            )
            run_inv = DocumentExtractionRun(
                business_id=biz_id,
                transaction_id=txn["id"],
                document_id=inv_doc["id"],
                version_number=1,
                sha256_hash=inv_doc["sha256_hash"],
                document_category="tax_invoice",
                extraction_method="ocr",
                ai_provider="gemini",
                ai_model="gemini-2.5-flash",
                processing_status="completed",
                review_status="needs_review",
                overall_confidence=0.61,
                missing_fields_json=["buyer_gstin", "invoice_date", "gst_total"],
                page_count=1,
                completed_at=datetime.now(timezone.utc),
            )
            db.add_all([run_po, run_inv])
            db.flush()

            po_fields = [
                ("document_number", "Document Number", "PO-ZEN-500", 0.98, "accepted"),
                ("document_date", "Document Date", "2026-10-01", 0.95, "accepted"),
                ("buyer_name", "Buyer Name", "Bharat Heavy Equipments", 0.95, "accepted"),
                ("grand_total", "Grand Total", "75000.00", 0.97, "accepted"),
            ]
            for idx, (fk, fl, val, conf, rs) in enumerate(po_fields):
                db.add(
                    ExtractedField(
                        extraction_run_id=run_po.id,
                        business_id=biz_id,
                        document_id=po_doc["id"],
                        field_group="header",
                        field_key=fk,
                        field_label=fl,
                        extracted_value=val,
                        confidence=conf,
                        review_status=rs,
                        source_page=1,
                        display_order=idx,
                    )
                )

            inv_fields = [
                ("document_number", "Document Number", "INV-ZEN-77-SPECIAL", 0.92, "accepted"),
                ("po_reference", "PO Reference", "PO-ZEN-500", 0.91, "accepted"),
                ("taxable_amount", "Taxable Amount", "70000.00", 0.90, "accepted"),
                ("gst_total", "GST Total", "12000.00", 0.55, "pending"),
                ("grand_total", "Grand Total", "82000.00", 0.93, "accepted"),
            ]
            for idx, (fk, fl, val, conf, rs) in enumerate(inv_fields):
                db.add(
                    ExtractedField(
                        extraction_run_id=run_inv.id,
                        business_id=biz_id,
                        document_id=inv_doc["id"],
                        field_group="header",
                        field_key=fk,
                        field_label=fl,
                        extracted_value=val,
                        confidence=conf,
                        review_status=rs,
                        source_page=1,
                        display_order=idx,
                    )
                )

            db.add(
                ExtractedLineItem(
                    extraction_run_id=run_po.id,
                    business_id=biz_id,
                    document_id=po_doc["id"],
                    line_number=1,
                    product_code="SKU-GEAR-99",
                    description="CNC Helical Gear",
                    quantity=Decimal("10"),
                    unit_price=Decimal("7500"),
                    total_amount=Decimal("75000"),
                    confidence=0.96,
                    review_status="accepted",
                )
            )
            db.add(
                ExtractedLineItem(
                    extraction_run_id=run_inv.id,
                    business_id=biz_id,
                    document_id=inv_doc["id"],
                    line_number=1,
                    product_code="SKU-GEAR-99",
                    description="CNC Helical Gear",
                    quantity=Decimal("10"),
                    unit_price=Decimal("8200"),
                    total_amount=Decimal("82000"),
                    confidence=0.91,
                    review_status="accepted",
                )
            )
            db.commit()

        # Run cross-document verification so findings persist
        ver_resp = client_a.post(
            f"/api/v1/transactions/{txn['id']}/verify",
            headers={"X-CSRF-Token": csrf_a},
        )
        self.assertEqual(ver_resp.status_code, 200, ver_resp.text)
        self.assertEqual(ver_resp.json()["overall_status"], "mismatch_detected")

        # 1. Interactive Evidence Relationship Map
        map_resp = client_a.get(f"/api/v1/transactions/{txn['id']}/evidence-map")
        self.assertEqual(map_resp.status_code, 200, map_resp.text)
        ev_map = map_resp.json()
        self.assertEqual(len(ev_map["nodes"]), 4)
        self.assertEqual(len(ev_map["edges"]), 4)
        edge_by_id = {e["edge_id"]: e for e in ev_map["edges"]}
        self.assertEqual(edge_by_id["po_to_invoice"]["status"], "mismatch")
        self.assertEqual(edge_by_id["challan_to_grn"]["status"], "missing")

        # 2. Smart Side-by-Side Comparison
        cmp_resp = client_a.get(f"/api/v1/transactions/{txn['id']}/compare")
        self.assertEqual(cmp_resp.status_code, 200, cmp_resp.text)
        cmp_data = cmp_resp.json()
        self.assertGreaterEqual(cmp_data["mismatched_fields_count"], 1)
        row_by_key = {r["field_key"]: r for r in cmp_data["field_rows"]}
        self.assertEqual(row_by_key["po_reference"]["right"]["value"], "PO-ZEN-500")
        self.assertEqual(row_by_key["grand_total"]["status"], "mismatch")
        self.assertEqual(row_by_key["gst_total"]["status"], "uncertain")
        self.assertEqual(len(cmp_data["line_rows"]), 1)
        self.assertEqual(cmp_data["line_rows"][0]["status"], "mismatch")

        # 3. Evidence Risk Radar & Payment Delay Intelligence
        radar_resp = client_a.get("/api/v1/transactions/risk-radar")
        self.assertEqual(radar_resp.status_code, 200, radar_resp.text)
        radar = radar_resp.json()
        self.assertEqual(radar["transactions_at_risk"], 1)
        self.assertEqual(radar["overdue_claims_count"], 1)
        cats = {c["category"] for c in radar["category_breakdown"]}
        self.assertIn("price_amount_mismatch", cats)
        self.assertIn("missing_documents", cats)
        self.assertEqual(len(radar["payment_delay_blockers"]), 1)
        self.assertEqual(radar["payment_delay_blockers"][0]["days_past_due"], 5)

        # 4. Intelligent Document Search & Filters
        # Search by extracted field value ("INV-ZEN-77-SPECIAL")
        s_ext = client_a.get("/api/v1/documents?search=INV-ZEN-77-SPECIAL")
        self.assertEqual(s_ext.status_code, 200)
        self.assertEqual(s_ext.json()["total"], 1)
        self.assertEqual(s_ext.json()["items"][0]["id"], inv_doc["id"])
        self.assertEqual(s_ext.json()["items"][0]["verification_status"], "mismatch_detected")

        # Search by SKU ("SKU-GEAR-99"), GSTIN ("29AABCB1122K1Z9"), and claimed amount ("75000")
        self.assertEqual(client_a.get("/api/v1/documents?search=SKU-GEAR-99").json()["total"], 2)
        self.assertEqual(client_a.get("/api/v1/documents?search=29AABCB1122K1Z9").json()["total"], 2)
        self.assertEqual(client_a.get("/api/v1/documents?search=75000").json()["total"], 2)

        # Filter by verification_status & quality_grade
        f_ver = client_a.get("/api/v1/documents?verification_status=mismatch_detected&quality_grade=low_quality")
        self.assertEqual(f_ver.status_code, 200)
        self.assertEqual(f_ver.json()["total"], 1)
        self.assertEqual(f_ver.json()["items"][0]["id"], inv_doc["id"])

        # 5. Cross-business isolation for Map, Compare, Risk Radar
        client_b, _, _ = self._register("other@beta-msme.in", "Beta Works")
        self.assertEqual(client_b.get(f"/api/v1/transactions/{txn['id']}/evidence-map").status_code, 404)
        self.assertEqual(client_b.get(f"/api/v1/transactions/{txn['id']}/compare").status_code, 404)
        self.assertEqual(client_b.get("/api/v1/transactions/risk-radar").json()["total_risk_signals"], 0)
        client_a.close()
        client_b.close()

    def test_verification_rules_detects_dc_grn_chronology_anomaly_and_deduplicates(self) -> None:
        txn = TransactionContextInput(
            transaction_id="t-1",
            transaction_code="TXN-01",
            po_number="PO-1",
            po_date=date(2026, 10, 10),
            invoice_number="INV-1",
            invoice_date=date(2026, 10, 12),
            buyer_name="Buyer Ltd",
            buyer_gstin=None,
            supplier_name="Supplier Ltd",
            supplier_gstin=None,
            claimed_amount=Decimal("1000.00"),
            currency="INR",
        )
        po = DocEvidence(
            document_id="d-po",
            title="PO 1",
            category="purchase_order",
            version_number=1,
            extraction_run_id="r-1",
            extraction_status="completed",
            extraction_review_status="accepted",
            overall_confidence=0.95,
            fields={
                "document_number": FieldEvidence("document_number", "PO No", "PO-1", 0.95, "accepted", 1),
                "document_date": FieldEvidence("document_date", "Date", "2026-10-10", 0.95, "accepted", 1),
            },
        )
        dc = DocEvidence(
            document_id="d-dc",
            title="DC 1",
            category="delivery_challan",
            version_number=1,
            extraction_run_id="r-2",
            extraction_status="completed",
            extraction_review_status="accepted",
            overall_confidence=0.95,
            fields={
                "document_date": FieldEvidence("document_date", "Date", "2026-10-05", 0.95, "accepted", 1),
            },
        )
        res = evaluate_cross_document_verification(txn=txn, docs=[po, dc], confidence_threshold=0.75)
        chron_fails = [f for f in res.findings if f.rule_code == "CHRONOLOGY_DELIVERY_GRN" and f.status == "fail"]
        self.assertEqual(len(chron_fails), 1)


if __name__ == "__main__":
    unittest.main()
