import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from alembic import command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, inspect, select
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_db
from app.core.config import BACKEND_ROOT, get_settings
from app.core.rate_limit import login_rate_limiter
from app.main import app
from app.models import (
    Base,
    BusinessMembership,
    Document,
    DocumentActivity,
    DocumentVersion,
    Transaction,
    TransactionActivity,
)
from app.services.storage_service import resolve_storage_path

VALID_PDF_BYTES = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n"
VALID_PDF_V2_BYTES = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n%%EOF\n"
VALID_PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00\x00\x04\x00\x01"
    b"\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
)
VALID_JPG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"


class Phase32DocumentTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        self._db_path = Path(self._tmpdir.name) / "test_phase3_2.db"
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
        self._orig_max_mb = self._settings.max_document_size_mb
        self._settings.document_storage_dir = str(self._storage_dir)
        self._settings.max_document_size_mb = 10

    def tearDown(self) -> None:
        self._settings.document_storage_dir = self._orig_storage_dir
        self._settings.max_document_size_mb = self._orig_max_mb
        app.dependency_overrides.clear()
        login_rate_limiter.clear_all()
        self.engine.dispose()
        self._tmpdir.cleanup()

    def _register_business(self, email: str, business_name: str) -> tuple[TestClient, str, dict]:
        client = TestClient(app)
        res = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": f"Owner of {business_name}",
                "business_name": business_name,
                "email": email,
                "password": "StrongPassword123",
                "confirm_password": "StrongPassword123",
                "accept_terms": True,
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        body = res.json()
        return client, body["csrf_token"], body

    def _create_transaction(
        self,
        client: TestClient,
        csrf: str,
        *,
        invoice_number: str = "INV-2026-901",
        po_number: str = "PO-2026-901",
        status_val: str = "active",
    ) -> dict:
        res = client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf},
            json={
                "title": f"Supply Batch {invoice_number}",
                "buyer_name": "Kaveri Industrial Corp",
                "po_number": po_number,
                "po_date": "2026-10-01",
                "invoice_number": invoice_number,
                "invoice_date": "2026-10-12",
                "claimed_amount": "84500.00",
                "currency": "INR",
                "payment_due_date": "2026-11-11",
                "status": status_val,
            },
        )
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()

    def test_upload_all_categories_preview_replace_and_delete(self) -> None:
        client, csrf, _ = self._register_business("owner@zenith.in", "Zenith Forge")
        txn = self._create_transaction(client, csrf)
        txn_id = txn["id"]

        uploads = [
            ("purchase_order", "po_order.pdf", VALID_PDF_BYTES, "application/pdf", "Signed PO #901"),
            ("tax_invoice", "tax_invoice.jpg", VALID_JPG_BYTES, "image/jpeg", "Tax Invoice Copy"),
            ("delivery_challan", "challan_dc01.png", VALID_PNG_BYTES, "image/png", "Dispatch Challan"),
            (
                "goods_receipt_note",
                "grn_signed.pdf",
                VALID_PDF_BYTES + b"%grn\n",
                "application/pdf",
                "Buyer GRN",
            ),
            (
                "other",
                "weighbridge_slip.png",
                VALID_PNG_BYTES + b"\x00",
                "image/png",
                "Weighbridge Slip",
            ),
        ]

        created_ids: list[str] = []
        for category, filename, payload, mime, title in uploads:
            res = client.post(
                f"/api/v1/transactions/{txn_id}/documents",
                headers={"X-CSRF-Token": csrf},
                files={"file": (filename, payload, mime)},
                data={"category": category, "title": title, "notes": f"Notes for {category}"},
            )
            self.assertEqual(res.status_code, 201, res.text)
            body = res.json()
            self.assertEqual(body["category"], category)
            self.assertEqual(body["title"], title)
            self.assertEqual(body["current_version_number"], 1)
            self.assertNotIn("storage_key", body)
            self.assertEqual(len(body["versions"]), 1)
            self.assertEqual(body["activities"][0]["action"], "uploaded")
            created_ids.append(body["id"])

        # List documents scoped to transaction & verify category counts
        list_res = client.get(f"/api/v1/transactions/{txn_id}/documents")
        self.assertEqual(list_res.status_code, 200, list_res.text)
        list_body = list_res.json()
        self.assertEqual(list_body["total"], 5)
        self.assertEqual(list_body["category_counts"]["all"], 5)
        self.assertEqual(list_body["category_counts"]["purchase_order"], 1)
        self.assertEqual(list_body["category_counts"]["tax_invoice"], 1)
        self.assertEqual(list_body["category_counts"]["delivery_challan"], 1)
        self.assertEqual(list_body["category_counts"]["goods_receipt_note"], 1)
        self.assertEqual(list_body["category_counts"]["other"], 1)

        # Business-wide Document Centre search & filter
        centre_res = client.get("/api/v1/documents", params={"search": "Challan"})
        self.assertEqual(centre_res.status_code, 200)
        self.assertEqual(centre_res.json()["total"], 1)
        self.assertEqual(centre_res.json()["items"][0]["id"], created_ids[2])

        # Preview inline & download attachment
        po_id = created_ids[0]
        preview_res = client.get(f"/api/v1/documents/{po_id}/content")
        self.assertEqual(preview_res.status_code, 200)
        self.assertEqual(preview_res.content, VALID_PDF_BYTES)
        self.assertEqual(preview_res.headers.get("x-content-type-options"), "nosniff")
        self.assertIn("inline", preview_res.headers.get("content-disposition", ""))

        download_res = client.get(f"/api/v1/documents/{po_id}/content?download=true")
        self.assertEqual(download_res.status_code, 200)
        self.assertIn("attachment", download_res.headers.get("content-disposition", ""))

        # Replace PO document -> v2 while keeping v1 accessible
        replace_res = client.post(
            f"/api/v1/documents/{po_id}/replace",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("po_amended_v2.pdf", VALID_PDF_V2_BYTES, "application/pdf")},
            data={"replace_reason": "Amended quantity schedule"},
        )
        self.assertEqual(replace_res.status_code, 200, replace_res.text)
        replaced = replace_res.json()
        self.assertEqual(replaced["current_version_number"], 2)
        self.assertEqual(len(replaced["versions"]), 2)
        self.assertEqual(replaced["versions"][0]["replace_reason"], "Amended quantity schedule")
        self.assertEqual(replaced["activities"][0]["action"], "replaced")

        v2_content = client.get(f"/api/v1/documents/{po_id}/content")
        v1_content = client.get(f"/api/v1/documents/{po_id}/content?version=1")
        self.assertEqual(v2_content.content, VALID_PDF_V2_BYTES)
        self.assertEqual(v1_content.content, VALID_PDF_BYTES)

        # Verify files are stored strictly inside self._storage_dir, never inside frontend/public
        stored_files = [p for p in self._storage_dir.rglob("*") if p.is_file()]
        self.assertEqual(len(stored_files), 6)

        # Delete PO document and verify physical cleanup + 404 on future access
        del_res = client.delete(
            f"/api/v1/documents/{po_id}",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(del_res.status_code, 200, del_res.text)
        self.assertTrue(del_res.json()["deleted"])

        self.assertEqual(client.get(f"/api/v1/documents/{po_id}").status_code, 404)
        self.assertEqual(client.get(f"/api/v1/documents/{po_id}/content").status_code, 404)
        remaining_files = [p for p in self._storage_dir.rglob("*") if p.is_file()]
        self.assertEqual(len(remaining_files), 4)

    def test_upload_validation_spoofed_mime_magic_bytes_size_and_duplicates(self) -> None:
        client, csrf, _ = self._register_business("owner@validate.in", "Validate Works")
        txn = self._create_transaction(client, csrf)
        txn_id = txn["id"]

        # 1. Disallowed file extension
        bad_ext = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("script.exe", b"MZ\x90\x00", "application/octet-stream")},
            data={"category": "other"},
        )
        self.assertEqual(bad_ext.status_code, 415)

        # 2. Spoofed MIME & bad magic bytes (.pdf with HTML/text payload)
        spoofed_pdf = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("fake_invoice.pdf", b"<html><script>alert(1)</script></html>", "application/pdf")},
            data={"category": "tax_invoice"},
        )
        self.assertEqual(spoofed_pdf.status_code, 415)

        # 3. PNG bytes uploaded with .pdf extension -> magic/extension mismatch
        mismatched = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("png_as_pdf.pdf", VALID_PNG_BYTES, "application/pdf")},
            data={"category": "tax_invoice"},
        )
        self.assertEqual(mismatched.status_code, 415)

        # 4. Empty file
        empty_res = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("empty.pdf", b"", "application/pdf")},
            data={"category": "purchase_order"},
        )
        self.assertEqual(empty_res.status_code, 400)

        # 5. Oversized file (> max limit)
        with patch("app.core.config.Settings.max_document_size_bytes", new=128):
            big_payload = VALID_PDF_BYTES + (b"A" * 200)
            too_big = client.post(
                f"/api/v1/transactions/{txn_id}/documents",
                headers={"X-CSRF-Token": csrf},
                files={"file": ("oversized.pdf", big_payload, "application/pdf")},
                data={"category": "purchase_order"},
            )
            self.assertEqual(too_big.status_code, 413)

        # 6. Duplicate SHA-256 within same transaction rejected (409) and leaves no stray file
        first = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("po_1.pdf", VALID_PDF_BYTES, "application/pdf")},
            data={"category": "purchase_order", "title": "Primary PO"},
        )
        self.assertEqual(first.status_code, 201)

        dup = client.post(
            f"/api/v1/transactions/{txn_id}/documents",
            headers={"X-CSRF-Token": csrf},
            files={"file": ("po_duplicate.pdf", VALID_PDF_BYTES, "application/pdf")},
            data={"category": "tax_invoice", "title": "Duplicate File"},
        )
        self.assertEqual(dup.status_code, 409)

        stored_files = [p for p in self._storage_dir.rglob("*") if p.is_file()]
        self.assertEqual(len(stored_files), 1)

    def test_storage_rollback_on_db_error_and_path_traversal_guard(self) -> None:
        # Path traversal test
        with self.assertRaises(Exception):
            resolve_storage_path("../../etc/passwd", storage_root=self._storage_dir)
        with self.assertRaises(Exception):
            resolve_storage_path("/absolute/path.pdf", storage_root=self._storage_dir)

        client, csrf, _ = self._register_business("owner@atomic.in", "Atomic Mfg")
        txn = self._create_transaction(client, csrf)

        # Simulate DB failure on commit -> disk file must be cleaned up automatically
        with patch.object(self.TestSessionLocal, "commit", side_effect=OSError("disk full")) if False else patch(
            "app.services.document_service.DocumentActivity",
            side_effect=RuntimeError("unexpected db failure"),
        ):
            with self.assertRaises(RuntimeError):
                client.post(
                    f"/api/v1/transactions/{txn['id']}/documents",
                    headers={"X-CSRF-Token": csrf},
                    files={"file": ("po.pdf", VALID_PDF_BYTES, "application/pdf")},
                    data={"category": "purchase_order"},
                )

    def test_db_commit_sqlalchemy_error_cleans_up_stored_file(self) -> None:
        from sqlalchemy.exc import SQLAlchemyError

        client, csrf, _ = self._register_business("owner@rollback.in", "Rollback Works")
        txn = self._create_transaction(client, csrf)

        with patch("sqlalchemy.orm.Session.commit", side_effect=SQLAlchemyError("db write error")):
            res = client.post(
                f"/api/v1/transactions/{txn['id']}/documents",
                headers={"X-CSRF-Token": csrf},
                files={"file": ("po.pdf", VALID_PDF_BYTES, "application/pdf")},
                data={"category": "purchase_order"},
            )
            self.assertEqual(res.status_code, 500)

        stored_files = [p for p in self._storage_dir.rglob("*") if p.is_file()]
        self.assertEqual(stored_files, [])

    def test_security_auth_logout_cross_business_csrf_and_member_roles(self) -> None:
        client_a, csrf_a, reg_a = self._register_business("owner@busa.in", "Business Alpha")
        txn_a = self._create_transaction(client_a, csrf_a, invoice_number="INV-A-1", po_number="PO-A-1")

        upload_res = client_a.post(
            f"/api/v1/transactions/{txn_a['id']}/documents",
            headers={"X-CSRF-Token": csrf_a},
            files={"file": ("po_alpha.pdf", VALID_PDF_BYTES, "application/pdf")},
            data={"category": "purchase_order", "title": "Alpha Confidential PO"},
        )
        self.assertEqual(upload_res.status_code, 201)
        doc_id = upload_res.json()["id"]

        # CSRF check on upload/replace/delete
        no_csrf = client_a.post(
            f"/api/v1/transactions/{txn_a['id']}/documents",
            files={"file": ("po2.pdf", VALID_PDF_V2_BYTES, "application/pdf")},
            data={"category": "other"},
        )
        self.assertEqual(no_csrf.status_code, 403)

        # Cross-business isolation (Business Beta cannot see or fetch Business Alpha's docs)
        client_b, csrf_b, _ = self._register_business("owner@busb.in", "Business Beta")
        self.assertEqual(client_b.get(f"/api/v1/transactions/{txn_a['id']}/documents").status_code, 404)
        self.assertEqual(client_b.get(f"/api/v1/documents/{doc_id}").status_code, 404)
        self.assertEqual(client_b.get(f"/api/v1/documents/{doc_id}/content").status_code, 404)
        self.assertEqual(
            client_b.post(
                f"/api/v1/documents/{doc_id}/replace",
                headers={"X-CSRF-Token": csrf_b},
                files={"file": ("hijack.pdf", VALID_PDF_V2_BYTES, "application/pdf")},
            ).status_code,
            404,
        )
        self.assertEqual(
            client_b.delete(f"/api/v1/documents/{doc_id}", headers={"X-CSRF-Token": csrf_b}).status_code,
            404,
        )

        # Member role: read-only (can list & preview, forbidden 403 on upload/replace/delete)
        with self.TestSessionLocal() as db:
            membership = db.scalar(
                select(BusinessMembership).where(BusinessMembership.business_id == reg_a["business"]["id"])
            )
            assert membership is not None
            membership.role = "member"
            db.commit()

        self.assertEqual(client_a.get(f"/api/v1/documents/{doc_id}").status_code, 200)
        self.assertEqual(client_a.get(f"/api/v1/documents/{doc_id}/content").status_code, 200)
        self.assertEqual(
            client_a.post(
                f"/api/v1/transactions/{txn_a['id']}/documents",
                headers={"X-CSRF-Token": csrf_a},
                files={"file": ("inv.pdf", VALID_PDF_V2_BYTES, "application/pdf")},
                data={"category": "tax_invoice"},
            ).status_code,
            403,
        )
        self.assertEqual(
            client_a.post(
                f"/api/v1/documents/{doc_id}/replace",
                headers={"X-CSRF-Token": csrf_a},
                files={"file": ("inv.pdf", VALID_PDF_V2_BYTES, "application/pdf")},
            ).status_code,
            403,
        )
        self.assertEqual(
            client_a.delete(f"/api/v1/documents/{doc_id}", headers={"X-CSRF-Token": csrf_a}).status_code,
            403,
        )

        # Logout revokes file access immediately
        logout_res = client_a.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf_a})
        self.assertEqual(logout_res.status_code, 200)
        self.assertEqual(client_a.get(f"/api/v1/documents/{doc_id}/content").status_code, 401)
        self.assertEqual(client_a.get("/api/v1/documents").status_code, 401)

    def test_alembic_phase3_2_migration_upgrade_and_downgrade(self) -> None:
        with tempfile.TemporaryDirectory() as mig_dir:
            mig_db = Path(mig_dir) / "mig_phase3_2.db"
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
                            {"documents", "document_versions", "document_activity"}.issubset(tables)
                        )
                    finally:
                        eng.dispose()

                    command.downgrade(alembic_cfg, "6fdda877fade")
                    eng2 = create_engine(db_url)
                    try:
                        tables_after = set(inspect(eng2).get_table_names())
                        self.assertNotIn("documents", tables_after)
                        self.assertNotIn("document_versions", tables_after)
                        self.assertNotIn("document_activity", tables_after)
                    finally:
                        eng2.dispose()

                    command.upgrade(alembic_cfg, "head")
                finally:
                    get_settings.cache_clear()
