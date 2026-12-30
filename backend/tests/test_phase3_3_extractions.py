import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from alembic import command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient
import httpx
import pymupdf
from PIL import Image, ImageDraw
from sqlalchemy import create_engine, event, inspect, select
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_db
from app.core.config import BACKEND_ROOT, get_settings
from app.core.rate_limit import login_rate_limiter
from app.main import app
from app.models import Base, BusinessMembership


def _build_digital_pdf(lines: list[str]) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    y = 72
    for line in lines:
        page.insert_text((60, y), line, fontsize=12)
        y += 20
    data = doc.tobytes()
    doc.close()
    return data


def _build_image_invoice(lines: list[str], fmt: str = "PNG") -> bytes:
    img = Image.new("RGB", (900, 420), color="white")
    draw = ImageDraw.Draw(img)
    y = 40
    for line in lines:
        draw.text((40, y), line, fill="black")
        y += 34
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def _build_scanned_pdf(lines: list[str]) -> bytes:
    png_bytes = _build_image_invoice(lines, fmt="PNG")
    doc = pymupdf.open()
    page = doc.new_page(width=900, height=420)
    page.insert_image(pymupdf.Rect(0, 0, 900, 420), stream=png_bytes)
    data = doc.tobytes()
    doc.close()
    return data


def _gemini_http_response(payload: dict, status_code: int = 200) -> MagicMock:
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = {
        "candidates": [
            {
                "content": {
                    "parts": [{"text": json.dumps(payload)}],
                }
            }
        ]
    }
    return resp


def _sample_invoice_payload(
    *,
    confidence: float = 0.94,
    missing_gstin: bool = False,
) -> dict:
    return {
        "document_type_detected": "tax_invoice",
        "document_number": {
            "value": "INV-2026-501",
            "confidence": confidence,
            "source_page": 1,
            "source_snippet": "Invoice No: INV-2026-501",
        },
        "document_date": {
            "value": "2026-10-18",
            "confidence": confidence,
            "source_page": 1,
            "source_snippet": "Date: 2026-10-18",
        },
        "po_reference": {
            "value": "PO-2026-417",
            "confidence": confidence,
            "source_page": 1,
            "source_snippet": "PO Ref: PO-2026-417",
        },
        "invoice_reference": {"value": None, "confidence": 0.0, "source_page": None, "source_snippet": None},
        "buyer_name": {
            "value": "Acme Industries Ltd",
            "confidence": confidence,
            "source_page": 1,
            "source_snippet": "Bill To: Acme Industries Ltd",
        },
        "buyer_gstin": {
            "value": None if missing_gstin else "27AABCA1234F1Z5",
            "confidence": 0.0 if missing_gstin else confidence,
            "source_page": None if missing_gstin else 1,
            "source_snippet": None if missing_gstin else "GSTIN: 27AABCA1234F1Z5",
        },
        "buyer_address": {"value": None, "confidence": 0.0, "source_page": None, "source_snippet": None},
        "supplier_name": {
            "value": "Zenith Forge MSME",
            "confidence": confidence,
            "source_page": 1,
            "source_snippet": "From: Zenith Forge MSME",
        },
        "supplier_gstin": {
            "value": "27AABCZ9988K1Z2",
            "confidence": confidence,
            "source_page": 1,
            "source_snippet": "Supplier GSTIN: 27AABCZ9988K1Z2",
        },
        "supplier_address": {"value": None, "confidence": 0.0, "source_page": None, "source_snippet": None},
        "currency": {"value": "INR", "confidence": 0.99, "source_page": 1, "source_snippet": "INR"},
        "taxable_amount": {
            "value": "45000.00",
            "confidence": confidence,
            "source_page": 1,
            "source_snippet": "Taxable: 45,000.00",
        },
        "cgst_amount": {"value": "4050.00", "confidence": confidence, "source_page": 1, "source_snippet": "CGST 9%"},
        "sgst_amount": {"value": "4050.00", "confidence": confidence, "source_page": 1, "source_snippet": "SGST 9%"},
        "igst_amount": {"value": None, "confidence": 0.0, "source_page": None, "source_snippet": None},
        "gst_total": {"value": "8100.00", "confidence": confidence, "source_page": 1, "source_snippet": "Total GST 8100"},
        "grand_total": {
            "value": "53100.00",
            "confidence": confidence,
            "source_page": 1,
            "source_snippet": "Grand Total: 53,100.00",
        },
        "delivery_date": {"value": None, "confidence": 0.0, "source_page": None, "source_snippet": None},
        "vehicle_number": {"value": None, "confidence": 0.0, "source_page": None, "source_snippet": None},
        "eway_bill_number": {"value": None, "confidence": 0.0, "source_page": None, "source_snippet": None},
        "total_delivered_quantity": {"value": "150", "confidence": confidence, "source_page": 1, "source_snippet": "Delivered: 150"},
        "total_received_quantity": {"value": "140", "confidence": confidence, "source_page": 1, "source_snippet": "Received: 140"},
        "payment_terms": {"value": "Net 30", "confidence": confidence, "source_page": 1, "source_snippet": "Net 30"},
        "line_items": [
            {
                "line_number": 1,
                "product_code": "HSN-7318",
                "description": "Steel Bolts M10",
                "quantity": 100,
                "unit": "Pcs",
                "unit_price": 250.0,
                "taxable_amount": 25000.0,
                "gst_rate": 18.0,
                "gst_amount": 4500.0,
                "total_amount": 29500.0,
                "delivered_quantity": 100,
                "received_quantity": 95,
                "confidence": confidence,
                "source_page": 1,
                "source_snippet": "Steel Bolts M10 100 Pcs",
            },
            {
                "line_number": 2,
                "product_code": "HSN-7412",
                "description": "Copper Fittings",
                "quantity": 50,
                "unit": "Pcs",
                "unit_price": 400.0,
                "taxable_amount": 20000.0,
                "gst_rate": 18.0,
                "gst_amount": 3600.0,
                "total_amount": 23600.0,
                "delivered_quantity": 50,
                "received_quantity": 45,
                "confidence": confidence,
                "source_page": 1,
                "source_snippet": "Copper Fittings 50 Pcs",
            },
        ],
        "extraction_notes": None,
    }


