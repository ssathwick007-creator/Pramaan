r"""
Phase 4.1 & 4.2 Live Gemini QA Runner for PRAMAAN.

Usage (from backend/):
    .\.venv\Scripts\python.exe scripts\live_phase4_qa.py

Requires GEMINI_API_KEY to be configured in backend/.env or environment variables.
Never prints or persists API keys.
"""

from __future__ import annotations

import io
from pathlib import Path
import sys
import tempfile
import uuid

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw
import pymupdf
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.api.deps import get_db
from app.core.config import get_settings
from app.main import app
from app.models import Base


def _pdf_doc(title: str, lines: list[str]) -> bytes:
    doc = pymupdf.open()
    page = doc.new_page()
    page.insert_text((42, 48), title, fontsize=14)
    y = 84
    for line in lines:
        page.insert_text((42, y), line, fontsize=10.5)
        y += 18
    raw = doc.tobytes()
    doc.close()
    return raw


def _scanned_grn_pdf(lines: list[str]) -> bytes:
    img = Image.new("RGB", (1100, 1400), color=(250, 250, 246))
    draw = ImageDraw.Draw(img)
    draw.rectangle([(40, 40), (1060, 120)], fill=(20, 43, 85))
    draw.text((60, 68), "GOODS RECEIPT NOTE (SCANNED)", fill=(255, 255, 255))
    y = 170
    for line in lines:
        draw.text((60, y), line, fill=(25, 30, 40))
        y += 40
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    pdf = pymupdf.open()
    page = pdf.new_page(width=595, height=842)
    page.insert_image(page.rect, stream=buf.getvalue())
    raw = pdf.tobytes()
    pdf.close()
    return raw


