from pathlib import Path
import unittest
from unittest.mock import patch

from fastapi import Response, status

from app.api.v1.health import get_health
from app.core.config import BACKEND_ROOT, Settings
from app.db.session import SessionLocal, check_db_connection
from app.main import create_app


class Phase1BackendTests(unittest.TestCase):
    def test_relative_sqlite_url_resolves_inside_backend_root(self) -> None:
        settings = Settings(database_url="sqlite:///./pramaan.db")
        expected = f"sqlite:///{(BACKEND_ROOT / 'pramaan.db').resolve().as_posix()}"
        self.assertEqual(settings.resolved_database_url, expected)

    def test_production_rejects_default_jwt_secret(self) -> None:
        prod_settings = Settings(app_env="production", jwt_secret_key="change-me-in-local-env")
        with self.assertRaises(RuntimeError):
            prod_settings.validate_runtime_security()

    def test_production_disables_openapi_docs(self) -> None:
        with patch("app.main.get_settings", return_value=Settings(app_env="production", jwt_secret_key="strong-test-secret")):
            prod_app = create_app()
            paths = {getattr(route, "path", None) for route in prod_app.routes}
            self.assertNotIn("/docs", paths)
            self.assertNotIn("/openapi.json", paths)

    def test_live_sqlite_health_endpoint_ok(self) -> None:
        db = SessionLocal()
        try:
            connected, err = check_db_connection(db)
            self.assertTrue(connected)
            self.assertIsNone(err)

            response = Response()
            payload = get_health(response=response, db=db)
            self.assertEqual(payload.status, "ok")
            self.assertEqual(payload.database.dialect, "sqlite")
            self.assertTrue(payload.database.connected)
            self.assertIsNone(payload.database.error)
        finally:
            db.close()

    def test_degraded_database_sets_503_and_does_not_fake_ok(self) -> None:
        db = SessionLocal()
        try:
            response = Response()
            with patch("app.api.v1.health.check_db_connection", return_value=(False, "OperationalError")):
                payload = get_health(response=response, db=db)
            self.assertEqual(response.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
            self.assertEqual(payload.status, "degraded")
            self.assertFalse(payload.database.connected)
            self.assertEqual(payload.database.error, "OperationalError")
        finally:
            db.close()


if __name__ == "__main__":
    unittest.main()
