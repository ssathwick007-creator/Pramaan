import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
import pymupdf
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_db
from app.core.config import get_settings
from app.core.rate_limit import agent_rate_limiter, login_rate_limiter
from app.main import app
from app.models import Base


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
    po_ref: str = "PO-2026-900",
    inv_ref: str | None = None,
    subtotal: str | None = "100000.00",
    gst_amount: str | None = "18000.00",
    grand_total: str | None = "118000.00",
    qty: str = "100",
    unit_price: str | None = "1000.00",
    delivered_qty: str | None = None,
    received_qty: str | None = None,
    po_ref_conf: float = 0.96,
) -> dict:
    def _f(val: str | None, conf: float = 0.96, page: int = 1) -> dict:
        return {
            "value": val,
            "confidence": conf if val is not None else 0.0,
            "source_page": page if val is not None else None,
            "source_snippet": val,
        }

    return {
        "document_number": _f(doc_number, 0.97),
        "document_date": _f(doc_date, 0.97),
        "po_reference": _f(po_ref, po_ref_conf),
        "invoice_reference": _f(inv_ref, 0.97),
        "buyer_name": _f("Kaveri Heavy Engineering", 0.97),
        "buyer_gstin": _f("27AABCK1234F1Z5", 0.97),
        "supplier_name": _f("Pramaan Precision Tools", 0.97),
        "supplier_gstin": _f(None),
        "currency": _f("INR", 0.99),
        "taxable_amount": _f(subtotal, 0.97),
        "gst_total": _f(gst_amount, 0.97),
        "cgst_amount": _f(None),
        "sgst_amount": _f(None),
        "igst_amount": _f(gst_amount, 0.97),
        "grand_total": _f(grand_total, 0.97),
        "payment_terms": _f("Net 30", 0.95),
        "total_delivered_quantity": _f(delivered_qty, 0.96),
        "total_received_quantity": _f(received_qty, 0.96),
        "line_items": [
            {
                "line_number": 1,
                "product_code": "TRB-900",
                "description": "Precision Turbine Housing",
                "quantity": qty,
                "unit": "PCS",
                "unit_price": unit_price,
                "taxable_amount": subtotal,
                "gst_rate": "18" if gst_amount else None,
                "gst_amount": gst_amount,
                "total_amount": grand_total,
                "delivered_quantity": delivered_qty,
                "received_quantity": received_qty,
                "confidence": 0.96,
                "source_page": 1,
                "source_snippet": "Precision Turbine Housing",
            }
        ],
    }


