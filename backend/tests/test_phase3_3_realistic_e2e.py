import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
import pymupdf
from PIL import Image, ImageDraw, ImageFilter
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_db
from app.core.config import get_settings
from app.core.rate_limit import login_rate_limiter
from app.main import app
from app.models import Base


def _pdf_from_lines(pages: list[list[str]]) -> bytes:
    doc = pymupdf.open()
    for lines in pages:
        page = doc.new_page()
        y = 64
        for line in lines:
            page.insert_text((54, y), line, fontsize=11)
            y += 18
    data = doc.tobytes()
    doc.close()
    return data


def _image_from_lines(lines: list[str], *, fmt: str = "PNG", blurry: bool = False) -> bytes:
    img = Image.new("RGB", (1100, max(440, 80 + len(lines) * 36)), color="white")
    draw = ImageDraw.Draw(img)
    y = 40
    ink = (150, 150, 150) if blurry else (15, 23, 42)
    for line in lines:
        draw.text((40, y), line, fill=ink)
        y += 32
    if blurry:
        img = img.filter(ImageFilter.GaussianBlur(radius=2.2))
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def _scanned_pdf_from_lines(lines: list[str]) -> bytes:
    png_bytes = _image_from_lines(lines, fmt="PNG")
    doc = pymupdf.open()
    page = doc.new_page(width=1100, height=560)
    page.insert_image(pymupdf.Rect(0, 0, 1100, 560), stream=png_bytes)
    data = doc.tobytes()
    doc.close()
    return data


def _mock_gemini_response(payload: dict) -> MagicMock:
    resp = MagicMock()
    resp.status_code = 200
    resp.json.return_value = {
        "candidates": [{"content": {"parts": [{"text": json.dumps(payload)}]}}]
    }
    return resp


def _empty_field() -> dict:
    return {"value": None, "confidence": 0.0, "source_page": None, "source_snippet": None}


def _field(value: str, conf: float = 0.94, page: int = 1, snippet: str | None = None) -> dict:
    return {
        "value": value,
        "confidence": conf,
        "source_page": page,
        "source_snippet": snippet or value[:120],
    }


