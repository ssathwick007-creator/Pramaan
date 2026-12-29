import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFilter
import pymupdf
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_db
from app.core.config import get_settings
from app.core.rate_limit import agent_rate_limiter, login_rate_limiter
from app.main import app
from app.models import Base


def _build_commercial_pdf(title: str, subtitle: str, rows: list[str]) -> bytes:
    """Create a realistic formatted A4 trade document PDF with header block and tabular content."""
    pdf = pymupdf.open()
    page = pdf.new_page(width=595, height=842)
    navy = (20 / 255, 43 / 255, 85 / 255)
    page.draw_rect(pymupdf.Rect(0, 0, 595, 64), color=navy, fill=navy)
    page.insert_text((40, 28), title, fontsize=14, color=(1, 1, 1))
    page.insert_text((40, 48), subtitle, fontsize=9, color=(0.85, 0.9, 0.97))

    y = 92
    for row in rows:
        page.insert_text((40, y), row, fontsize=10, color=(0.1, 0.14, 0.22))
        y += 18
    raw = pdf.tobytes()
    pdf.close()
    return raw


def _build_degraded_scanned_pdf(lines: list[str]) -> bytes:
    """Render an image-only PDF simulating a skewed, slightly blurred office scan (triggers RapidOCR)."""
    img = Image.new("RGB", (1200, 1600), color=(248, 248, 244))
    draw = ImageDraw.Draw(img)
    draw.rectangle([(40, 40), (1160, 140)], fill=(20, 43, 85))
    draw.text((65, 72), "SCANNED GOODS RECEIPT NOTE", fill=(255, 255, 255))
    y = 190
    for line in lines:
        draw.text((65, y), line, fill=(35, 35, 40))
        y += 42
    # Apply subtle blur & rotation to simulate real scanner degradation
    degraded = img.rotate(0.6, fillcolor=(248, 248, 244)).filter(ImageFilter.GaussianBlur(radius=0.6))
    img_buf = io.BytesIO()
    degraded.save(img_buf, format="PNG")

    pdf = pymupdf.open()
    page = pdf.new_page(width=595, height=842)
    page.insert_image(page.rect, stream=img_buf.getvalue())
    raw = pdf.tobytes()
    pdf.close()
    return raw


def _gemini_resp(payload: dict) -> MagicMock:
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "candidates": [{"content": {"parts": [{"text": json.dumps(payload)}]}}]
    }
    return resp