class Phase37EndToEndValidationTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._db_path = Path(self._tmpdir.name) / "test_phase3_7.db"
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
        self._settings.gemini_api_key = "test-phase3-7-e2e-key"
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
        invoice_no: str = "INV-2026-900",
    ) -> tuple[TestClient, str, str]:
        client = TestClient(app)
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "E2E Owner",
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
                "title": "Turbine Housings Lot 9",
                "buyer_name": "Kaveri Heavy Engineering",
                "buyer_gstin": "27AABCK1234F1Z5",
                "po_number": "PO-2026-900",
                "po_date": "2026-10-01",
                "invoice_number": invoice_no,
                "invoice_date": "2026-10-15",
                "claimed_amount": "118000.00",
                "currency": "INR",
                "status": "active",
            },
        )
        self.assertEqual(tx.status_code, 201, tx.text)
        return client, csrf, tx.json()["id"]

    def _upload_and_extract(
        self,
        client: TestClient,
        csrf: str,
        txn_id: str,
        *,
        category: str,
        filename: str,
        payload: dict,
        marker: str,
    ) -> tuple[str, dict]:
        up = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={
                "file": (
                    filename,
                    _make_pdf(
                        [
                            f"PRAMAAN E2E Evidence File: {filename} ({marker})",
                            "Supplier: Pramaan Precision Tools | Buyer: Kaveri Heavy Engineering",
                            "PO Reference: PO-2026-900 | Line: Precision Turbine Housing TRB-900",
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

    def test_complete_nine_step_workflow_with_reports_and_stale_replacement(self) -> None:
        client, csrf, txn_id = self._register_and_txn(
            "e2e.full@example.com", "Pramaan Precision Tools"
        )

        # Empty transaction readiness & report work cleanly
        r0 = client.get(f"/api/v1/transactions/{txn_id}/readiness")
        self.assertEqual(r0.status_code, 200)
        self.assertEqual(r0.json()["readiness_status"], "INSUFFICIENT_INFORMATION")

        # Step 2 & 3: Upload and extract PO, Tax Invoice (with low-conf PO ref), DC1(60), DC2(40), GRN(100)
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="purchase_order",
            filename="po-900.pdf",
            marker="PO",
            payload=_doc_payload(doc_number="PO-2026-900", doc_date="2026-10-01", qty="100"),
        )
        _inv_id, inv_ext = self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="tax_invoice",
            filename="inv-900.pdf",
            marker="INV",
            payload=_doc_payload(
                doc_number="INV-2026-900",
                doc_date="2026-10-15",
                inv_ref="INV-2026-900",
                po_ref="PO-2026-900",
                po_ref_conf=0.52,  # Low confidence requiring human confirmation
                qty="100",
            ),
        )
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="delivery_challan",
            filename="dc-900-1.pdf",
            marker="DC1",
            payload=_doc_payload(
                doc_number="DC-901",
                doc_date="2026-10-10",
                subtotal=None,
                gst_amount=None,
                grand_total=None,
                unit_price=None,
                qty="60",
                delivered_qty="60",
            ),
        )
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="delivery_challan",
            filename="dc-900-2.pdf",
            marker="DC2",
            payload=_doc_payload(
                doc_number="DC-902",
                doc_date="2026-10-12",
                subtotal=None,
                gst_amount=None,
                grand_total=None,
                unit_price=None,
                qty="40",
                delivered_qty="40",
            ),
        )
        grn_id, _ = self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="goods_receipt_note",
            filename="grn-900.pdf",
            marker="GRN",
            payload=_doc_payload(
                doc_number="GRN-900",
                doc_date="2026-10-14",
                subtotal=None,
                gst_amount=None,
                grand_total=None,
                unit_price=None,
                qty="100",
                received_qty="100",
            ),
        )

        # Step 4: Human reviews and confirms/corrects uncertain Invoice PO reference
        po_ref_field = next(f for f in inv_ext["fields"] if f["field_key"] == "po_reference")
        patch_res = client.patch(
            f"/api/v1/extractions/{inv_ext['id']}/fields/{po_ref_field['id']}",
            headers={"X-CSRF-Token": csrf},
            json={"review_status": "corrected", "corrected_value": "PO-2026-900"},
        )
        self.assertEqual(patch_res.status_code, 200, patch_res.text)

        # Step 5: Deterministic verification compares all 5 documents cleanly
        verify_res = client.post(
            f"/api/v1/transactions/{txn_id}/verify",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(verify_res.status_code, 200, verify_res.text)
        self.assertEqual(verify_res.json()["overall_status"], "verified")

        # Step 6: Readiness classifies as READY_FOR_REVIEW and persists checkpoint
        ready_res = client.post(
            f"/api/v1/transactions/{txn_id}/readiness/assess",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(ready_res.status_code, 200, ready_res.text)
        self.assertEqual(ready_res.json()["readiness_status"], "READY_FOR_REVIEW")
        self.assertEqual(ready_res.json()["quantity_reconciliation"]["delivered_total"], "100")
        self.assertEqual(ready_res.json()["quantity_reconciliation"]["received_total"], "100")

        # Step 7 & 8: Evidence Intelligence Agent grounds explanation in transaction & recommended actions
        with patch(
            "app.services.agent_llm_service._http_post_agent",
            return_value=_gemini_json_resp(
                {
                    "evidence_status": "grounded",
                    "answer": "All 100 ordered units are billed on INV-2026-900, dispatched across DC-901 (60) and DC-902 (40), and confirmed received on GRN-900.",
                    "recommended_next_steps": ["Download the Evidence Readiness Dossier for submission."],
                    "cited_document_ids": [grn_id],
                }
            ),
        ):
            agent_res = client.post(
                f"/api/v1/transactions/{txn_id}/agent/chat",
                headers={"X-CSRF-Token": csrf},
                json={"question": "Is my evidence complete?"},
            )
            self.assertEqual(agent_res.status_code, 200, agent_res.text)
            self.assertEqual(agent_res.json()["assistant_message"]["evidence_status"], "grounded")

        # Step 9: Compile & export JSON and PDF Evidence Readiness Reports
        rpt = client.get(f"/api/v1/transactions/{txn_id}/report")
        self.assertEqual(rpt.status_code, 200, rpt.text)
        rpt_body = rpt.json()
        self.assertEqual(rpt_body["readiness_status"], "READY_FOR_REVIEW")
        self.assertEqual(len(rpt_body["documents"]), 5)
        self.assertGreater(len(rpt_body["timeline"]), 0)
        self.assertTrue(
            any(ev["event_type"] == "field_updated" for ev in rpt_body["timeline"])
        )

        json_dl = client.get(f"/api/v1/transactions/{txn_id}/report/export?format=json")
        self.assertEqual(json_dl.status_code, 200)
        self.assertIn("attachment; filename=\"PRAMAAN-Dossier-", json_dl.headers["content-disposition"])
        self.assertTrue(json_dl.json()["report_reference"].startswith("RPT-TXN-2026-0001-"))
        self.assertEqual(json_dl.json()["readiness_status"], rpt_body["readiness_status"])

        pdf_dl = client.get(f"/api/v1/transactions/{txn_id}/report/export?format=pdf")
        self.assertEqual(pdf_dl.status_code, 200)
        self.assertEqual(pdf_dl.headers["content-type"], "application/pdf")
        self.assertTrue(pdf_dl.content.startswith(b"%PDF"))

        parsed_pdf = pymupdf.open(stream=pdf_dl.content, filetype="pdf")
        extracted_pdf_text = "\n".join(p.get_text() for p in parsed_pdf)
        parsed_pdf.close()
        self.assertIn("READY_FOR_REVIEW", extracted_pdf_text)
        self.assertIn("Pramaan Precision Tools", extracted_pdf_text)
        self.assertIn("PO-2026-900", extracted_pdf_text)

        # Replace GRN with a short-receipt GRN (80 vs 100) -> stale verification -> ACTION_REQUIRED -> re-verify -> short receipt fail
        rep_res = client.post(
            f"/api/v1/documents/{grn_id}/replace",
            headers={"X-CSRF-Token": csrf},
            files={
                "file": (
                    "grn-900-v2.pdf",
                    _make_pdf(
                        [
                            "PRAMAAN Updated GRN v2 PO-2026-900",
                            "Received quantity: 80 PCS short receipt noted",
                            "Supplier: Pramaan Precision Tools",
                        ]
                    ),
                    "application/pdf",
                )
            },
            data={"replace_reason": "Updated buyer GRN v2 with 80 PCS accepted"},
        )
        self.assertEqual(rep_res.status_code, 200, rep_res.text)

        stale_readiness = client.get(f"/api/v1/transactions/{txn_id}/readiness").json()
        self.assertTrue(stale_readiness["verification_freshness"]["is_stale"])
        self.assertEqual(stale_readiness["readiness_status"], "ACTION_REQUIRED")

        with patch(
            "app.services.ai_extraction_service._http_post",
            return_value=_gemini_json_resp(
                _doc_payload(
                    doc_number="GRN-900-V2",
                    doc_date="2026-10-14",
                    subtotal=None,
                    gst_amount=None,
                    grand_total=None,
                    unit_price=None,
                    qty="80",
                    received_qty="80",
                )
            ),
        ):
            self.assertEqual(
                client.post(f"/api/v1/documents/{grn_id}/extract", headers={"X-CSRF-Token": csrf}).status_code,
                200,
            )

        reverify = client.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf})
        self.assertEqual(reverify.status_code, 200)
        self.assertEqual(reverify.json()["overall_status"], "mismatch_detected")
        short_readiness = client.get(f"/api/v1/transactions/{txn_id}/readiness").json()
        self.assertEqual(short_readiness["readiness_status"], "ACTION_REQUIRED")
        self.assertGreater(short_readiness["discrepancy_count"], 0)

    def test_realistic_missing_duplicate_corrupted_and_mismatch_cases(self) -> None:
        client, csrf, txn_id = self._register_and_txn(
            "e2e.edges@example.com", "Pramaan Edge Corp", invoice_no="INV-EDGE-1"
        )
        other_client, _csrf2, _tx2 = self._register_and_txn(
            "e2e.other@example.com", "Other Supplier", invoice_no="INV-OTH-1"
        )

        # Duplicate document upload -> 409 Conflict
        dup_pdf = _make_pdf(
            [
                "PO-2026-900 Duplicate Test File Precision Turbine Housing",
                "Buyer: Kaveri Heavy Engineering | Supplier: Pramaan Edge Corp",
            ]
        )
        u1 = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("po-orig.pdf", dup_pdf, "application/pdf")},
            data={"category": "purchase_order"},
        )
        self.assertEqual(u1.status_code, 201, u1.text)
        u_dup = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("po-copy.pdf", dup_pdf, "application/pdf")},
            data={"category": "purchase_order"},
        )
        self.assertEqual(u_dup.status_code, 409)

        # Corrupted / spoofed PDF upload -> rejected cleanly (400 / 415 / 422)
        u_bad = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("corrupt.pdf", b"NOT-A-VALID-PDF-HEADER-000", "application/pdf")},
            data={"category": "tax_invoice"},
        )
        self.assertIn(u_bad.status_code, {400, 415, 422})

        # Upload & extract mismatched Invoice (120 units @ 1100 = 155,760 vs PO 100 @ 1000 = 118,000) + partial DC (50)
        with patch(
            "app.services.ai_extraction_service._http_post",
            return_value=_gemini_json_resp(
                _doc_payload(doc_number="PO-2026-900", doc_date="2026-10-01", qty="100")
            ),
        ):
            self.assertEqual(
                client.post(f"/api/v1/documents/{u1.json()['id']}/extract", headers={"X-CSRF-Token": csrf}).status_code,
                200,
            )

        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="tax_invoice",
            filename="inv-bad.pdf",
            marker="BAD-INV",
            payload=_doc_payload(
                doc_number="INV-EDGE-1",
                doc_date="2026-10-15",
                inv_ref="INV-EDGE-1",
                qty="120",
                unit_price="1100.00",
                subtotal="132000.00",
                gst_amount="23760.00",
                grand_total="155760.00",
            ),
        )
        self._upload_and_extract(
            client,
            csrf,
            txn_id,
            category="delivery_challan",
            filename="dc-partial.pdf",
            marker="PARTIAL-DC",
            payload=_doc_payload(
                doc_number="DC-P1",
                doc_date="2026-10-10",
                subtotal=None,
                gst_amount=None,
                grand_total=None,
                unit_price=None,
                qty="50",
                delivered_qty="50",
            ),
        )

        # Verify & inspect Readiness + Report with missing GRN + partial delivery + invoice mismatch
        self.assertEqual(
            client.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf}).status_code,
            200,
        )
        rd = client.get(f"/api/v1/transactions/{txn_id}/readiness").json()
        self.assertEqual(rd["readiness_status"], "ACTION_REQUIRED")
        rule_codes = {f["rule_code"] for f in rd["confirmed_discrepancies"]}
        self.assertIn("INV_VS_PO_AMOUNT", rule_codes)
        self.assertIn("CUMULATIVE_DELIVERY_VS_PO", rule_codes)
        missing_keys = {m["issue_key"] for m in rd["missing_evidence"]}
        self.assertIn("MISSING_DOC_GOODS_RECEIPT_NOTE", missing_keys)

        # Security: cross-business & unauthenticated access to reports blocked cleanly
        anon = TestClient(app)
        self.assertEqual(anon.get(f"/api/v1/transactions/{txn_id}/report").status_code, 401)
        self.assertEqual(anon.get(f"/api/v1/transactions/{txn_id}/report/export").status_code, 401)
        self.assertEqual(other_client.get(f"/api/v1/transactions/{txn_id}/report").status_code, 404)
        self.assertEqual(other_client.get(f"/api/v1/transactions/{txn_id}/report/export").status_code, 404)

        # Corrupted PDF with valid magic header fails extraction cleanly with 422
        tx2 = client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf},
            json={
                "title": "Corrupted PDF Check",
                "buyer_name": "Kaveri Heavy Engineering",
                "po_number": "PO-CORRUPT-1",
                "invoice_number": "INV-CORRUPT-1",
                "invoice_date": "2026-10-16",
                "claimed_amount": "10000.00",
                "currency": "INR",
                "status": "active",
            },
        )
        self.assertEqual(tx2.status_code, 201)
        tx2_id = tx2.json()["id"]
        bad_header_pdf = client.post(
            f"/api/v1/transactions/{tx2_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("broken.pdf", b"%PDF-1.4\n%%CORRUPTED-STREAM", "application/pdf")},
            data={"category": "purchase_order"},
        )
        self.assertEqual(bad_header_pdf.status_code, 201)
        bad_ext = client.post(
            f"/api/v1/documents/{bad_header_pdf.json()['id']}/extract",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(bad_ext.status_code, 422)

        # Bulk overview endpoints aggregate across both business transactions consistently
        r_ov = client.get("/api/v1/readiness/overview")
        self.assertEqual(r_ov.status_code, 200)
        self.assertEqual(r_ov.json()["total_transactions"], 2)
        self.assertEqual(r_ov.json()["action_required_count"], 2)

        v_ov = client.get("/api/v1/verification/overview")
        self.assertEqual(v_ov.status_code, 200)
        self.assertEqual(v_ov.json()["total_transactions"], 2)
        self.assertEqual(v_ov.json()["mismatch_count"], 1)
        self.assertEqual(v_ov.json()["unverified_count"], 1)
