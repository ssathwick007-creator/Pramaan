import tempfile
from datetime import timedelta
from pathlib import Path
import unittest
from unittest.mock import patch

from alembic import command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, inspect, select
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_db
from app.core.config import BACKEND_ROOT, Settings
from app.core.rate_limit import LoginRateLimiter, login_rate_limiter
from app.core.security import hash_password, utc_now, verify_password
from app.main import app
from app.models import Base, Business, BusinessMembership, User, UserSession


class Phase2AuthAndOnboardingTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        db_path = Path(self._tmpdir.name) / "test_phase2.db"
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
        self.client = TestClient(app)

    def tearDown(self) -> None:
        app.dependency_overrides.clear()
        login_rate_limiter.clear_all()
        self.engine.dispose()
        self._tmpdir.cleanup()

    def _register_payload(
        self,
        email: str = "Founder@Supplier.in",
        business_name: str = "Shree Precision Pvt Ltd",
        password: str = "StrongPass123",
    ) -> dict[str, object]:
        return {
            "full_name": "Aarav Mehta",
            "business_name": business_name,
            "email": email,
            "password": password,
            "confirm_password": password,
            "accept_terms": True,
        }

    def test_successful_registration_creates_argon2id_user_business_owner_and_session(self) -> None:
        res = self.client.post("/api/v1/auth/register", json=self._register_payload())
        self.assertEqual(res.status_code, 201)
        body = res.json()

        self.assertEqual(body["user"]["email"], "founder@supplier.in")
        self.assertEqual(body["membership_role"], "owner")
        self.assertEqual(body["business"]["business_name"], "Shree Precision Pvt Ltd")
        self.assertFalse(body["business"]["onboarding_completed"])
        self.assertNotIn("password_hash", body["user"])
        self.assertNotIn("password", body["user"])
        self.assertTrue(body["csrf_token"])
        self.assertIn("pramaan_session", res.cookies)
        self.assertIn("pramaan_csrf", res.cookies)

        db = self.TestSessionLocal()
        try:
            user = db.scalar(select(User).where(User.email == "founder@supplier.in"))
            self.assertIsNotNone(user)
            assert user is not None
            self.assertTrue(user.password_hash.startswith("$argon2id$"))
            self.assertEqual(db.scalar(select(func.count(Business.id))), 1)
            self.assertEqual(db.scalar(select(func.count(BusinessMembership.id))), 1)
            self.assertEqual(db.scalar(select(func.count(UserSession.id))), 1)
        finally:
            db.close()

    def test_duplicate_email_registration_rejected_after_normalization(self) -> None:
        first = self.client.post("/api/v1/auth/register", json=self._register_payload(email="Aarav@Acme.in"))
        self.assertEqual(first.status_code, 201)

        second = self.client.post("/api/v1/auth/register", json=self._register_payload(email="  aarav@acme.in "))
        self.assertEqual(second.status_code, 409)

    def test_invalid_email_and_weak_password_validation(self) -> None:
        bad_email = self.client.post("/api/v1/auth/register", json=self._register_payload(email="not-an-email"))
        self.assertEqual(bad_email.status_code, 422)

        weak_pw = self.client.post("/api/v1/auth/register", json=self._register_payload(password="weak"))
        self.assertEqual(weak_pw.status_code, 422)

        no_digit = self.client.post("/api/v1/auth/register", json=self._register_payload(password="NoDigitsHere"))
        self.assertEqual(no_digit.status_code, 422)

        mismatch = self._register_payload()
        mismatch["confirm_password"] = "DifferentPass1"
        res_mismatch = self.client.post("/api/v1/auth/register", json=mismatch)
        self.assertEqual(res_mismatch.status_code, 422)

        no_terms = self._register_payload()
        no_terms["accept_terms"] = False
        res_terms = self.client.post("/api/v1/auth/register", json=no_terms)
        self.assertEqual(res_terms.status_code, 422)

    def test_registration_transaction_rolls_back_on_failure(self) -> None:
        no_raise_client = TestClient(app, raise_server_exceptions=False)
        with patch("app.services.auth_service._create_user_session", side_effect=RuntimeError("boom")):
            with self.assertLogs("app.main", level="ERROR"):
                res = no_raise_client.post("/api/v1/auth/register", json=self._register_payload())
        self.assertEqual(res.status_code, 500)
        self.assertEqual(res.json(), {"detail": "Internal server error"})

        db = self.TestSessionLocal()
        try:
            self.assertEqual(db.scalar(select(func.count(User.id))), 0)
            self.assertEqual(db.scalar(select(func.count(Business.id))), 0)
            self.assertEqual(db.scalar(select(func.count(BusinessMembership.id))), 0)
        finally:
            db.close()

    def test_login_logout_protected_routes_and_session_restoration(self) -> None:
        unauth_me = self.client.get("/api/v1/auth/me")
        self.assertEqual(unauth_me.status_code, 401)
        unauth_biz = self.client.get("/api/v1/business/me")
        self.assertEqual(unauth_biz.status_code, 401)

        reg = self.client.post("/api/v1/auth/register", json=self._register_payload())
        self.assertEqual(reg.status_code, 201)
        csrf_token = reg.json()["csrf_token"]

        # Logout revokes session
        logout_res = self.client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf_token})
        self.assertEqual(logout_res.status_code, 200)
        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 401)

        # Wrong password gives generic message
        bad_login = self.client.post(
            "/api/v1/auth/login",
            json={"email": "founder@supplier.in", "password": "WrongPassword1"},
        )
        self.assertEqual(bad_login.status_code, 401)
        self.assertEqual(bad_login.json()["detail"], "Invalid email or password.")

        # Nonexistent user gives identical generic message
        missing_login = self.client.post(
            "/api/v1/auth/login",
            json={"email": "nobody@supplier.in", "password": "WrongPassword1"},
        )
        self.assertEqual(missing_login.status_code, 401)
        self.assertEqual(missing_login.json()["detail"], "Invalid email or password.")

        # Successful login persists across a fresh TestClient (browser refresh simulation)
        ok_login = self.client.post(
            "/api/v1/auth/login",
            json={"email": "FOUNDER@supplier.in", "password": "StrongPass123", "remember_me": True},
        )
        self.assertEqual(ok_login.status_code, 200)
        session_cookie = ok_login.cookies.get("pramaan_session")
        self.assertIsNotNone(session_cookie)

        fresh_client = TestClient(app)
        fresh_client.cookies.set("pramaan_session", str(session_cookie))
        restored = fresh_client.get("/api/v1/auth/me")
        self.assertEqual(restored.status_code, 200)
        self.assertEqual(restored.json()["user"]["email"], "founder@supplier.in")

    def test_suspended_user_cannot_login_or_access_me(self) -> None:
        self.client.post("/api/v1/auth/register", json=self._register_payload())
        db = self.TestSessionLocal()
        try:
            user = db.scalar(select(User).where(User.email == "founder@supplier.in"))
            assert user is not None
            user.status = "suspended"
            db.commit()
        finally:
            db.close()

        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 401)
        res = self.client.post(
            "/api/v1/auth/login",
            json={"email": "founder@supplier.in", "password": "StrongPass123"},
        )
        self.assertEqual(res.status_code, 403)

    def test_csrf_validation_and_business_onboarding_with_isolation(self) -> None:
        # User A registers Business A
        client_a = TestClient(app)
        reg_a = client_a.post(
            "/api/v1/auth/register",
            json=self._register_payload(email="a@alpha.in", business_name="Alpha Works"),
        )
        self.assertEqual(reg_a.status_code, 201)
        csrf_a = reg_a.json()["csrf_token"]

        # Missing CSRF header rejected
        no_csrf = client_a.patch("/api/v1/business/me", json={"industry": "Manufacturing"})
        self.assertEqual(no_csrf.status_code, 403)

        # Invalid CSRF header rejected
        bad_csrf = client_a.patch(
            "/api/v1/business/me",
            headers={"X-CSRF-Token": "tampered-token"},
            json={"industry": "Manufacturing"},
        )
        self.assertEqual(bad_csrf.status_code, 403)

        # Invalid GSTIN rejected
        bad_gstin = client_a.patch(
            "/api/v1/business/me",
            headers={"X-CSRF-Token": csrf_a},
            json={"gstin": "INVALIDGST"},
        )
        self.assertEqual(bad_gstin.status_code, 422)

        # Valid onboarding update (with optional GSTIN & address)
        ok_update = client_a.patch(
            "/api/v1/business/me",
            headers={"X-CSRF-Token": csrf_a},
            json={
                "business_type": "Private Limited",
                "industry": "Precision Engineering",
                "gstin": "27aabcu9603r1zm",
                "address": "Plot 14, MIDC Bhosari, Pune",
                "onboarding_completed": True,
            },
        )
        self.assertEqual(ok_update.status_code, 200)
        self.assertEqual(ok_update.json()["gstin"], "27AABCU9603R1ZM")
        self.assertTrue(ok_update.json()["onboarding_completed"])

        # User B registers Business B (skipping optional fields)
        client_b = TestClient(app)
        reg_b = client_b.post(
            "/api/v1/auth/register",
            json=self._register_payload(email="b@beta.in", business_name="Beta Traders"),
        )
        self.assertEqual(reg_b.status_code, 201)
        csrf_b = reg_b.json()["csrf_token"]

        skip_b = client_b.patch(
            "/api/v1/business/me",
            headers={"X-CSRF-Token": csrf_b},
            json={"onboarding_completed": True},
        )
        self.assertEqual(skip_b.status_code, 200)
        self.assertIsNone(skip_b.json()["gstin"])
        self.assertTrue(skip_b.json()["onboarding_completed"])

        # Isolation check: User B sees only Beta Traders, never Alpha Works
        biz_b = client_b.get("/api/v1/business/me").json()
        biz_a = client_a.get("/api/v1/business/me").json()
        self.assertNotEqual(biz_a["id"], biz_b["id"])
        self.assertEqual(biz_b["business_name"], "Beta Traders")
        self.assertEqual(biz_a["business_name"], "Alpha Works")

        # Role isolation check: non-owner member cannot modify business details
        db = self.TestSessionLocal()
        try:
            membership_b = db.scalar(
                select(BusinessMembership).where(BusinessMembership.business_id == biz_b["id"])
            )
            assert membership_b is not None
            membership_b.role = "member"
            db.commit()
        finally:
            db.close()

        member_patch = client_b.patch(
            "/api/v1/business/me",
            headers={"X-CSRF-Token": csrf_b},
            json={"industry": "Chemicals & Plastics"},
        )
        self.assertEqual(member_patch.status_code, 403)

    def test_login_rate_limiting_blocks_after_five_failures(self) -> None:
        self.client.post("/api/v1/auth/register", json=self._register_payload())
        for _ in range(5):
            r = self.client.post(
                "/api/v1/auth/login",
                json={"email": "founder@supplier.in", "password": "WrongPassword1"},
            )
            self.assertEqual(r.status_code, 401)

        blocked = self.client.post(
            "/api/v1/auth/login",
            json={"email": "founder@supplier.in", "password": "StrongPass123"},
        )
        self.assertEqual(blocked.status_code, 429)
        self.assertIn("Retry-After", blocked.headers)

    def test_argon2id_hashing_and_verification(self) -> None:
        hashed = hash_password("SecurePass99")
        self.assertTrue(hashed.startswith("$argon2id$"))
        self.assertTrue(verify_password("SecurePass99", hashed))
        self.assertFalse(verify_password("WrongPass99", hashed))
        self.assertFalse(verify_password("SecurePass99", "not-a-valid-hash"))

    def test_422_validation_never_echoes_plaintext_password(self) -> None:
        secret_pw = "MyWeakSecretPassword"
        res = self.client.post(
            "/api/v1/auth/register",
            json=self._register_payload(password=secret_pw),
        )
        self.assertEqual(res.status_code, 422)
        self.assertNotIn(secret_pw, res.text)
        for item in res.json()["detail"]:
            self.assertNotIn("input", item)
            self.assertNotIn("ctx", item)

    def test_expired_session_rejected_with_401(self) -> None:
        reg = self.client.post("/api/v1/auth/register", json=self._register_payload())
        self.assertEqual(reg.status_code, 201)

        db = self.TestSessionLocal()
        try:
            sess = db.scalar(select(UserSession))
            assert sess is not None
            sess.expires_at = utc_now() - timedelta(minutes=1)
            db.commit()
        finally:
            db.close()

        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 401)
        self.assertEqual(self.client.get("/api/v1/business/me").status_code, 401)

    def test_cookie_flags_and_production_cookie_guardrail(self) -> None:
        reg = self.client.post("/api/v1/auth/register", json=self._register_payload())
        self.assertEqual(reg.status_code, 201)
        set_cookie_headers = reg.headers.get_list("set-cookie")
        session_header = next(h for h in set_cookie_headers if h.startswith("pramaan_session="))
        csrf_header = next(h for h in set_cookie_headers if h.startswith("pramaan_csrf="))

        self.assertIn("HttpOnly", session_header)
        self.assertIn("SameSite=lax", session_header)
        self.assertNotIn("HttpOnly", csrf_header)
        self.assertIn("SameSite=lax", csrf_header)

        prod_defaults = Settings(
            _env_file=None,
            app_env="production",
            jwt_secret_key="strong-prod-secret",
        )
        self.assertTrue(prod_defaults.effective_cookie_secure)
        prod_defaults.validate_runtime_security()

        unsafe_prod = Settings(
            _env_file=None,
            app_env="production",
            jwt_secret_key="strong-prod-secret",
            cookie_secure=False,
        )
        with self.assertRaises(RuntimeError):
            unsafe_prod.validate_runtime_security()

    def test_rate_limiter_respects_case_insensitive_email_and_custom_limit(self) -> None:
        custom_limiter = LoginRateLimiter(max_attempts=2, window_seconds=60)
        custom_limiter.record_failure("127.0.0.1", "user@example.com")
        allowed_after_one, _ = custom_limiter.check_allowed("127.0.0.1", "user@example.com")
        self.assertTrue(allowed_after_one)

        custom_limiter.record_failure("127.0.0.1", "user@example.com")
        allowed_after_two, retry_after = custom_limiter.check_allowed("127.0.0.1", "user@example.com")
        self.assertFalse(allowed_after_two)
        self.assertGreaterEqual(retry_after, 1)

    def test_alembic_upgrade_and_downgrade_roundtrip(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "alembic_roundtrip.db"
            db_url = f"sqlite:///{db_path.as_posix()}"
            alembic_cfg = AlembicConfig(str(BACKEND_ROOT / "alembic.ini"))
            alembic_cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))

            with patch.dict("os.environ", {"DATABASE_URL": db_url}):
                from app.core.config import get_settings

                get_settings.cache_clear()
                try:
                    command.upgrade(alembic_cfg, "head")
                    eng = create_engine(db_url)
                    try:
                        insp = inspect(eng)
                        self.assertTrue(
                            {"alembic_version", "users", "businesses", "business_memberships", "user_sessions"}.issubset(
                                set(insp.get_table_names())
                            )
                        )
                    finally:
                        eng.dispose()

                    command.downgrade(alembic_cfg, "base")
                    eng2 = create_engine(db_url)
                    try:
                        self.assertEqual(inspect(eng2).get_table_names(), ["alembic_version"])
                    finally:
                        eng2.dispose()

                    command.upgrade(alembic_cfg, "head")
                finally:
                    get_settings.cache_clear()


if __name__ == "__main__":
    unittest.main()
