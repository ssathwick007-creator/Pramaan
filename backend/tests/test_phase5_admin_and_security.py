import json
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

from alembic import command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, inspect, select
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_db
from app.core.config import BACKEND_ROOT, Settings
from app.core.rate_limit import login_rate_limiter
from app.main import app
from app.models import AdminAuditLog, Base, User, UserSession
from app.services.auth_service import bootstrap_admin_account


class Phase5AdminAndSecurityTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        db_path = Path(self._tmpdir.name) / "test_phase5.db"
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
        login_rate_limiter._attempts.clear()
        self.client = TestClient(app)

    def tearDown(self) -> None:
        app.dependency_overrides.clear()
        login_rate_limiter._attempts.clear()
        self.engine.dispose()
        self._tmpdir.cleanup()

    def _register_business_user(self, email: str, business_name: str = "Apex Fasteners") -> dict:
        resp = self.client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Rohan Kulkarni",
                "business_name": business_name,
                "email": email,
                "password": "StrongPassword123",
                "confirm_password": "StrongPassword123",
                "accept_terms": True,
            },
        )
        self.assertEqual(resp.status_code, 201, resp.text)
        return resp.json()

    def _bootstrap_admin(
        self,
        email: str = "secadmin@pramaan.example",
        password: str = "TempAdminPass1!",
        require_reset: bool = True,
    ) -> None:
        with self.TestSessionLocal() as db:
            user, created = bootstrap_admin_account(
                db=db,
                email=email,
                password=password,
                full_name="Security Admin",
                require_reset=require_reset,
            )
            self.assertTrue(created)
            self.assertEqual(user.platform_role, "super_admin")

    def test_alembic_upgrade_head_creates_phase5_schema(self) -> None:
        with tempfile.TemporaryDirectory() as mig_dir:
            mig_db = Path(mig_dir) / "mig_phase5.db"
            cfg = AlembicConfig(str(BACKEND_ROOT / "alembic.ini"))
            cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
            db_url = f"sqlite:///{mig_db.as_posix()}"

            with patch("app.core.config.get_settings", return_value=Settings(database_url=db_url)):
                command.upgrade(cfg, "head")
                mig_engine = create_engine(db_url)
                try:
                    inspector = inspect(mig_engine)
                    tables = set(inspector.get_table_names())
                    self.assertIn("admin_audit_logs", tables)
                    user_cols = {col["name"] for col in inspector.get_columns("users")}
                    self.assertIn("platform_role", user_cols)
                    self.assertIn("must_change_password", user_cols)
                    biz_cols = {col["name"] for col in inspector.get_columns("businesses")}
                    self.assertIn("status", biz_cols)
                    sess_cols = {col["name"]: col for col in inspector.get_columns("user_sessions")}
                    self.assertIn("session_scope", sess_cols)
                    self.assertTrue(sess_cols["business_id"]["nullable"])
                finally:
                    mig_engine.dispose()

                command.downgrade(cfg, "db51da09cad1")
                command.upgrade(cfg, "head")

    def test_bootstrap_idempotent_and_blocks_existing_business_user_escalation(self) -> None:
        self._register_business_user("owner@msme.example")
        with self.TestSessionLocal() as db:
            with self.assertRaises(ValueError):
                bootstrap_admin_account(
                    db=db,
                    email="owner@msme.example",
                    password="StrongPassword123",
                )

        self._bootstrap_admin()
        with self.TestSessionLocal() as db:
            _, created_again = bootstrap_admin_account(
                db=db,
                email="secadmin@pramaan.example",
                password="AnotherPassword123",
            )
            self.assertFalse(created_again)

    def test_mandatory_password_change_gates_admin_endpoints_and_completes_cleanly(self) -> None:
        self._bootstrap_admin(require_reset=True)

        login_resp = self.client.post(
            "/api/v1/admin/auth/login",
            json={
                "email": "secadmin@pramaan.example",
                "password": "TempAdminPass1!",
                "remember_me": False,
            },
        )
        self.assertEqual(login_resp.status_code, 200, login_resp.text)
        data = login_resp.json()
        self.assertTrue(data["must_change_password"])
        self.assertEqual(data["platform_role"], "super_admin")
        csrf_token = data["csrf_token"]

        # Blocked from platform overview until temporary password is changed
        blocked_overview = self.client.get("/api/v1/admin/overview")
        self.assertEqual(blocked_overview.status_code, 403)
        self.assertIn("Password change required", blocked_overview.json()["detail"])

        # CSRF required on password change
        no_csrf = self.client.post(
            "/api/v1/admin/auth/change-password",
            json={
                "current_password": "TempAdminPass1!",
                "new_password": "NewStrongAdminPass9!",
                "confirm_password": "NewStrongAdminPass9!",
            },
        )
        self.assertEqual(no_csrf.status_code, 403)

        # Change password with CSRF succeeds
        changed = self.client.post(
            "/api/v1/admin/auth/change-password",
            headers={"X-CSRF-Token": csrf_token},
            json={
                "current_password": "TempAdminPass1!",
                "new_password": "NewStrongAdminPass9!",
                "confirm_password": "NewStrongAdminPass9!",
            },
        )
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertFalse(changed.json()["must_change_password"])

        # Overview now accessible
        overview = self.client.get("/api/v1/admin/overview")
        self.assertEqual(overview.status_code, 200, overview.text)
        self.assertGreaterEqual(overview.json()["super_admin_count"], 1)

    def test_privilege_isolation_blocks_business_users_and_cross_scope_sessions(self) -> None:
        self._bootstrap_admin(require_reset=False)
        self._register_business_user("supplier@msme.example", "Supplier Co")

        # Business user cannot sign in through admin login
        admin_login_attempt = self.client.post(
            "/api/v1/admin/auth/login",
            json={
                "email": "supplier@msme.example",
                "password": "StrongPassword123",
            },
        )
        self.assertEqual(admin_login_attempt.status_code, 403)

        # Authenticated business user receives 403 on admin endpoints
        biz_login = self.client.post(
            "/api/v1/auth/login",
            json={
                "email": "supplier@msme.example",
                "password": "StrongPassword123",
            },
        )
        self.assertEqual(biz_login.status_code, 200)
        for path in [
            "/api/v1/admin/auth/me",
            "/api/v1/admin/overview",
            "/api/v1/admin/users",
            "/api/v1/admin/businesses",
            "/api/v1/admin/audit-logs",
            "/api/v1/admin/system-health",
        ]:
            resp = self.client.get(path)
            self.assertEqual(resp.status_code, 403, f"Expected 403 for {path}, got {resp.status_code}")

        # Logout business user, then sign in as Super Admin
        biz_csrf = biz_login.json()["csrf_token"]
        self.client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": biz_csrf})

        # Super Admin cannot log in on ordinary business login
        wrong_portal = self.client.post(
            "/api/v1/auth/login",
            json={"email": "secadmin@pramaan.example", "password": "TempAdminPass1!"},
        )
        self.assertEqual(wrong_portal.status_code, 403)

        # Super Admin session cannot access business-scoped routes
        adm_login = self.client.post(
            "/api/v1/admin/auth/login",
            json={"email": "secadmin@pramaan.example", "password": "TempAdminPass1!"},
        )
        self.assertEqual(adm_login.status_code, 200)
        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 401)
        self.assertEqual(self.client.get("/api/v1/transactions").status_code, 401)

    def test_admin_metrics_account_suspension_and_audit_logs(self) -> None:
        self._bootstrap_admin(require_reset=False)
        biz_session = self._register_business_user("vendor1@msme.example", "Vendor Precision Pvt Ltd")
        user_id = biz_session["user"]["id"]
        biz_id = biz_session["business"]["id"]

        # Create a transaction under that business so overview counts real rows
        txn_resp = self.client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": biz_session["csrf_token"]},
            json={
                "title": "CNC Batch Supply",
                "buyer_name": "Bharat Heavy Equipments",
                "po_number": "PO-9901",
                "invoice_number": "INV-9901",
                "invoice_date": "2026-12-01",
                "claimed_amount": "15000.00",
                "currency": "INR",
            },
        )
        self.assertEqual(txn_resp.status_code, 201, txn_resp.text)

        # Switch to admin client (isolated cookies)
        admin_client = TestClient(app)
        adm_login = admin_client.post(
            "/api/v1/admin/auth/login",
            json={"email": "secadmin@pramaan.example", "password": "TempAdminPass1!"},
        )
        self.assertEqual(adm_login.status_code, 200)
        adm_csrf = adm_login.json()["csrf_token"]

        overview = admin_client.get("/api/v1/admin/overview").json()
        self.assertEqual(overview["total_businesses"], 1)
        self.assertEqual(overview["active_businesses"], 1)
        self.assertEqual(overview["total_transactions"], 1)
        self.assertEqual(overview["total_users"], 2)  # 1 business owner + 1 super admin

        health_text = json.dumps(admin_client.get("/api/v1/admin/system-health").json())
        self.assertNotIn("password_hash", health_text)
        self.assertNotIn("AQ.", health_text)

        # Suspend user via admin endpoint
        susp_user = admin_client.patch(
            f"/api/v1/admin/users/{user_id}/status",
            headers={"X-CSRF-Token": adm_csrf},
            json={"status": "suspended", "reason": "Policy verification hold"},
        )
        self.assertEqual(susp_user.status_code, 200)
        self.assertEqual(susp_user.json()["status"], "suspended")

        # Existing business user session is immediately invalidated
        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 401)

        # Re-activate user, then suspend business
        react_user = admin_client.patch(
            f"/api/v1/admin/users/{user_id}/status",
            headers={"X-CSRF-Token": adm_csrf},
            json={"status": "active", "reason": "Cleared"},
        )
        self.assertEqual(react_user.status_code, 200)

        susp_biz = admin_client.patch(
            f"/api/v1/admin/businesses/{biz_id}/status",
            headers={"X-CSRF-Token": adm_csrf},
            json={"status": "suspended", "reason": "Workspace audit"},
        )
        self.assertEqual(susp_biz.status_code, 200)
        self.assertEqual(susp_biz.json()["status"], "suspended")

        # Suspended business user cannot log back in
        blocked_login = self.client.post(
            "/api/v1/auth/login",
            json={"email": "vendor1@msme.example", "password": "StrongPassword123"},
        )
        self.assertEqual(blocked_login.status_code, 403)

        # Audit logs recorded every action
        audit_logs = admin_client.get("/api/v1/admin/audit-logs").json()
        actions = [entry["action"] for entry in audit_logs["items"]]
        self.assertIn("business_status_updated", actions)
        self.assertIn("user_status_updated", actions)
        self.assertIn("admin_login", actions)

    def test_admin_login_rate_limiting_and_logout(self) -> None:
        self._bootstrap_admin(require_reset=False)
        for _ in range(5):
            resp = self.client.post(
                "/api/v1/admin/auth/login",
                json={"email": "secadmin@pramaan.example", "password": "WrongPassword9!"},
            )
            self.assertEqual(resp.status_code, 401)

        locked = self.client.post(
            "/api/v1/admin/auth/login",
            json={"email": "secadmin@pramaan.example", "password": "TempAdminPass1!"},
        )
        self.assertEqual(locked.status_code, 429)

        login_rate_limiter._attempts.clear()
        ok = self.client.post(
            "/api/v1/admin/auth/login",
            json={"email": "secadmin@pramaan.example", "password": "TempAdminPass1!"},
        )
        self.assertEqual(ok.status_code, 200)
        csrf = ok.json()["csrf_token"]

        logout = self.client.post(
            "/api/v1/admin/auth/logout",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(logout.status_code, 200)
        self.assertEqual(self.client.get("/api/v1/admin/auth/me").status_code, 401)

    def test_simultaneous_admin_and_business_sessions_do_not_clobber_cookies(self) -> None:
        self._bootstrap_admin(require_reset=False)
        biz_session = self._register_business_user("copilot.biz@msme.example", "Copilot Biz Pvt Ltd")
        txn_resp = self.client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": biz_session["csrf_token"]},
            json={
                "title": "Pump Housing Batch",
                "buyer_name": "Kaveri Pumps",
                "po_number": "PO-101",
                "invoice_number": "INV-101",
                "invoice_date": "2026-12-01",
                "claimed_amount": "10000.00",
                "currency": "INR",
            },
        )
        self.assertEqual(txn_resp.status_code, 201)
        txn_id = txn_resp.json()["id"]

        # Admin login in the SAME browser/TestClient uses pramaan_admin_session & pramaan_admin_csrf
        adm_login = self.client.post(
            "/api/v1/admin/auth/login",
            json={"email": "secadmin@pramaan.example", "password": "TempAdminPass1!"},
        )
        self.assertEqual(adm_login.status_code, 200)
        self.assertIn("pramaan_admin_session", adm_login.cookies)
        self.assertIn("pramaan_admin_csrf", adm_login.cookies)

        # Business Evidence Intelligence routes MUST still stay authenticated (not 401!)
        agent_sum = self.client.get(f"/api/v1/transactions/{txn_id}/agent/summary")
        self.assertEqual(agent_sum.status_code, 200, agent_sum.text)
        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 200)
        self.assertEqual(self.client.get("/api/v1/admin/auth/me").status_code, 200)

        # Admin logout clears admin cookies without logging out business session;
        # business cookie still yields 403 on admin endpoints while business agent endpoints stay 200
        adm_logout = self.client.post(
            "/api/v1/admin/auth/logout",
            headers={"X-CSRF-Token": adm_login.json()["csrf_token"]},
        )
        self.assertEqual(adm_logout.status_code, 200)
        self.assertEqual(self.client.get("/api/v1/admin/auth/me").status_code, 403)
        self.assertEqual(self.client.get(f"/api/v1/transactions/{txn_id}/agent/summary").status_code, 200)

    def test_admin_analytics_ranges_distributions_details_and_filters(self) -> None:
        self._bootstrap_admin(require_reset=False)
        biz_session = self._register_business_user("analytics@msme.example", "Analytics Precision LLP")
        user_id = biz_session["user"]["id"]
        biz_id = biz_session["business"]["id"]

        txn_resp = self.client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": biz_session["csrf_token"]},
            json={
                "title": "Gearbox Batch Q4",
                "buyer_name": "Metro Rail Spares",
                "po_number": "PO-5501",
                "invoice_number": "INV-5501",
                "invoice_date": "2026-12-01",
                "claimed_amount": "82000.00",
                "currency": "INR",
            },
        )
        self.assertEqual(txn_resp.status_code, 201, txn_resp.text)

        # Ordinary user cannot access admin detail or analytics endpoints
        self.assertEqual(self.client.get(f"/api/v1/admin/businesses/{biz_id}").status_code, 403)
        self.assertEqual(self.client.get(f"/api/v1/admin/users/{user_id}").status_code, 403)

        admin_client = TestClient(app)
        adm_login = admin_client.post(
            "/api/v1/admin/auth/login",
            json={"email": "secadmin@pramaan.example", "password": "TempAdminPass1!"},
        )
        self.assertEqual(adm_login.status_code, 200)

        # Verify all overview time ranges and zero-fabrication deltas
        for range_key, expected_len in [("7d", 7), ("30d", 30), ("90d", 13), ("12m", 12)]:
            ov_resp = admin_client.get(f"/api/v1/admin/overview?range={range_key}")
            self.assertEqual(ov_resp.status_code, 200, ov_resp.text)
            ov = ov_resp.json()
            self.assertEqual(ov["range_key"], range_key)
            self.assertEqual(len(ov["growth_series"]), expected_len)
            # Baseline previous period has 0 records -> delta MUST be None, never fabricated
            self.assertIsNone(ov["period_deltas"]["businesses_pct"])
            self.assertIsNone(ov["period_deltas"]["transactions_pct"])
            self.assertIn("workspaces_by_status", ov["distributions"])
            self.assertIn("transactions_by_verification", ov["distributions"])
            self.assertIn("documents_by_category", ov["distributions"])
            self.assertIn("users_by_role", ov["distributions"])

        # Activity category filter
        txn_only = admin_client.get("/api/v1/admin/overview?activity_category=transaction").json()
        self.assertGreaterEqual(txn_only["recent_activity_total"], 1)
        for item in txn_only["recent_activity"]:
            self.assertEqual(item["category"], "transaction")

        # Detail endpoints
        biz_detail_resp = admin_client.get(f"/api/v1/admin/businesses/{biz_id}")
        self.assertEqual(biz_detail_resp.status_code, 200)
        biz_detail = biz_detail_resp.json()
        self.assertEqual(biz_detail["business"]["business_name"], "Analytics Precision LLP")
        self.assertEqual(len(biz_detail["members"]), 1)

        user_detail_resp = admin_client.get(f"/api/v1/admin/users/{user_id}")
        self.assertEqual(user_detail_resp.status_code, 200)
        user_detail = user_detail_resp.json()
        self.assertEqual(user_detail["user"]["email"], "analytics@msme.example")
        self.assertGreaterEqual(user_detail["active_sessions_count"], 1)

        # Filters on businesses, users, audit-logs
        owners = admin_client.get("/api/v1/admin/users?role=owner").json()
        self.assertEqual(owners["total"], 1)
        admins = admin_client.get("/api/v1/admin/users?role=super_admin").json()
        self.assertEqual(admins["total"], 1)
        pending_biz = admin_client.get("/api/v1/admin/businesses?onboarding=pending").json()
        self.assertEqual(pending_biz["total"], 1)

        logs_filtered = admin_client.get("/api/v1/admin/audit-logs?action=admin_login&search=secadmin").json()
        self.assertGreaterEqual(logs_filtered["total"], 1)
        self.assertIn("admin_login", logs_filtered["distinct_actions"])
        self.assertIn("secadmin@pramaan.example", logs_filtered["distinct_admins"])

        admin_email_filtered = admin_client.get("/api/v1/admin/audit-logs?admin_email=secadmin@pramaan.example").json()
        self.assertGreaterEqual(admin_email_filtered["total"], 1)

        # Verify completed_verifications, pending_verifications, last_login_at, and workspace_name
        ov_check = admin_client.get("/api/v1/admin/overview?range=30d").json()
        self.assertIn("completed_verifications", ov_check)
        self.assertEqual(ov_check["pending_verifications"], 1)
        ver_dist_keys = {seg["key"] for seg in ov_check["distributions"]["transactions_by_verification"]}
        self.assertIn("incomplete", ver_dist_keys)
        txn_events = [e for e in ov_check["recent_activity"] if e["category"] == "transaction"]
        self.assertGreaterEqual(len(txn_events), 1)
        self.assertEqual(txn_events[0]["workspace_name"], "Analytics Precision LLP")

        users_list = admin_client.get("/api/v1/admin/users").json()["items"]
        analytics_user = next(u for u in users_list if u["email"] == "analytics@msme.example")
        self.assertIsNotNone(analytics_user["last_login_at"])

        # System health telemetry includes database/storage status and 7-day doc series
        health = admin_client.get("/api/v1/admin/system-health").json()
        self.assertEqual(health["database_status"], "healthy")
        self.assertEqual(health["storage_status"], "healthy")
        self.assertEqual(len(health["document_processing_series"]), 7)
        self.assertIsInstance(health["performance_series"], list)


if __name__ == "__main__":
    unittest.main()