def main() -> int:
    settings = get_settings()
    if not settings.has_gemini_api_key:
        print("BLOCKED: GEMINI_API_KEY is not configured in backend/.env or environment.")
        print("Set a valid GEMINI_API_KEY and re-run this script to verify live Gemini extraction & Agent Q&A.")
        return 2

    out_dir = BACKEND_DIR / "storage" / "qa_reports"
    out_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as tmpdir:
        db_path = Path(tmpdir) / "live_qa.db"
        engine = create_engine(f"sqlite:///{db_path.as_posix()}", connect_args={"check_same_thread": False})

        @event.listens_for(engine, "connect")
        def _fk_on(dbapi_conn, _record) -> None:
            c = dbapi_conn.cursor()
            c.execute("PRAGMA foreign_keys=ON")
            c.close()

        Base.metadata.create_all(bind=engine)
        SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

        def override_db():
            db = SessionLocal()
            try:
                yield db
            finally:
                db.close()

        app.dependency_overrides[get_db] = override_db
        orig_storage = settings.document_storage_dir
        settings.document_storage_dir = str(Path(tmpdir) / "vault")

        try:
            client = TestClient(app)
            reg = client.post(
                "/api/v1/auth/register",
                json={
                    "full_name": "Live QA Supplier",
                    "business_name": "Pramaan Precision Alloys Pvt Ltd",
                    "email": f"qa.{uuid.uuid4().hex[:6]}@example.com",
                    "password": "StrongPassword123",
                    "confirm_password": "StrongPassword123",
                    "accept_terms": True,
                },
            )
            assert reg.status_code == 201, reg.text
            csrf = reg.json()["csrf_token"]

            tx = client.post(
                "/api/v1/transactions",
                headers={"X-CSRF-Token": csrf},
                json={
                    "title": "Industrial Fasteners Live QA Batch",
                    "buyer_name": "Bharat Heavy Assemblies Ltd",
                    "buyer_gstin": "27AABCB5544K1Z8",
                    "po_number": "PO-LIVE-2026-101",
                    "po_date": "2026-10-01",
                    "invoice_number": "INV-LIVE-2026-101",
                    "invoice_date": "2026-10-15",
                    "claimed_amount": "118000.00",
                    "currency": "INR",
                    "status": "active",
                },
            )
            assert tx.status_code == 201, tx.text
            txn_id = tx.json()["id"]

            docs = [
                (
                    "purchase_order",
                    "PO-LIVE-101.pdf",
                    _pdf_doc(
                        "PURCHASE ORDER PO-LIVE-2026-101",
                        [
                            "PO Date: 2026-10-01 | Buyer: Bharat Heavy Assemblies Ltd (GSTIN 27AABCB5544K1Z8)",
                            "Supplier: Pramaan Precision Alloys Pvt Ltd",
                            "Line 1: FST-M12 High-Tensile Flange Bolts | Qty: 100 PCS | Unit Price: 1000.00 | Taxable: 100000.00 | IGST 18%: 18000.00 | Total: 118000.00",
                            "Grand Total: INR 118000.00",
                        ],
                    ),
                ),
                (
                    "tax_invoice",
                    "INV-LIVE-101.pdf",
                    _pdf_doc(
                        "TAX INVOICE INV-LIVE-2026-101",
                        [
                            "Invoice Date: 2026-10-15 | PO Reference: PO-LIVE-2026-101",
                            "Supplier: Pramaan Precision Alloys Pvt Ltd | Buyer: Bharat Heavy Assemblies Ltd (27AABCB5544K1Z8)",
                            "Line 1: FST-M12 High-Tensile Flange Bolts | Qty: 100 PCS | Unit Price: 1100.00 | Taxable: 110000.00 | IGST 18%: 19800.00 | Total: 129800.00",
                            "Grand Total: INR 129800.00",
                        ],
                    ),
                ),
                (
                    "delivery_challan",
                    "DC-LIVE-101.pdf",
                    _pdf_doc(
                        "DELIVERY CHALLAN DC-LIVE-101",
                        [
                            "Challan Date: 2026-10-10 | PO Reference: PO-LIVE-2026-101",
                            "Line 1: FST-M12 High-Tensile Flange Bolts | Delivered Quantity: 90 PCS",
                            "Total Delivered Quantity: 90",
                        ],
                    ),
                ),
                (
                    "goods_receipt_note",
                    "GRN-LIVE-SCAN-101.pdf",
                    _scanned_grn_pdf(
                        [
                            "GRN Number: GRN-LIVE-2026-101",
                            "Receipt Date: 2026-10-16",
                            "PO Reference: PO-LIVE-2026-101",
                            "Line 1: FST-M12 High-Tensile Flange Bolts",
                            "Total Received Quantity: 90 PCS",
                        ]
                    ),
                ),
            ]

            ext_runs: list[dict] = []
            for cat, fname, raw in docs:
                up = client.post(
                    f"/api/v1/transactions/{txn_id}/documents",
                    headers={"X-CSRF-Token": csrf},
                    files={"file": (fname, raw, "application/pdf")},
                    data={"category": cat},
                )
                assert up.status_code == 201, up.text
                doc_id = up.json()["id"]
                ext = client.post(f"/api/v1/documents/{doc_id}/extract", headers={"X-CSRF-Token": csrf})
                assert ext.status_code == 200, ext.text
                ext_runs.append(ext.json())
                print(
                    f"[LIVE GEMINI EXTRACT] {fname}: method={ext.json()['extraction_method']}, "
                    f"status={ext.json()['processing_status']}, confidence={ext.json()['overall_confidence']}, "
                    f"fields={len(ext.json()['fields'])}, line_items={len(ext.json()['line_items'])}"
                )

            # Initial Verification & Readiness BEFORE human correction
            verify1 = client.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf})
            assert verify1.status_code == 200, verify1.text
            print(f"[VERIFICATION #1] status={verify1.json()['overall_status']} failed={verify1.json()['failed_count']} warn={verify1.json()['warning_count']}")

            rd1 = client.post(f"/api/v1/transactions/{txn_id}/readiness/assess", headers={"X-CSRF-Token": csrf})
            assert rd1.status_code == 200, rd1.text
            print(f"[READINESS #1] status={rd1.json()['readiness_status']} qty_recon={rd1.json()['quantity_reconciliation']}")

            # Human-correct invoice grand_total & po_reference (Acceptance #2), then verify stale -> re-verify -> Readiness recalculated (Acceptance #5)
            inv_run = ext_runs[1]
            po_ref_field = next(f for f in inv_run["fields"] if f["field_key"] == "po_reference")
            corr = client.patch(
                f"/api/v1/extractions/{inv_run['id']}/fields/{po_ref_field['id']}",
                headers={"X-CSRF-Token": csrf},
                json={"review_status": "corrected", "corrected_value": "PO-LIVE-2026-101"},
            )
            assert corr.status_code == 200, corr.text
            print(f"[HUMAN CORRECTION] field={po_ref_field['field_key']} saved successfully")

            rd_stale = client.get(f"/api/v1/transactions/{txn_id}/readiness").json()
            print(f"[READINESS STALE CHECK] stale={rd_stale['verification_freshness']['is_stale']} status={rd_stale['readiness_status']}")

            verify2 = client.post(f"/api/v1/transactions/{txn_id}/verify", headers={"X-CSRF-Token": csrf})
            assert verify2.status_code == 200, verify2.text
            print(f"[VERIFICATION #2] status={verify2.json()['overall_status']} failed={verify2.json()['failed_count']} warn={verify2.json()['warning_count']}")

            agent = client.post(
                f"/api/v1/transactions/{txn_id}/agent/chat",
                headers={"X-CSRF-Token": csrf},
                json={"question": "Why is this transaction flagged and what are the exact PO vs Invoice vs Delivery vs GRN quantities?"},
            )
            assert agent.status_code == 200, agent.text
            msg = agent.json()["assistant_message"]
            print(f"[LIVE GEMINI AGENT] model={msg['ai_model']} status={msg['evidence_status']} citations={len(msg['citations'])}")
            print("Answer:", msg["content"])

            rd2 = client.post(f"/api/v1/transactions/{txn_id}/readiness/assess", headers={"X-CSRF-Token": csrf})
            assert rd2.status_code == 200, rd2.text
            print(f"[READINESS #2 RECALCULATED] status={rd2.json()['readiness_status']} checkpoints={len(rd2.json()['assessment_history'])}")

            pdf = client.get(f"/api/v1/transactions/{txn_id}/report/export?format=pdf")
            assert pdf.status_code == 200
            report_file = out_dir / "PRAMAAN-Live-QA-Dossier.pdf"
            report_file.write_bytes(pdf.content)
            print(f"[PDF REPORT] Saved {len(pdf.content)} bytes to {report_file}")
            return 0
        finally:
            settings.document_storage_dir = orig_storage
            app.dependency_overrides.clear()
            engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