class Phase4RealisticDocumentTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._db_path = Path(self._tmpdir.name) / "phase4_docs.db"
        self._storage_dir = Path(self._tmpdir.name) / "vault"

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
        self._settings.gemini_api_key = "test-phase4-realistic-key"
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

    def test_realistic_digital_and_degraded_scanned_documents_end_to_end(self) -> None:
        client = TestClient(app)
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Meera Kulkarni",
                "business_name": "Sahyadri Machined Components Pvt Ltd",
                "email": "meera@sahyadri.in",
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
                "title": "CNC Hydraulic Manifold Lot Q4",
                "buyer_name": "Bajaj Industrial Systems Ltd",
                "buyer_gstin": "27AABCB1234F1Z2",
                "po_number": "PO-BIS-2026-412",
                "po_date": "2026-10-02",
                "invoice_number": "SMC/26-27/108",
                "invoice_date": "2026-10-18",
                "claimed_amount": "236000.00",
                "currency": "INR",
                "payment_terms": "Net 45",
                "status": "active",
            },
        )
        self.assertEqual(tx.status_code, 201, tx.text)
        txn_id = tx.json()["id"]

        po_bytes = _build_commercial_pdf(
            "PURCHASE ORDER — PO-BIS-2026-412",
            "Buyer: Bajaj Industrial Systems Ltd (GSTIN 27AABCB1234F1Z2)",
            [
                "PO Date: 2026-10-02 | Payment Terms: Net 45",
                "Supplier: Sahyadri Machined Components Pvt Ltd",
                "Item 1: HYD-MNF-40 | CNC Hydraulic Manifold | Qty: 200 PCS | Unit Price: INR 1,000.00",
                "Taxable Subtotal: INR 200,000.00 | IGST 18%: INR 36,000.00 | Grand Total: INR 236,000.00",
            ],
        )
        inv_bytes = _build_commercial_pdf(
            "TAX INVOICE — SMC/26-27/108",
            "Supplier: Sahyadri Machined Components Pvt Ltd | Buyer PO Ref: PO-BIS-2026-412",
            [
                "Invoice Date: 2026-10-18 | Buyer: Bajaj Industrial Systems Ltd (27AABCB1234F1Z2)",
                "Item 1: HYD-MNF-40 | CNC Hydraulic Manifold | Qty: 200 PCS | Rate: INR 1,000.00",
                "Taxable Value: INR 200,000.00 | CGST 9%: INR 18,000.00 | SGST 9%: INR 18,000.00",
                "Total Invoice Amount: INR 236,000.00",
            ],
        )
        dc1_bytes = _build_commercial_pdf(
            "DELIVERY CHALLAN — DC-SMC-71",
            "Dispatch Batch 1 of 2 against PO-BIS-2026-412",
            [
                "Challan Date: 2026-10-10 | Vehicle: MH-14-AB-8821",
                "Item 1: HYD-MNF-40 | CNC Hydraulic Manifold | Dispatched Quantity: 120 PCS",
            ],
        )
        dc2_bytes = _build_commercial_pdf(
            "DELIVERY CHALLAN — DC-SMC-79",
            "Dispatch Batch 2 of 2 against PO-BIS-2026-412",
            [
                "Challan Date: 2026-10-14 | Vehicle: MH-14-CK-1904",
                "Item 1: HYD-MNF-40 | CNC Hydraulic Manifold | Dispatched Quantity: 80 PCS",
            ],
        )
        # Degraded image-only scanned GRN to trigger real RapidOCR + low-confidence flow
        grn_scan_bytes = _build_degraded_scanned_pdf(
            [
                "GRN No: GRN-BIS-991",
                "Date: 2026-10-16",
                "PO Reference: PO-BIS-2026-412",
                "Item: HYD-MNF-40 CNC Hydraulic Manifold",
                "Total Received Quantity: 200 PCS",
            ]
        )

        def _f(val: str | None, conf: float = 0.96) -> dict:
            return {"value": val, "confidence": conf if val is not None else 0.0, "source_page": 1 if val else None}

        fixtures = [
            (
                "purchase_order",
                "PO-BIS-2026-412.pdf",
                po_bytes,
                "pymupdf_text",
                {
                    "document_number": _f("PO-BIS-2026-412"),
                    "document_date": _f("2026-10-02"),
                    "po_reference": _f("PO-BIS-2026-412"),
                    "buyer_name": _f("Bajaj Industrial Systems Ltd"),
                    "buyer_gstin": _f("27AABCB1234F1Z2"),
                    "supplier_name": _f("Sahyadri Machined Components Pvt Ltd"),
                    "currency": _f("INR"),
                    "taxable_amount": _f("200000.00"),
                    "igst_amount": _f("36000.00"),
                    "gst_total": _f("36000.00"),
                    "grand_total": _f("236000.00"),
                    "line_items": [
                        {
                            "line_number": 1,
                            "product_code": "HYD-MNF-40",
                            "description": "CNC Hydraulic Manifold",
                            "quantity": "200",
                            "unit": "PCS",
                            "unit_price": "1000.00",
                            "taxable_amount": "200000.00",
                            "gst_rate": "18",
                            "gst_amount": "36000.00",
                            "total_amount": "236000.00",
                            "confidence": 0.96,
                            "source_page": 1,
                        }
                    ],
                },
            ),
            (
                "tax_invoice",
                "INV-SMC-108.pdf",
                inv_bytes,
                "pymupdf_text",
                {
                    "document_number": _f("SMC/26-27/108"),
                    "document_date": _f("2026-10-18"),
                    "po_reference": _f("PO-BIS-2026-412"),
                    "invoice_reference": _f("SMC/26-27/108"),
                    "buyer_name": _f("Bajaj Industrial Systems Ltd"),
                    "buyer_gstin": _f("27AABCB1234F1Z2"),
                    "supplier_name": _f("Sahyadri Machined Components Pvt Ltd"),
                    "currency": _f("INR"),
                    "taxable_amount": _f("200000.00"),
                    "cgst_amount": _f("18000.00"),
                    "sgst_amount": _f("18000.00"),
                    "gst_total": _f("36000.00"),
                    "grand_total": _f("236000.00"),
                    "line_items": [
                        {
                            "line_number": 1,
                            "product_code": "HYD-MNF-40",
                            "description": "CNC Hydraulic Manifold",
                            "quantity": "200",
                            "unit": "PCS",
                            "unit_price": "1000.00",
                            "taxable_amount": "200000.00",
                            "gst_rate": "18",
                            "gst_amount": "36000.00",
                            "total_amount": "236000.00",
                            "confidence": 0.96,
                            "source_page": 1,
                        }
                    ],
                },
            ),
            (
                "delivery_challan",
                "DC-SMC-71.pdf",
                dc1_bytes,
                "pymupdf_text",
                {
                    "document_number": _f("DC-SMC-71"),
                    "document_date": _f("2026-10-10"),
                    "po_reference": _f("PO-BIS-2026-412"),
                    "total_delivered_quantity": _f("120"),
                    "line_items": [
                        {
                            "line_number": 1,
                            "product_code": "HYD-MNF-40",
                            "description": "CNC Hydraulic Manifold",
                            "quantity": "120",
                            "delivered_quantity": "120",
                            "confidence": 0.95,
                            "source_page": 1,
                        }
                    ],
                },
            ),
            (
                "delivery_challan",
                "DC-SMC-79.pdf",
                dc2_bytes,
                "pymupdf_text",
                {
                    "document_number": _f("DC-SMC-79"),
                    "document_date": _f("2026-10-14"),
                    "po_reference": _f("PO-BIS-2026-412"),
                    "total_delivered_quantity": _f("80"),
                    "line_items": [
                        {
                            "line_number": 1,
                            "product_code": "HYD-MNF-40",
                            "description": "CNC Hydraulic Manifold",
                            "quantity": "80",
                            "delivered_quantity": "80",
                            "confidence": 0.95,
                            "source_page": 1,
                        }
                    ],
                },
            ),
            (
                "goods_receipt_note",
                "GRN-BIS-991-scan.pdf",
                grn_scan_bytes,
                "rapidocr_pdf",
                {
                    "document_number": _f("GRN-BIS-991", conf=0.58),  # Low confidence from blurry scan
                    "document_date": _f("2026-10-16"),
                    "po_reference": _f("PO-BIS-2026-412"),
                    "total_received_quantity": _f("200"),
                    "line_items": [
                        {
                            "line_number": 1,
                            "product_code": "HYD-MNF-40",
                            "description": "CNC Hydraulic Manifold",
                            "quantity": "200",
                            "received_quantity": "200",
                            "confidence": 0.91,
                            "source_page": 1,
                        }
                    ],
                },
            ),
        ]

        grn_ext_run: dict = {}
        for cat, fname, raw_bytes, expected_method, payload in fixtures:
            up = client.post(
                f"/api/v1/transactions/{txn_id}/documents",
                headers={"X-CSRF-Token": csrf},
                files={"file": (fname, raw_bytes, "application/pdf")},
                data={"category": cat},
            )
            self.assertEqual(up.status_code, 201, up.text)
            doc_id = up.json()["id"]
            with patch(
                "app.services.ai_extraction_service._http_post",
                return_value=_gemini_resp(payload),
            ):
                ext = client.post(
                    f"/api/v1/documents/{doc_id}/extract",
                    headers={"X-CSRF-Token": csrf},
                )
                self.assertEqual(ext.status_code, 200, ext.text)
                body = ext.json()
                self.assertEqual(body["extraction_method"], expected_method)
                if cat == "goods_receipt_note":
                    grn_ext_run = body

        # Before human review of scanned GRN -> verification & readiness require human review (ACTION_REQUIRED)
        client.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf})
        rd_before = client.get(f"/api/v1/transactions/{txn_id}/readiness").json()
        self.assertEqual(rd_before["readiness_status"], "ACTION_REQUIRED")
        self.assertGreater(rd_before["uncertain_count"], 0)

        # Human confirms/corrects low-confidence scanned GRN number -> re-verify -> READY_FOR_REVIEW
        grn_num_field = next(f for f in grn_ext_run["fields"] if f["field_key"] == "document_number")
        self.assertEqual(
            client.patch(
                f"/api/v1/extractions/{grn_ext_run['id']}/fields/{grn_num_field['id']}",
                headers={"X-CSRF-Token": csrf},
                json={"review_status": "corrected", "corrected_value": "GRN-BIS-991"},
            ).status_code,
            200,
        )
        v_clean = client.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf})
        self.assertEqual(v_clean.json()["overall_status"], "verified")

        rd_after = client.get(f"/api/v1/transactions/{txn_id}/readiness").json()
        self.assertEqual(rd_after["readiness_status"], "READY_FOR_REVIEW")
        self.assertEqual(rd_after["quantity_reconciliation"]["ordered_total"], "200")
        self.assertEqual(rd_after["quantity_reconciliation"]["delivered_total"], "200")
        self.assertEqual(rd_after["quantity_reconciliation"]["received_total"], "200")

        # Export updated paginated PDF Dossier and verify Page 1 of N footer renders cleanly
        pdf_res = client.get(f"/api/v1/transactions/{txn_id}/report/export?format=pdf")
        self.assertEqual(pdf_res.status_code, 200)
        parsed = pymupdf.open(stream=pdf_res.content, filetype="pdf")
        all_text = "\n".join(p.get_text() for p in parsed)
        parsed.close()
        self.assertIn("Page 1 of", all_text)
        self.assertIn("READY_FOR_REVIEW", all_text)

        # Upstream Gemini 429 rate-limit responses degrade cleanly to 503 without leaking keys
        rate_limit_resp = MagicMock()
        rate_limit_resp.status_code = 429

        up_rl = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={
                "file": (
                    "PO-RL.pdf",
                    _build_commercial_pdf(
                        "PURCHASE ORDER — PO-RL",
                        "Rate limit check fixture",
                        ["Line 1: Item A Qty 10"],
                    ),
                    "application/pdf",
                )
            },
            data={"category": "other"},
        )
        self.assertEqual(up_rl.status_code, 201)
        with patch("app.services.ai_extraction_service._http_post", return_value=rate_limit_resp):
            ext_rl = client.post(
                f"/api/v1/documents/{up_rl.json()['id']}/extract",
                headers={"X-CSRF-Token": csrf},
            )
            self.assertEqual(ext_rl.status_code, 503)
            self.assertIn("rate limit", ext_rl.json()["detail"].lower())

        with patch("app.services.agent_llm_service._http_post_agent", return_value=rate_limit_resp):
            ag_rl = client.post(
                f"/api/v1/transactions/{txn_id}/agent/chat",
                headers={"X-CSRF-Token": csrf},
                json={"question": "Any rate limit check?"},
            )
            self.assertEqual(ag_rl.status_code, 503)
            self.assertIn("rate limit", ag_rl.json()["detail"].lower())