class Phase33RealisticE2ETests(unittest.TestCase):
    """Realistic multi-document trade scenario validating Phase 3.1-3.3 end to end."""

    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._db_path = Path(self._tmpdir.name) / "realistic_e2e.db"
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
        self._orig_gemini_key = self._settings.gemini_api_key
        self._settings.document_storage_dir = str(self._storage_dir)
        self._settings.gemini_api_key = "test-realistic-e2e-key-value"

    def tearDown(self) -> None:
        self._settings.document_storage_dir = self._orig_storage
        self._settings.gemini_api_key = self._orig_gemini_key
        app.dependency_overrides.clear()
        login_rate_limiter.clear_all()
        self.engine.dispose()
        self._tmpdir.cleanup()

    def _setup_workspace(self) -> tuple[TestClient, str, str]:
        client = TestClient(app)
        reg = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Arjun Mehta",
                "business_name": "Shakti Precision Components Pvt Ltd",
                "email": "arjun@shaktiprecision.in",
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
                "title": "Mahindra Shafts, Bearings & Gaskets Lot",
                "buyer_name": "Mahindra Industrial Assemblies Ltd",
                "buyer_gstin": "27AABCM9981E1Z4",
                "po_number": "PO-MIC-2026-104",
                "po_date": "2026-10-05",
                "invoice_number": "INV-SPC-2026-882",
                "invoice_date": "2026-10-18",
                "claimed_amount": "218300.00",
                "currency": "INR",
                "payment_due_date": "2026-11-17",
                "payment_terms": "Net 30 days",
                "status": "active",
            },
        )
        self.assertEqual(tx.status_code, 201, tx.text)
        return client, csrf, tx.json()["id"]

    def test_realistic_five_document_transaction_and_version_history(self) -> None:
        client, csrf, txn_id = self._setup_workspace()

        # 1. Realistic digital PO PDF (2 pages)
        po_bytes = _pdf_from_lines(
            [
                [
                    "PURCHASE ORDER: PO-MIC-2026-104 | Date: 2026-10-05",
                    "Buyer: Mahindra Industrial Assemblies Ltd | GSTIN: 27AABCM9981E1Z4",
                    "Supplier: Shakti Precision Components Pvt Ltd | GSTIN: 27AABCS4512K1Z8",
                    "Payment Terms: Net 30 days | Currency: INR",
                ],
                [
                    "Line 1 | SHA-401 | Precision Alloy Shaft 40mm | Qty: 100 Pcs | Rate: 1200.00 | Amt: 120000.00",
                    "Line 2 | BRG-220 | Sealed Ball Bearing 22mm | Qty: 200 Pcs | Rate: 250.00 | Amt: 50000.00",
                    "Line 3 | GSK-095 | Industrial Viton Gasket | Qty: 150 Pcs | Rate: 100.00 | Amt: 15000.00",
                    "Taxable Subtotal: 185000.00 | GST (18%): 33300.00 | Grand Total: INR 218300.00",
                ],
            ]
        )

        # 2. Realistic digital Tax Invoice PDF
        inv_bytes = _pdf_from_lines(
            [
                [
                    "TAX INVOICE: INV-SPC-2026-882 | Date: 2026-10-18",
                    "PO Reference: PO-MIC-2026-104",
                    "Supplier: Shakti Precision Components Pvt Ltd | GSTIN: 27AABCS4512K1Z8",
                    "Buyer: Mahindra Industrial Assemblies Ltd | GSTIN: 27AABCM9981E1Z4",
                    "1. SHA-401 Precision Alloy Shaft 40mm | 100 Pcs | 1200.00 | 120000.00",
                    "2. BRG-220 Sealed Ball Bearing 22mm | 200 Pcs | 250.00 | 50000.00",
                    "3. GSK-095 Industrial Viton Gasket | 150 Pcs | 100.00 | 15000.00",
                    "Taxable: 185000.00 | CGST 9%: 16650.00 | SGST 9%: 16650.00 | Grand Total: 218300.00",
                ]
            ]
        )

        # 3. Scanned Delivery Challan #1 (Batch 1 partial dispatch)
        dc1_bytes = _scanned_pdf_from_lines(
            [
                "DELIVERY CHALLAN DC-SPC-2026-301 Date 2026-10-12",
                "PO Ref PO-MIC-2026-104 Vehicle MH12PQ4410",
                "SHA-401 Precision Alloy Shaft 40mm Delivered 60 Pcs",
                "BRG-220 Sealed Ball Bearing 22mm Delivered 120 Pcs",
                "GSK-095 Industrial Viton Gasket Delivered 150 Pcs",
                "Total Delivered Qty 330 Pcs",
            ]
        )

        # 4. Delivery Challan #2 PNG image (Batch 2 dispatch)
        dc2_bytes = _image_from_lines(
            [
                "DELIVERY CHALLAN DC-SPC-2026-302 Date 2026-10-16",
                "PO Ref PO-MIC-2026-104 Vehicle MH12RS8821",
                "SHA-401 Precision Alloy Shaft 40mm Delivered 40 Pcs",
                "BRG-220 Sealed Ball Bearing 22mm Delivered 80 Pcs",
                "Total Delivered Qty 120 Pcs",
            ],
            fmt="PNG",
        )

        # 5. Goods Receipt Note JPG image (short receipt on Shafts & Gaskets)
        grn_bytes = _image_from_lines(
            [
                "GOODS RECEIPT NOTE GRN-MIC-2026-771 Date 2026-10-19",
                "PO Ref PO-MIC-2026-104 Invoice INV-SPC-2026-882",
                "SHA-401 Received 98 Pcs Delivered 100 Pcs",
                "BRG-220 Received 200 Pcs Delivered 200 Pcs",
                "GSK-095 Received 145 Pcs Delivered 150 Pcs",
                "Total Received Qty 443 Pcs",
            ],
            fmt="JPEG",
        )

        uploads = [
            ("purchase_order", "PO-MIC-2026-104.pdf", po_bytes, "application/pdf"),
            ("tax_invoice", "INV-SPC-2026-882.pdf", inv_bytes, "application/pdf"),
            ("delivery_challan", "DC-SPC-2026-301.pdf", dc1_bytes, "application/pdf"),
            ("delivery_challan", "DC-SPC-2026-302.png", dc2_bytes, "image/png"),
            ("goods_receipt_note", "GRN-MIC-2026-771.jpg", grn_bytes, "image/jpeg"),
        ]

        doc_records: list[dict] = []
        for cat, fname, content, mime in uploads:
            res = client.post(
                f"/api/v1/transactions/{txn_id}/documents",
                headers={"X-CSRF-Token": csrf},
                files={"file": (fname, content, mime)},
                data={"category": cat},
            )
            self.assertEqual(res.status_code, 201, res.text)
            body = res.json()
            self.assertEqual(body["sha256_hash"], hashlib.sha256(content).hexdigest())
            dl = client.get(f"/api/v1/documents/{body['id']}/content?download=true")
            self.assertEqual(dl.status_code, 200)
            self.assertEqual(dl.content, content)
            doc_records.append(body)

        # Duplicate upload check on exact PO bytes
        dup_res = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("PO-duplicate.pdf", po_bytes, "application/pdf")},
            data={"category": "purchase_order"},
        )
        self.assertEqual(dup_res.status_code, 409)

        po_payload = {
            "document_type_detected": "purchase_order",
            "document_number": _field("PO-MIC-2026-104", 0.97, 1, "PURCHASE ORDER: PO-MIC-2026-104"),
            "document_date": _field("2026-10-05", 0.96, 1, "Date: 2026-10-05"),
            "po_reference": _field("PO-MIC-2026-104", 0.97, 1),
            "invoice_reference": _empty_field(),
            "buyer_name": _field("Mahindra Industrial Assemblies Ltd", 0.96, 1),
            "buyer_gstin": _field("27AABCM9981E1Z4", 0.95, 1),
            "buyer_address": _empty_field(),
            "supplier_name": _field("Shakti Precision Components Pvt Ltd", 0.96, 1),
            "supplier_gstin": _field("27AABCS4512K1Z8", 0.95, 1),
            "supplier_address": _empty_field(),
            "currency": _field("INR", 0.99, 2),
            "taxable_amount": _field("185000.00", 0.95, 2, "Taxable Subtotal: 185000.00"),
            "cgst_amount": _empty_field(),
            "sgst_amount": _empty_field(),
            "igst_amount": _empty_field(),
            "gst_total": _field("33300.00", 0.95, 2, "GST (18%): 33300.00"),
            "grand_total": _field("218300.00", 0.97, 2, "Grand Total: INR 218300.00"),
            "delivery_date": _empty_field(),
            "vehicle_number": _empty_field(),
            "eway_bill_number": _empty_field(),
            "total_delivered_quantity": _empty_field(),
            "total_received_quantity": _empty_field(),
            "payment_terms": _field("Net 30 days", 0.94, 1),
            "line_items": [
                {
                    "line_number": 1,
                    "product_code": "SHA-401",
                    "description": "Precision Alloy Shaft 40mm",
                    "quantity": "100",
                    "unit": "Pcs",
                    "unit_price": "1200.00",
                    "taxable_amount": "120000.00",
                    "gst_rate": "18",
                    "gst_amount": "21600.00",
                    "total_amount": "141600.00",
                    "delivered_quantity": None,
                    "received_quantity": None,
                    "confidence": 0.96,
                    "source_page": 2,
                    "source_snippet": "Line 1 | SHA-401 | Precision Alloy Shaft 40mm",
                },
                {
                    "line_number": 2,
                    "product_code": "BRG-220",
                    "description": "Sealed Ball Bearing 22mm",
                    "quantity": "200",
                    "unit": "Pcs",
                    "unit_price": "250.00",
                    "taxable_amount": "50000.00",
                    "gst_rate": "18",
                    "gst_amount": "9000.00",
                    "total_amount": "59000.00",
                    "delivered_quantity": None,
                    "received_quantity": None,
                    "confidence": 0.95,
                    "source_page": 2,
                    "source_snippet": "Line 2 | BRG-220 | Sealed Ball Bearing 22mm",
                },
                {
                    "line_number": 3,
                    "product_code": "GSK-095",
                    "description": "Industrial Viton Gasket",
                    "quantity": "150",
                    "unit": "Pcs",
                    "unit_price": "100.00",
                    "taxable_amount": "15000.00",
                    "gst_rate": "18",
                    "gst_amount": "2700.00",
                    "total_amount": "17700.00",
                    "delivered_quantity": None,
                    "received_quantity": None,
                    "confidence": 0.95,
                    "source_page": 2,
                    "source_snippet": "Line 3 | GSK-095 | Industrial Viton Gasket",
                },
            ],
            "extraction_notes": None,
        }

        inv_payload = {
            **po_payload,
            "document_type_detected": "tax_invoice",
            "document_number": _field("INV-SPC-2026-882", 0.97, 1),
            "document_date": _field("2026-10-18", 0.97, 1),
            "invoice_reference": _field("INV-SPC-2026-882", 0.97, 1),
            "cgst_amount": _field("16650.00", 0.96, 1),
            "sgst_amount": _field("16650.00", 0.96, 1),
        }

        dc1_payload = {
            "document_type_detected": "delivery_challan",
            "document_number": _field("DC-SPC-2026-301", 0.89, 1),
            "document_date": _field("2026-10-12", 0.89, 1),
            "po_reference": _field("PO-MIC-2026-104", 0.9, 1),
            "invoice_reference": _empty_field(),
            "buyer_name": _empty_field(),
            "buyer_gstin": _empty_field(),
            "buyer_address": _empty_field(),
            "supplier_name": _empty_field(),
            "supplier_gstin": _empty_field(),
            "supplier_address": _empty_field(),
            "currency": _empty_field(),
            "taxable_amount": _empty_field(),
            "cgst_amount": _empty_field(),
            "sgst_amount": _empty_field(),
            "igst_amount": _empty_field(),
            "gst_total": _empty_field(),
            "grand_total": _empty_field(),
            "delivery_date": _field("2026-10-12", 0.88, 1),
            "vehicle_number": _field("MH12PQ4410", 0.86, 1),
            "eway_bill_number": _empty_field(),
            "total_delivered_quantity": _field("330", 0.89, 1),
            "total_received_quantity": _empty_field(),
            "payment_terms": _empty_field(),
            "line_items": [
                {"line_number": 1, "product_code": "SHA-401", "description": "Precision Alloy Shaft 40mm", "delivered_quantity": "60", "unit": "Pcs", "confidence": 0.88, "source_page": 1},
                {"line_number": 2, "product_code": "BRG-220", "description": "Sealed Ball Bearing 22mm", "delivered_quantity": "120", "unit": "Pcs", "confidence": 0.88, "source_page": 1},
                {"line_number": 3, "product_code": "GSK-095", "description": "Industrial Viton Gasket", "delivered_quantity": "150", "unit": "Pcs", "confidence": 0.88, "source_page": 1},
            ],
            "extraction_notes": None,
        }

        dc2_payload = {
            **dc1_payload,
            "document_number": _field("DC-SPC-2026-302", 0.91, 1),
            "document_date": _field("2026-10-16", 0.91, 1),
            "delivery_date": _field("2026-10-16", 0.91, 1),
            "vehicle_number": _field("MH12RS8821", 0.88, 1),
            "total_delivered_quantity": _field("120", 0.9, 1),
            "line_items": [
                {"line_number": 1, "product_code": "SHA-401", "description": "Precision Alloy Shaft 40mm", "delivered_quantity": "40", "unit": "Pcs", "confidence": 0.9, "source_page": 1},
                {"line_number": 2, "product_code": "BRG-220", "description": "Sealed Ball Bearing 22mm", "delivered_quantity": "80", "unit": "Pcs", "confidence": 0.9, "source_page": 1},
            ],
        }

        grn_payload = {
            **dc1_payload,
            "document_type_detected": "goods_receipt_note",
            "document_number": _field("GRN-MIC-2026-771", 0.9, 1),
            "document_date": _field("2026-10-19", 0.9, 1),
            "invoice_reference": _field("INV-SPC-2026-882", 0.9, 1),
            "delivery_date": _field("2026-10-19", 0.9, 1),
            "vehicle_number": _empty_field(),
            "total_delivered_quantity": _field("450", 0.88, 1),
            "total_received_quantity": _field("443", 0.89, 1),
            "line_items": [
                {"line_number": 1, "product_code": "SHA-401", "description": "Precision Alloy Shaft 40mm", "delivered_quantity": "100", "received_quantity": "98", "unit": "Pcs", "confidence": 0.89, "source_page": 1},
                {"line_number": 2, "product_code": "BRG-220", "description": "Sealed Ball Bearing 22mm", "delivered_quantity": "200", "received_quantity": "200", "unit": "Pcs", "confidence": 0.91, "source_page": 1},
                {"line_number": 3, "product_code": "GSK-095", "description": "Industrial Viton Gasket", "delivered_quantity": "150", "received_quantity": "145", "unit": "Pcs", "confidence": 0.88, "source_page": 1},
            ],
        }

        mock_responses = [
            _mock_gemini_response(po_payload),
            _mock_gemini_response(inv_payload),
            _mock_gemini_response(dc1_payload),
            _mock_gemini_response(dc2_payload),
            _mock_gemini_response(grn_payload),
        ]

        runs: list[dict] = []
        with patch("app.services.ai_extraction_service._http_post", side_effect=mock_responses):
            for rec in doc_records:
                ext = client.post(
                    f"/api/v1/documents/{rec['id']}/extract",
                    headers={"X-CSRF-Token": csrf},
                )
                self.assertEqual(ext.status_code, 200, ext.text)
                runs.append(ext.json())

        # Verify PO multi-page PyMuPDF extraction & line items
        po_run = runs[0]
        self.assertEqual(po_run["extraction_method"], "pymupdf_text")
        self.assertEqual(po_run["page_count"], 2)
        self.assertEqual(len(po_run["line_items"]), 3)
        self.assertEqual(po_run["line_items"][0]["source_page"], 2)
        self.assertIn("PO-MIC-2026-104", po_run["raw_extracted_text"])

        # Verify Scanned PDF DC1 and Image DC2 / GRN ran through real RapidOCR
        self.assertEqual(runs[2]["extraction_method"], "rapidocr_pdf")
        self.assertIn("DC-SPC-2026-301", runs[2]["raw_extracted_text"])
        self.assertEqual(runs[3]["extraction_method"], "rapidocr_image")
        self.assertIn("DC-SPC-2026-302", runs[3]["raw_extracted_text"])
        self.assertEqual(runs[4]["extraction_method"], "rapidocr_image")
        self.assertIn("GRN-MIC-2026-771", runs[4]["raw_extracted_text"])

        # Verify Replacement preserves v1 historical extraction AND does not misattribute v1 to v2!
        inv_doc_id = doc_records[1]["id"]
        inv_v1_run_id = runs[1]["id"]
        inv_v2_bytes = _image_from_lines(
            [
                "AMENDED TAX INVOICE INV-SPC-2026-882-R1",
                "PO Ref PO-MIC-2026-104 Grand Total INR 218300.00",
            ],
            fmt="PNG",
        )
        rep = client.post(
            f"/api/v1/documents/{inv_doc_id}/replace",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("INV-SPC-2026-882-R1.png", inv_v2_bytes, "image/png")},
            data={"replace_reason": "Amended signed copy"},
        )
        self.assertEqual(rep.status_code, 200, rep.text)
        self.assertEqual(rep.json()["current_version_number"], 2)

        # Active v2 has no extraction yet -> /extraction returns 404 rather than pretending v1 belongs to v2
        self.assertEqual(client.get(f"/api/v1/documents/{inv_doc_id}/extraction").status_code, 404)

        # Historical v1 run remains listed and retrievable in full via /extractions/{run_id}
        history = client.get(f"/api/v1/documents/{inv_doc_id}/extractions")
        self.assertEqual(history.status_code, 200)
        self.assertEqual(len(history.json()["runs"]), 1)
        self.assertEqual(history.json()["runs"][0]["version_number"], 1)

        hist_detail = client.get(f"/api/v1/extractions/{inv_v1_run_id}")
        self.assertEqual(hist_detail.status_code, 200, hist_detail.text)
        self.assertEqual(hist_detail.json()["version_number"], 1)
        self.assertEqual(len(hist_detail.json()["line_items"]), 3)

        # Review/accept historical v1 run must NOT overwrite v2 document_status ("uploaded")
        client.post(
            f"/api/v1/extractions/{inv_v1_run_id}/review",
            headers={"X-CSRF-Token": csrf},
            json={"decision": "accept_all"},
        )
        self.assertEqual(
            client.get(f"/api/v1/documents/{inv_doc_id}").json()["document_status"],
            "uploaded",
        )

    def test_incomplete_inconsistent_and_low_quality_documents(self) -> None:
        client, csrf, txn_id = self._setup_workspace()

        # 1. Incomplete PO (missing grand_total & buyer_gstin)
        incomplete_po = _pdf_from_lines([["PURCHASE ORDER DRAFT", "Buyer: Mahindra Industrial Assemblies Ltd"]])
        up_inc = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("incomplete_po.pdf", incomplete_po, "application/pdf")},
            data={"category": "purchase_order"},
        )
        self.assertEqual(up_inc.status_code, 201)
        inc_doc_id = up_inc.json()["id"]

        incomplete_payload = {
            "document_type_detected": "purchase_order",
            "document_number": _empty_field(),
            "document_date": _empty_field(),
            "po_reference": _empty_field(),
            "invoice_reference": _empty_field(),
            "buyer_name": _field("Mahindra Industrial Assemblies Ltd", 0.91, 1),
            "buyer_gstin": _empty_field(),
            "buyer_address": _empty_field(),
            "supplier_name": _empty_field(),
            "supplier_gstin": _empty_field(),
            "supplier_address": _empty_field(),
            "currency": _empty_field(),
            "taxable_amount": _empty_field(),
            "cgst_amount": _empty_field(),
            "sgst_amount": _empty_field(),
            "igst_amount": _empty_field(),
            "gst_total": _empty_field(),
            "grand_total": _empty_field(),
            "delivery_date": _empty_field(),
            "vehicle_number": _empty_field(),
            "eway_bill_number": _empty_field(),
            "total_delivered_quantity": _empty_field(),
            "total_received_quantity": _empty_field(),
            "payment_terms": _empty_field(),
            "line_items": [],
            "extraction_notes": "Document missing PO number, supplier details, and total.",
        }

        # 2. Blurry / low-quality image scan -> low confidence -> needs_review
        blurry_jpg = _image_from_lines(["INVOICE 882 AMT 218300"], fmt="JPEG", blurry=True)
        up_blur = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("blurry_scan.jpg", blurry_jpg, "image/jpeg")},
            data={"category": "tax_invoice"},
        )
        self.assertEqual(up_blur.status_code, 201)
        blur_doc_id = up_blur.json()["id"]

        low_conf_payload = {
            **incomplete_payload,
            "document_type_detected": "tax_invoice",
            "document_number": _field("882", 0.44, 1),
            "grand_total": _field("218300", 0.49, 1),
        }

        with patch(
            "app.services.ai_extraction_service._http_post",
            side_effect=[_mock_gemini_response(incomplete_payload), _mock_gemini_response(low_conf_payload)],
        ):
            r_inc = client.post(
                f"/api/v1/documents/{inc_doc_id}/extract",
                headers={"X-CSRF-Token": csrf},
            ).json()
            r_blur = client.post(
                f"/api/v1/documents/{blur_doc_id}/extract",
                headers={"X-CSRF-Token": csrf},
            ).json()

        self.assertEqual(r_inc["review_status"], "needs_review")
        self.assertIn("document_number", r_inc["missing_fields"])
        self.assertIn("grand_total", r_inc["missing_fields"])
        fields_inc = {f["field_key"]: f for f in r_inc["fields"]}
        self.assertIsNone(fields_inc["grand_total"]["extracted_value"])

        self.assertEqual(r_blur["extraction_method"], "rapidocr_image")
        self.assertEqual(r_blur["review_status"], "needs_review")
        self.assertLess(r_blur["overall_confidence"], 0.75)
