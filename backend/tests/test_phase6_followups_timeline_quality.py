from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import io
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

from alembic import command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, inspect
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_db
from app.core.config import BACKEND_ROOT, Settings, get_settings
from app.core.rate_limit import login_rate_limiter
from app.core.security import hash_password
from app.main import app
from app.models import (
    Base,
    BusinessMembership,
    DocumentExtractionRun,
    ExtractedField,
    User,
    VerificationFinding,
    VerificationRun,
)


def _minimal_pdf_bytes(text: str = "PO-101 Supplier Invoice Evidence") -> bytes:
    body = (
        f"%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
        f"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"
        f"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R >> endobj\n"
        f"4 0 obj << /Length {len(text) + 33} >> stream\nBT /F1 12 Tf 20 100 Td ({text}) Tj ET\nendstream\nendobj\n"
        f"xref\n0 5\n0000000000 65535 f \ntrailer << /Size 5 /Root 1 0 R >>\nstartxref\n220\n%%EOF\n"
    )
    return body.encode("latin-1")


class Phase6FollowUpsTimelineQualityTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        db_path = Path(self._tmpdir.name) / "test_phase6.db"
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

    def _register_and_login(
        self,
        email: str,
        business_name: str = "Apex Fasteners Pvt Ltd",
        full_name: str = "Rohan Kulkarni",
    ) -> tuple[dict, str]:
        resp = self.client.post(
            "/api/v1/auth/register",
            json={
                "full_name": full_name,
                "business_name": business_name,
                "email": email,
                "password": "StrongPassword123",
                "confirm_password": "StrongPassword123",
                "accept_terms": True,
            },
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        data = resp.json()
        return data, data["csrf_token"]

    def _create_transaction(
        self,
        csrf_token: str,
        *,
        title: str = "Industrial Bolt Supply",
        po_number: str = "PO-2026-01",
        invoice_number: str = "INV-2026-01",
        claimed_amount: str = "50000.00",
        currency: str = "INR",
        payment_due_date: str | None = None,
        status: str = "active",
    ) -> dict:
        resp = self.client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf_token},
            json={
                "title": title,
                "po_number": po_number,
                "po_date": "2026-10-01",
                "invoice_number": invoice_number,
                "invoice_date": "2026-10-05",
                "buyer_name": "Kaveri Motors Ltd",
                "claimed_amount": claimed_amount,
                "currency": currency,
                "payment_due_date": payment_due_date,
                "status": status,
            },
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        return resp.json()

    def _upload_doc(
        self,
        csrf_token: str,
        transaction_id: str,
        *,
        category: str,
        title: str,
        filename: str,
        content: bytes,
    ) -> dict:
        resp = self.client.post(
            f"/api/v1/transactions/{transaction_id}/documents",
            headers={"X-CSRF-Token": csrf_token},
            data={"category": category, "title": title},
            files={"file": (filename, io.BytesIO(content), "application/pdf")},
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        return resp.json()

    def test_alembic_upgrade_head_creates_payment_followups_and_roundtrips(self) -> None:
        with tempfile.TemporaryDirectory() as mig_dir:
            mig_db = Path(mig_dir) / "mig_phase6.db"
            cfg = AlembicConfig(str(BACKEND_ROOT / "alembic.ini"))
            cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
            db_url = f"sqlite:///{mig_db.as_posix()}"

            with patch("app.core.config.get_settings", return_value=Settings(database_url=db_url)):
                command.upgrade(cfg, "head")
                mig_engine = create_engine(db_url)
                try:
                    inspector = inspect(mig_engine)
                    tables = set(inspector.get_table_names())
                    self.assertIn("payment_followups", tables)
                    cols = {c["name"] for c in inspector.get_columns("payment_followups")}
                    self.assertTrue(
                        {"id", "business_id", "transaction_id", "subject", "channel", "status", "next_reminder_date"}.issubset(cols)
                    )
                finally:
                    mig_engine.dispose()

                command.downgrade(cfg, "c89e4b12a901")
                mig_engine_down = create_engine(db_url)
                try:
                    tables_down = set(inspect(mig_engine_down).get_table_names())
                    self.assertNotIn("payment_followups", tables_down)
                finally:
                    mig_engine_down.dispose()

                command.upgrade(cfg, "head")

    def test_followup_crud_overdue_rbac_csrf_and_business_isolation(self) -> None:
        session_a, csrf_a = self._register_and_login("owner-a@alpha.in", "Alpha Components")
        txn_a = self._create_transaction(csrf_a)
        txn_a_id = txn_a["id"]
        today = datetime.now(timezone.utc).date()
        yesterday = (today - timedelta(days=2)).isoformat()

        # CSRF check on create
        csrf_fail = self.client.post(
            f"/api/v1/transactions/{txn_a_id}/followups",
            json={
                "subject": "Follow up without CSRF",
                "channel": "email",
                "followup_date": today.isoformat(),
                "status": "pending",
            },
        )
        self.assertEqual(csrf_fail.status_code, 403)

        # Create overdue follow-up
        create_resp = self.client.post(
            f"/api/v1/transactions/{txn_a_id}/followups",
            headers={"X-CSRF-Token": csrf_a},
            json={
                "subject": "Sent signed GRN & Tax Invoice copy to AP",
                "channel": "email",
                "contact_person": "Priya AP",
                "notes": "Requested settlement batch update",
                "followup_date": (today - timedelta(days=5)).isoformat(),
                "next_reminder_date": yesterday,
                "status": "pending",
            },
        )
        self.assertEqual(create_resp.status_code, 201, create_resp.text)
        fu = create_resp.json()
        self.assertTrue(fu["is_overdue"])
        self.assertEqual(fu["days_overdue"], 2)
        self.assertEqual(fu["status"], "pending")

        # Business list summary
        biz_list = self.client.get("/api/v1/followups")
        self.assertEqual(biz_list.status_code, 200)
        biz_data = biz_list.json()
        self.assertEqual(biz_data["total"], 1)
        self.assertEqual(biz_data["pending_count"], 1)
        self.assertEqual(biz_data["overdue_count"], 1)
        self.assertEqual(biz_data["completed_count"], 0)

        # Mark completed -> no longer overdue
        patch_resp = self.client.patch(
            f"/api/v1/transactions/{txn_a_id}/followups/{fu['id']}",
            headers={"X-CSRF-Token": csrf_a},
            json={"status": "completed"},
        )
        self.assertEqual(patch_resp.status_code, 200, patch_resp.text)
        fu_done = patch_resp.json()
        self.assertEqual(fu_done["status"], "completed")
        self.assertFalse(fu_done["is_overdue"])
        self.assertIsNotNone(fu_done["completed_at"])

        # Add member user to Business A and verify member cannot mutate follow-ups
        with self.TestSessionLocal() as db:
            member_user = User(
                full_name="Member Viewer",
                email="member-a@alpha.in",
                password_hash=hash_password("MemberPass123!"),
                status="active",
                platform_role="user",
            )
            db.add(member_user)
            db.flush()
            db.add(
                BusinessMembership(
                    user_id=member_user.id,
                    business_id=session_a["business"]["id"],
                    role="member",
                )
            )
            db.commit()

        # Cross-business isolation: Register Business B (new client cookies)
        client_b = TestClient(app)
        _, csrf_b = (
            client_b.post(
                "/api/v1/auth/register",
                json={
                    "full_name": "Meera Beta",
                    "business_name": "Beta Supplies",
                    "email": "owner-b@beta.in",
                    "password": "StrongPassword123",
                    "confirm_password": "StrongPassword123",
                    "accept_terms": True,
                },
            ).json(),
            "",
        )
        self.assertEqual(client_b.get(f"/api/v1/transactions/{txn_a_id}/followups").status_code, 404)
        self.assertEqual(client_b.get(f"/api/v1/transactions/{txn_a_id}/timeline").status_code, 404)
        self.assertEqual(client_b.get("/api/v1/followups").json()["total"], 0)
        _ = csrf_b

        # Member role read allowed, write forbidden (403)
        client_member = TestClient(app)
        login_member = client_member.post(
            "/api/v1/auth/login",
            json={"email": "member-a@alpha.in", "password": "MemberPass123!", "remember_me": False},
        )
        self.assertEqual(login_member.status_code, 200, login_member.text)
        member_csrf = login_member.json()["csrf_token"]
        self.assertEqual(
            client_member.get(f"/api/v1/transactions/{txn_a_id}/followups").status_code,
            200,
        )
        self.assertEqual(
            client_member.post(
                f"/api/v1/transactions/{txn_a_id}/followups",
                headers={"X-CSRF-Token": member_csrf},
                json={
                    "subject": "Member attempt",
                    "channel": "phone",
                    "followup_date": today.isoformat(),
                    "status": "pending",
                },
            ).status_code,
            403,
        )

        # Owner deletes follow-up
        del_resp = self.client.delete(
            f"/api/v1/transactions/{txn_a_id}/followups/{fu['id']}",
            headers={"X-CSRF-Token": csrf_a},
        )
        self.assertEqual(del_resp.status_code, 200)
        self.assertEqual(self.client.get(f"/api/v1/transactions/{txn_a_id}/followups").json()["total"], 0)

    def test_unified_timeline_and_dashboard_financial_and_quality_signals(self) -> None:
        session_a, csrf_a = self._register_and_login("fin@delta.in", "Delta Precision")
        biz_id = session_a["business"]["id"]
        user_id = session_a["user"]["id"]
        utc_today = datetime.now(timezone.utc).date()
        past_due = (utc_today - timedelta(days=7)).isoformat()
        future_due = (utc_today + timedelta(days=14)).isoformat()

        txn1 = self._create_transaction(
            csrf_a,
            title="Overdue CNC Batch",
            po_number="PO-901",
            invoice_number="INV-901",
            claimed_amount="75000.00",
            currency="INR",
            payment_due_date=past_due,
        )
        txn2 = self._create_transaction(
            csrf_a,
            title="Upcoming Valve Order",
            po_number="PO-902",
            invoice_number="INV-902",
            claimed_amount="25000.00",
            currency="INR",
            payment_due_date=future_due,
        )

        shared_pdf = _minimal_pdf_bytes("Shared Duplicate PO Content")
        doc_po = self._upload_doc(
            csrf_a,
            txn1["id"],
            category="purchase_order",
            title="PO 901",
            filename="po901.pdf",
            content=shared_pdf,
        )
        doc_inv = self._upload_doc(
            csrf_a,
            txn1["id"],
            category="tax_invoice",
            title="Invoice 901",
            filename="inv901.pdf",
            content=_minimal_pdf_bytes("Tax Invoice 901 Unique"),
        )
        # Attach identical file to txn2 to trigger cross-transaction duplicate signal
        doc_dup = self._upload_doc(
            csrf_a,
            txn2["id"],
            category="purchase_order",
            title="Duplicate PO on Txn2",
            filename="po_dup.pdf",
            content=shared_pdf,
        )

        # Attach extraction runs & verification run directly in DB
        with self.TestSessionLocal() as db:
            run_good = DocumentExtractionRun(
                document_id=doc_po["id"],
                transaction_id=txn1["id"],
                business_id=biz_id,
                version_number=1,
                sha256_hash=doc_po["sha256_hash"],
                document_category="purchase_order",
                extraction_method="pdf_text",
                ai_provider="gemini",
                ai_model="gemini-2.5-flash",
                processing_status="completed",
                review_status="accepted",
                overall_confidence=0.94,
                missing_fields_json=[],
                page_count=1,
                completed_at=datetime.now(timezone.utc),
            )
            run_low = DocumentExtractionRun(
                document_id=doc_inv["id"],
                transaction_id=txn1["id"],
                business_id=biz_id,
                version_number=1,
                sha256_hash=doc_inv["sha256_hash"],
                document_category="tax_invoice",
                extraction_method="ocr",
                ai_provider="gemini",
                ai_model="gemini-2.5-flash",
                processing_status="completed",
                review_status="needs_review",
                overall_confidence=0.52,
                missing_fields_json=["buyer_gstin", "grand_total", "invoice_date"],
                page_count=1,
                completed_at=datetime.now(timezone.utc),
            )
            db.add_all([run_good, run_low])
            db.flush()

            db.add(
                ExtractedField(
                    extraction_run_id=run_low.id,
                    business_id=biz_id,
                    document_id=doc_inv["id"],
                    field_group="header",
                    field_key="invoice_number",
                    field_label="Invoice Number",
                    extracted_value="INV-901",
                    corrected_value="INV-901-A",
                    confidence=0.45,
                    review_status="corrected",
                    reviewed_by_user_id=user_id,
                    reviewed_at=datetime.now(timezone.utc),
                )
            )
            db.add(
                ExtractedField(
                    extraction_run_id=run_low.id,
                    business_id=biz_id,
                    document_id=doc_inv["id"],
                    field_group="financials",
                    field_key="taxable_amount",
                    field_label="Taxable Amount",
                    extracted_value="63559.32",
                    confidence=0.48,
                    review_status="pending",
                )
            )

            vrun = VerificationRun(
                transaction_id=txn1["id"],
                business_id=biz_id,
                overall_status="mismatch_detected",
                total_rules_checked=4,
                passed_count=3,
                warning_count=0,
                failed_count=1,
                missing_count=2,
                uncertain_count=1,
                triggered_by_user_id=user_id,
                completed_at=datetime.now(timezone.utc),
            )
            db.add(vrun)
            db.flush()
            db.add(
                VerificationFinding(
                    verification_run_id=vrun.id,
                    business_id=biz_id,
                    transaction_id=txn1["id"],
                    rule_code="AMOUNT_MISMATCH",
                    finding_type="financial",
                    severity="error",
                    status="failed",
                    title="Grand total mismatch",
                    explanation="Invoice grand total differs from claimed amount.",
                    recommended_action="Verify invoice total and issue credit/debit note if needed.",
                )
            )
            db.commit()

        # Log an overdue follow-up on txn1
        fu_resp = self.client.post(
            f"/api/v1/transactions/{txn1['id']}/followups",
            headers={"X-CSRF-Token": csrf_a},
            json={
                "subject": "Called buyer finance desk",
                "channel": "phone",
                "followup_date": (utc_today - timedelta(days=4)).isoformat(),
                "next_reminder_date": (utc_today - timedelta(days=1)).isoformat(),
                "status": "pending",
            },
        )
        self.assertEqual(fu_resp.status_code, 201, fu_resp.text)

        # 1. Unified Timeline check
        tl_resp = self.client.get(f"/api/v1/transactions/{txn1['id']}/timeline")
        self.assertEqual(tl_resp.status_code, 200, tl_resp.text)
        tl = tl_resp.json()
        categories = {ev["category"] for ev in tl["events"]}
        self.assertTrue({"transaction", "document", "verification", "followup"}.issubset(categories))

        # 2. Dashboard Analytics Financial + Completeness + Followups check
        dash_resp = self.client.get("/api/v1/transactions/analytics?range=30d")
        self.assertEqual(dash_resp.status_code, 200, dash_resp.text)
        dash = dash_resp.json()
        self.assertEqual(
            dash["claimed_value_by_currency"],
            [{"currency": "INR", "total_amount": "100000.00", "transaction_count": 2}],
        )
        self.assertEqual(
            dash["overdue_claimed_amount_by_currency"],
            [{"currency": "INR", "total_amount": "75000.00", "transaction_count": 1}],
        )
        # txn1 has 2/4 core docs (PO + Invoice), txn2 has 1/4 core docs (PO) => round(3/8 * 100) = 38
        self.assertEqual(dash["evidence_completeness_pct"], 38)
        self.assertEqual(dash["pending_followups_count"], 1)
        self.assertEqual(dash["overdue_followups_count"], 1)

        # 3. Document Quality Assessments check
        docs_txn1 = self.client.get(f"/api/v1/transactions/{txn1['id']}/documents").json()["items"]
        by_id = {d["id"]: d for d in docs_txn1}
        # doc_po has good extraction (0.94) + duplicate hash on txn2 -> needs_review with duplicate flag
        self.assertEqual(by_id[doc_po["id"]]["quality_assessment"]["grade"], "needs_review")
        self.assertTrue(by_id[doc_po["id"]]["quality_assessment"]["duplicate_in_other_transaction"])
        self.assertEqual(
            by_id[doc_po["id"]]["quality_assessment"]["duplicate_transaction_code"],
            txn2["transaction_code"],
        )
        # doc_inv has overall_confidence 0.52 -> low_quality + reupload_recommended
        self.assertEqual(by_id[doc_inv["id"]]["quality_assessment"]["grade"], "low_quality")
        self.assertTrue(by_id[doc_inv["id"]]["quality_assessment"]["reupload_recommended"])
        # doc_dup has no extraction run yet -> pending + duplicate warning
        doc_dup_detail = self.client.get(f"/api/v1/documents/{doc_dup['id']}").json()
        self.assertEqual(doc_dup_detail["quality_assessment"]["grade"], "pending")
        self.assertTrue(doc_dup_detail["quality_assessment"]["duplicate_in_other_transaction"])


if __name__ == "__main__":
    unittest.main()