class Phase33ExtractionTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._db_path = Path(self._tmpdir.name) / "test_phase3_3.db"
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
        self._orig_storage_dir = self._settings.document_storage_dir
        self._orig_gemini_key = self._settings.gemini_api_key
        self._orig_retries = self._settings.extraction_max_retries
        self._settings.document_storage_dir = str(self._storage_dir)
        self._settings.gemini_api_key = "test-fake-unit-key-12345"
        self._settings.extraction_max_retries = 2

    def tearDown(self) -> None:
        self._settings.document_storage_dir = self._orig_storage_dir
        self._settings.gemini_api_key = self._orig_gemini_key
        self._settings.extraction_max_retries = self._orig_retries
        app.dependency_overrides.clear()
        login_rate_limiter.clear_all()
        self.engine.dispose()
        self._tmpdir.cleanup()

    def _register_and_upload(
        self,
        *,
        email: str = "owner@extract.in",
        business_name: str = "ExtractForge",
        category: str = "tax_invoice",
        filename: str = "invoice.pdf",
        content: bytes | None = None,
        mime: str = "application/pdf",
    ) -> tuple[TestClient, str, dict, str]:
        client = TestClient(app)
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Priya Owner",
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
                "title": "Valve Supply Claim",
                "buyer_name": "Acme Industries Ltd",
                "po_number": "PO-2026-417",
                "invoice_number": f"INV-{email.split('@')[0]}",
                "invoice_date": "2026-10-18",
                "claimed_amount": "53100.00",
                "currency": "INR",
                "status": "active",
            },
        )
        self.assertEqual(tx.status_code, 201, tx.text)
        txn_id = tx.json()["id"]

        payload_bytes = content or _build_digital_pdf(
            [
                "TAX INVOICE",
                "Invoice No: INV-2026-501 Date: 2026-10-18",
                "PO Ref: PO-2026-417",
                "From: Zenith Forge MSME GSTIN: 27AABCZ9988K1Z2",
                "Bill To: Acme Industries Ltd GSTIN: 27AABCA1234F1Z5",
                "1. Steel Bolts M10 100 Pcs 250.00 29500.00",
                "2. Copper Fittings 50 Pcs 400.00 23600.00",
                "Grand Total INR 53100.00",
            ]
        )
        up = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": (filename, payload_bytes, mime)},
            data={"category": category, "title": "Primary Evidence Doc"},
        )
        self.assertEqual(up.status_code, 201, up.text)
        return client, csrf, reg.json(), up.json()["id"]

    def test_digital_pdf_extraction_multiple_line_items_and_duplicate_guard(self) -> None:
        client, csrf, _, doc_id = self._register_and_upload()

        with patch("app.services.ai_extraction_service._http_post") as mock_post:
            mock_post.return_value = _gemini_http_response(_sample_invoice_payload())
            res = client.post(
                f"/api/v1/documents/{doc_id}/extract",
                headers={"X-CSRF-Token": csrf},
                json={"force_reprocess": False},
            )
            self.assertEqual(res.status_code, 200, res.text)
            body = res.json()
            self.assertEqual(body["processing_status"], "completed")
            self.assertEqual(body["extraction_method"], "pymupdf_text")
            self.assertEqual(body["page_count"], 1)
            self.assertEqual(len(body["line_items"]), 2)
            self.assertEqual(body["line_items"][0]["received_quantity"], "95")
            self.assertEqual(body["line_items"][1]["product_code"], "HSN-7412")

            fields_by_key = {f["field_key"]: f for f in body["fields"]}
            self.assertEqual(fields_by_key["document_number"]["effective_value"], "INV-2026-501")
            self.assertEqual(fields_by_key["document_number"]["source_page"], 1)
            self.assertIsNone(fields_by_key["igst_amount"]["extracted_value"])

            # Duplicate run without force_reprocess reuses existing completed run
            res2 = client.post(
                f"/api/v1/documents/{doc_id}/extract",
                headers={"X-CSRF-Token": csrf},
                json={"force_reprocess": False},
            )
            self.assertEqual(res2.status_code, 200)
            self.assertEqual(res2.json()["id"], body["id"])
            self.assertEqual(mock_post.call_count, 1)

            # Force reprocess creates a fresh run
            res3 = client.post(
                f"/api/v1/documents/{doc_id}/extract",
                headers={"X-CSRF-Token": csrf},
                json={"force_reprocess": True},
            )
            self.assertEqual(res3.status_code, 200)
            self.assertNotEqual(res3.json()["id"], body["id"])
            self.assertEqual(mock_post.call_count, 2)

            runs_res = client.get(f"/api/v1/documents/{doc_id}/extractions")
            self.assertEqual(runs_res.status_code, 200)
            self.assertEqual(len(runs_res.json()["runs"]), 2)

    def test_scanned_pdf_and_image_ocr_pipeline(self) -> None:
        scanned_pdf = _build_scanned_pdf(
            [
                "DELIVERY CHALLAN DC-2026-09",
                "PO Ref PO-2026-417",
                "Delivered Qty 150 Pcs",
            ]
        )
        client, csrf, _, doc_id = self._register_and_upload(
            email="ocr@extract.in",
            category="delivery_challan",
            filename="scanned_challan.pdf",
            content=scanned_pdf,
            mime="application/pdf",
        )

        with patch("app.services.ai_extraction_service._http_post") as mock_post:
            mock_post.return_value = _gemini_http_response(_sample_invoice_payload())
            res = client.post(
                f"/api/v1/documents/{doc_id}/extract",
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(res.status_code, 200, res.text)
            body = res.json()
            self.assertEqual(body["extraction_method"], "rapidocr_pdf")
            self.assertIn("Page 1 (OCR)", body["raw_extracted_text"])

        img_bytes = _build_image_invoice(
            ["TAX INVOICE INV-2026-501", "Grand Total INR 53100.00"],
            fmt="JPEG",
        )
        client2, csrf2, _, img_doc_id = self._register_and_upload(
            email="img@extract.in",
            business_name="ImageForge",
            category="tax_invoice",
            filename="invoice_photo.jpg",
            content=img_bytes,
            mime="image/jpeg",
        )
        with patch("app.services.ai_extraction_service._http_post") as mock_post:
            mock_post.return_value = _gemini_http_response(_sample_invoice_payload())
            res_img = client2.post(
                f"/api/v1/documents/{img_doc_id}/extract",
                headers={"X-CSRF-Token": csrf2},
            )
            self.assertEqual(res_img.status_code, 200, res_img.text)
            self.assertEqual(res_img.json()["extraction_method"], "rapidocr_image")

    def test_missing_fields_and_low_confidence_route_to_needs_review(self) -> None:
        client, csrf, _, doc_id = self._register_and_upload(email="lowconf@extract.in")
        low_payload = _sample_invoice_payload(confidence=0.58, missing_gstin=True)
        low_payload["grand_total"] = {"value": None, "confidence": 0.0, "source_page": None, "source_snippet": None}

        with patch("app.services.ai_extraction_service._http_post") as mock_post:
            mock_post.return_value = _gemini_http_response(low_payload)
            res = client.post(
                f"/api/v1/documents/{doc_id}/extract",
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(res.status_code, 200, res.text)
            body = res.json()
            self.assertEqual(body["review_status"], "needs_review")
            self.assertIn("grand_total", body["missing_fields"])
            self.assertLess(body["overall_confidence"], 0.75)

            doc_meta = client.get(f"/api/v1/documents/{doc_id}").json()
            self.assertEqual(doc_meta["document_status"], "needs_review")

    def test_malformed_ai_response_unconfigured_key_and_timeout_retries(self) -> None:
        client, csrf, _, doc_id = self._register_and_upload(email="retry@extract.in")

        # 1. Malformed AI JSON -> 502 & failed run persisted with raw text preserved
        bad_resp = MagicMock()
        bad_resp.status_code = 200
        bad_resp.json.return_value = {
            "candidates": [{"content": {"parts": [{"text": "NOT VALID JSON AT ALL"}]}}]
        }
        with patch("app.services.ai_extraction_service._http_post", return_value=bad_resp):
            fail_res = client.post(
                f"/api/v1/documents/{doc_id}/extract",
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(fail_res.status_code, 502)

        latest_failed = client.get(f"/api/v1/documents/{doc_id}/extraction")
        self.assertEqual(latest_failed.status_code, 200)
        self.assertEqual(latest_failed.json()["processing_status"], "failed")
        self.assertIn("INV-2026-501", latest_failed.json()["raw_extracted_text"])

        # 2. Timeout then retry succeeds on attempt 2
        with patch("app.services.ai_extraction_service.time.sleep"):
            with patch(
                "app.services.ai_extraction_service._http_post",
                side_effect=[
                    httpx.ReadTimeout("timed out"),
                    _gemini_http_response(_sample_invoice_payload()),
                ],
            ):
                ok_res = client.post(
                    f"/api/v1/documents/{doc_id}/extract",
                    headers={"X-CSRF-Token": csrf},
                )
                self.assertEqual(ok_res.status_code, 200, ok_res.text)
                self.assertEqual(ok_res.json()["attempt_count"], 2)

        # 3. Unconfigured Gemini API key -> 503 without leaking secrets or creating fake fields
        self._settings.gemini_api_key = "your-gemini-api-key-here"
        reprocess_res = client.post(
            f"/api/v1/documents/{doc_id}/extract",
            headers={"X-CSRF-Token": csrf},
            json={"force_reprocess": True},
        )
        self.assertEqual(reprocess_res.status_code, 503)
        self.assertIn("GEMINI_API_KEY", reprocess_res.json()["detail"])

    def test_human_corrections_bulk_review_and_security_isolation(self) -> None:
        client_a, csrf_a, reg_a, doc_id = self._register_and_upload(email="alpha@extract.in", business_name="Alpha")
        with patch(
            "app.services.ai_extraction_service._http_post",
            return_value=_gemini_http_response(_sample_invoice_payload()),
        ):
            run_body = client_a.post(
                f"/api/v1/documents/{doc_id}/extract",
                headers={"X-CSRF-Token": csrf_a},
            ).json()

        run_id = run_body["id"]
        grand_total_field = next(f for f in run_body["fields"] if f["field_key"] == "grand_total")
        line1 = run_body["line_items"][0]

        # Correct a field and verify original AI extracted_value remains intact
        patch_field = client_a.patch(
            f"/api/v1/extractions/{run_id}/fields/{grand_total_field['id']}",
            headers={"X-CSRF-Token": csrf_a},
            json={
                "corrected_value": "53200.00",
                "review_status": "corrected",
                "review_note": "Rounding adjustment printed at footer",
            },
        )
        self.assertEqual(patch_field.status_code, 200, patch_field.text)
        updated_field = next(f for f in patch_field.json()["fields"] if f["id"] == grand_total_field["id"])
        self.assertEqual(updated_field["extracted_value"], "53100.00")
        self.assertEqual(updated_field["corrected_value"], "53200.00")
        self.assertEqual(updated_field["effective_value"], "53200.00")
        self.assertEqual(updated_field["review_status"], "corrected")

        # Correct a line item
        patch_line = client_a.patch(
            f"/api/v1/extractions/{run_id}/line-items/{line1['id']}",
            headers={"X-CSRF-Token": csrf_a},
            json={"received_quantity": "92", "review_status": "corrected"},
        )
        self.assertEqual(patch_line.status_code, 200, patch_line.text)
        self.assertEqual(patch_line.json()["line_items"][0]["received_quantity"], "92")
        self.assertEqual(
            patch_line.json()["line_items"][0]["original_payload_json"]["received_quantity"],
            "95",
        )

        # Accept all remaining fields -> run becomes accepted, document becomes reviewed
        accept_res = client_a.post(
            f"/api/v1/extractions/{run_id}/review",
            headers={"X-CSRF-Token": csrf_a},
            json={"decision": "accept_all", "note": "Verified against original PDF"},
        )
        self.assertEqual(accept_res.status_code, 200, accept_res.text)
        self.assertEqual(accept_res.json()["review_status"], "accepted")
        self.assertEqual(
            client_a.get(f"/api/v1/documents/{doc_id}").json()["document_status"],
            "reviewed",
        )

        # CSRF & cross-business isolation checks
        self.assertEqual(
            client_a.post(f"/api/v1/documents/{doc_id}/extract").status_code,
            403,
        )

        client_b, csrf_b, _, _ = self._register_and_upload(
            email="beta@extract.in",
            business_name="Beta",
            filename="beta.pdf",
        )
        self.assertEqual(client_b.get(f"/api/v1/documents/{doc_id}/extraction").status_code, 404)
        self.assertEqual(
            client_b.post(
                f"/api/v1/documents/{doc_id}/extract",
                headers={"X-CSRF-Token": csrf_b},
            ).status_code,
            404,
        )
        self.assertEqual(
            client_b.patch(
                f"/api/v1/extractions/{run_id}/fields/{grand_total_field['id']}",
                headers={"X-CSRF-Token": csrf_b},
                json={"review_status": "accepted"},
            ).status_code,
            404,
        )

        # Member role is read-only on extraction & review endpoints
        with self.TestSessionLocal() as db:
            membership = db.scalar(
                select(BusinessMembership).where(BusinessMembership.business_id == reg_a["business"]["id"])
            )
            assert membership is not None
            membership.role = "member"
            db.commit()

        self.assertEqual(client_a.get(f"/api/v1/documents/{doc_id}/extraction").status_code, 200)
        self.assertEqual(
            client_a.post(
                f"/api/v1/documents/{doc_id}/extract",
                headers={"X-CSRF-Token": csrf_a},
            ).status_code,
            403,
        )
        self.assertEqual(
            client_a.patch(
                f"/api/v1/extractions/{run_id}/fields/{grand_total_field['id']}",
                headers={"X-CSRF-Token": csrf_a},
                json={"review_status": "accepted"},
            ).status_code,
            403,
        )

    def test_alembic_phase3_3_migration_upgrade_and_downgrade(self) -> None:
        with tempfile.TemporaryDirectory() as mig_dir:
            mig_db = Path(mig_dir) / "mig_phase3_3.db"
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
                                "document_extraction_runs",
                                "extracted_fields",
                                "extracted_line_items",
                                "extraction_review_events",
                            }.issubset(tables)
                        )
                    finally:
                        eng.dispose()

                    command.downgrade(alembic_cfg, "d8f62c87b331")
                    eng2 = create_engine(db_url)
                    try:
                        tables_after = set(inspect(eng2).get_table_names())
                        self.assertNotIn("document_extraction_runs", tables_after)
                        self.assertNotIn("extracted_fields", tables_after)
                        self.assertNotIn("extracted_line_items", tables_after)
                        self.assertNotIn("extraction_review_events", tables_after)
                    finally:
                        eng2.dispose()

                    command.upgrade(alembic_cfg, "head")
                finally:
                    get_settings.cache_clear()

    def test_password_protected_pdf_returns_422_with_clear_message(self) -> None:
        doc_pdf = pymupdf.open()
        page = doc_pdf.new_page()
        page.insert_text((72, 72), "Confidential Invoice INV-LOCKED-1", fontsize=12)
        encrypted_bytes = doc_pdf.tobytes(
            encryption=pymupdf.PDF_ENCRYPT_AES_256,
            user_pw="secret123",
            owner_pw="owner123",
        )
        doc_pdf.close()

        client, csrf, _, doc_id = self._register_and_upload(
            email="lockedpdf@extract.in",
            business_name="LockedPdfWorks",
            filename="locked_invoice.pdf",
            content=encrypted_bytes,
            mime="application/pdf",
        )
        res = client.post(
            f"/api/v1/documents/{doc_id}/extract",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(res.status_code, 422, res.text)
        self.assertIn("password-protected", res.json()["detail"].lower())
