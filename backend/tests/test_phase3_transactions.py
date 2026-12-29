from datetime import date, timedelta
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch

from alembic import command
from alembic.config import Config as AlembicConfig
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, func, inspect, select
from sqlalchemy.orm import sessionmaker

from app.api.deps import get_db
from app.core.config import BACKEND_ROOT
from app.core.rate_limit import login_rate_limiter
from app.main import app
from app.models import Base, BusinessMembership, Transaction, TransactionActivity


class Phase3TransactionTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmpdir = tempfile.TemporaryDirectory()
        db_path = Path(self._tmpdir.name) / "test_phase3.db"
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

    def tearDown(self) -> None:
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

    def _txn_payload(self, **overrides: object) -> dict[str, object]:
        payload: dict[str, object] = {
            "title": "Q4 Precision Shafts Supply",
            "buyer_name": "Bharat Heavy Components Ltd",
            "buyer_gstin": "27AABCB1234F1Z5",
            "buyer_contact": "ap@bhc.in | +91-9820012345",
            "po_number": "PO-2026-884",
            "po_date": "2026-10-01",
            "invoice_number": "INV-2026-101",
            "invoice_date": "2026-10-15",
            "claimed_amount": "125430.50",
            "currency": "INR",
            "payment_due_date": "2026-11-14",
            "payment_terms": "Net 30 days",
            "notes": "Batch 1 & 2 delivered to Pune plant.",
            "status": "active",
        }
        payload.update(overrides)
        return payload

    def test_transaction_creation_and_decimal_persistence(self) -> None:
        client, csrf, reg = self._register_business("owner@alpha.in", "Alpha Precision")
        res = client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf},
            json=self._txn_payload(),
        )
        self.assertEqual(res.status_code, 201, res.text)
        body = res.json()

        self.assertRegex(body["transaction_code"], r"^TXN-\d{4}-0001$")
        self.assertEqual(body["claimed_amount"], "125430.50")
        self.assertEqual(body["currency"], "INR")
        self.assertEqual(body["status"], "active")
        self.assertEqual(body["supplier_name"], reg["business"]["business_name"])
        self.assertEqual(len(body["activities"]), 1)
        self.assertEqual(body["activities"][0]["action"], "created")

    def test_missing_required_fields_and_invalid_monetary_or_date_values(self) -> None:
        client, csrf, _ = self._register_business("owner@alpha.in", "Alpha Precision")

        # Missing required fields
        missing_res = client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf},
            json={"title": "Incomplete"},
        )
        self.assertEqual(missing_res.status_code, 422)

        # Invalid monetary values (zero, negative, non-numeric)
        for bad_amount in ["0", "-150.00", "not-a-number"]:
            r = client.post(
                "/api/v1/transactions",
                headers={"X-CSRF-Token": csrf},
                json=self._txn_payload(claimed_amount=bad_amount),
            )
            self.assertEqual(r.status_code, 422, f"Expected 422 for {bad_amount}")

        # Invalid dates (invoice before PO, due date before invoice)
        bad_inv_date = client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf},
            json=self._txn_payload(po_date="2026-10-20", invoice_date="2026-10-15"),
        )
        self.assertEqual(bad_inv_date.status_code, 422)

        bad_due_date = client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf},
            json=self._txn_payload(invoice_date="2026-10-15", payment_due_date="2026-10-10"),
        )
        self.assertEqual(bad_due_date.status_code, 422)

        # Invalid GSTIN & currency
        bad_gst = client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf},
            json=self._txn_payload(buyer_gstin="BADGSTIN"),
        )
        self.assertEqual(bad_gst.status_code, 422)

    def test_duplicate_identifiers_and_rollback_on_failure(self) -> None:
        client_a, csrf_a, _ = self._register_business("a@alpha.in", "Alpha Works")
        client_b, csrf_b, _ = self._register_business("b@beta.in", "Beta Works")

        first = client_a.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf_a},
            json=self._txn_payload(transaction_code="TXN-CUSTOM-01", invoice_number="INV-900"),
        )
        self.assertEqual(first.status_code, 201)

        # Duplicate transaction_code within same business -> 409
        dup_code = client_a.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf_a},
            json=self._txn_payload(transaction_code="txn-custom-01", invoice_number="INV-901"),
        )
        self.assertEqual(dup_code.status_code, 409)

        # Duplicate invoice_number (case-insensitive) within same business -> 409
        dup_inv = client_a.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf_a},
            json=self._txn_payload(transaction_code="TXN-CUSTOM-02", invoice_number="inv-900"),
        )
        self.assertEqual(dup_inv.status_code, 409)

        # Same code & invoice number allowed in a different business
        other_biz = client_b.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf_b},
            json=self._txn_payload(transaction_code="TXN-CUSTOM-01", invoice_number="INV-900"),
        )
        self.assertEqual(other_biz.status_code, 201)

        # Atomic rollback if activity insertion fails
        no_raise = TestClient(app, raise_server_exceptions=False)
        no_raise.cookies = client_a.cookies
        with patch("app.services.transaction_service.TransactionActivity", side_effect=RuntimeError("boom")):
            r_err = no_raise.post(
                "/api/v1/transactions",
                headers={"X-CSRF-Token": csrf_a},
                json=self._txn_payload(transaction_code="TXN-ROLLBACK-1", invoice_number="INV-ROLL-1"),
            )
        self.assertEqual(r_err.status_code, 500)

        db = self.TestSessionLocal()
        try:
            self.assertIsNone(
                db.scalar(select(Transaction).where(Transaction.transaction_code == "TXN-ROLLBACK-1"))
            )
        finally:
            db.close()

    def test_listing_search_filters_sorting_and_pagination(self) -> None:
        client, csrf, _ = self._register_business("owner@alpha.in", "Alpha Precision")
        base_date = date(2026, 9, 1)

        samples = [
            ("TXN-2026-0001", "Gearbox Housing", "Tata Motors", "PO-101", "INV-A1", base_date, "50000.00", "draft"),
            ("TXN-2026-0002", "Valve Assembly", "Mahindra Forgings", "PO-202", "INV-B2", base_date + timedelta(days=10), "180000.00", "active"),
            ("TXN-2026-0003", "CNC Bracket Lot", "Kirloskar Pumps", "PO-303", "INV-C3", base_date + timedelta(days=20), "95000.25", "active"),
        ]
        for code, title, buyer, po, inv, inv_dt, amt, st in samples:
            r = client.post(
                "/api/v1/transactions",
                headers={"X-CSRF-Token": csrf},
                json=self._txn_payload(
                    transaction_code=code,
                    title=title,
                    buyer_name=buyer,
                    po_number=po,
                    po_date=(inv_dt - timedelta(days=5)).isoformat(),
                    invoice_number=inv,
                    invoice_date=inv_dt.isoformat(),
                    payment_due_date=(inv_dt + timedelta(days=30)).isoformat(),
                    claimed_amount=amt,
                    status=st,
                ),
            )
            self.assertEqual(r.status_code, 201, r.text)

        # Pagination page_size=2
        page1 = client.get("/api/v1/transactions?page=1&page_size=2&sort_by=claimed_amount&sort_order=desc")
        self.assertEqual(page1.status_code, 200)
        p1 = page1.json()
        self.assertEqual(p1["total"], 3)
        self.assertEqual(p1["total_pages"], 2)
        self.assertEqual(len(p1["items"]), 2)
        self.assertEqual(p1["items"][0]["claimed_amount"], "180000.00")
        self.assertEqual(p1["status_counts"], {"all": 3, "draft": 1, "active": 2, "archived": 0})

        # Search by PO number and buyer
        by_po = client.get("/api/v1/transactions?search=PO-303").json()
        self.assertEqual(by_po["total"], 1)
        self.assertEqual(by_po["items"][0]["invoice_number"], "INV-C3")

        # Status + Date filter
        filtered = client.get("/api/v1/transactions?status=active&date_from=2026-09-15").json()
        self.assertEqual(filtered["total"], 1)
        self.assertEqual(filtered["items"][0]["transaction_code"], "TXN-2026-0003")

    def test_update_and_soft_archive_workflow(self) -> None:
        client, csrf, _ = self._register_business("owner@alpha.in", "Alpha Precision")
        created = client.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf},
            json=self._txn_payload(status="draft"),
        ).json()
        txn_id = created["id"]

        # Update fields and promote draft -> active
        updated = client.patch(
            f"/api/v1/transactions/{txn_id}",
            headers={"X-CSRF-Token": csrf},
            json={
                "title": "Updated Shafts Supply",
                "claimed_amount": "132000.75",
                "status": "active",
            },
        )
        self.assertEqual(updated.status_code, 200, updated.text)
        up_body = updated.json()
        self.assertEqual(up_body["title"], "Updated Shafts Supply")
        self.assertEqual(up_body["claimed_amount"], "132000.75")
        self.assertEqual(up_body["status"], "active")
        self.assertEqual(len(up_body["activities"]), 2)
        self.assertEqual(up_body["activities"][0]["action"], "updated")

        # Soft archive via DELETE
        archived = client.delete(
            f"/api/v1/transactions/{txn_id}",
            headers={"X-CSRF-Token": csrf},
        )
        self.assertEqual(archived.status_code, 200, archived.text)
        arch_body = archived.json()
        self.assertEqual(arch_body["status"], "archived")
        self.assertIsNotNone(arch_body["archived_at"])
        self.assertEqual(arch_body["activities"][0]["action"], "archived")

        # Record still exists in DB (soft archive)
        detail = client.get(f"/api/v1/transactions/{txn_id}")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["status"], "archived")

        # Editing or re-archiving an archived transaction returns 409
        self.assertEqual(
            client.patch(
                f"/api/v1/transactions/{txn_id}",
                headers={"X-CSRF-Token": csrf},
                json={"title": "Should Fail"},
            ).status_code,
            409,
        )
        self.assertEqual(
            client.delete(
                f"/api/v1/transactions/{txn_id}",
                headers={"X-CSRF-Token": csrf},
            ).status_code,
            409,
        )

    def test_security_unauthenticated_csrf_isolation_and_member_role(self) -> None:
        unauth = TestClient(app)
        self.assertEqual(unauth.get("/api/v1/transactions").status_code, 401)
        self.assertEqual(unauth.post("/api/v1/transactions", json=self._txn_payload()).status_code, 401)
        self.assertEqual(unauth.get("/api/v1/transactions/nonexistent").status_code, 401)

        client_a, csrf_a, reg_a = self._register_business("a@alpha.in", "Alpha Works")
        client_b, csrf_b, _ = self._register_business("b@beta.in", "Beta Works")

        # CSRF check on POST, PATCH, DELETE
        self.assertEqual(client_a.post("/api/v1/transactions", json=self._txn_payload()).status_code, 403)
        txn_a = client_a.post(
            "/api/v1/transactions",
            headers={"X-CSRF-Token": csrf_a},
            json=self._txn_payload(),
        ).json()
        txn_id = txn_a["id"]
        self.assertEqual(client_a.patch(f"/api/v1/transactions/{txn_id}", json={"title": "X"}).status_code, 403)
        self.assertEqual(client_a.delete(f"/api/v1/transactions/{txn_id}").status_code, 403)

        # Cross-business isolation: Business B cannot view, update, or archive Business A's transaction
        self.assertEqual(client_b.get(f"/api/v1/transactions/{txn_id}").status_code, 404)
        self.assertEqual(
            client_b.patch(
                f"/api/v1/transactions/{txn_id}",
                headers={"X-CSRF-Token": csrf_b},
                json={"title": "Hijacked"},
            ).status_code,
            404,
        )
        self.assertEqual(
            client_b.delete(
                f"/api/v1/transactions/{txn_id}",
                headers={"X-CSRF-Token": csrf_b},
            ).status_code,
            404,
        )
        self.assertEqual(client_b.get("/api/v1/transactions").json()["total"], 0)

        # Role-based authorization: downgrade owner of Alpha to 'member'
        db = self.TestSessionLocal()
        try:
            membership = db.scalar(
                select(BusinessMembership).where(BusinessMembership.business_id == reg_a["business"]["id"])
            )
            assert membership is not None
            membership.role = "member"
            db.commit()
        finally:
            db.close()

        # Member can read but cannot mutate
        self.assertEqual(client_a.get("/api/v1/transactions").status_code, 200)
        self.assertEqual(client_a.get(f"/api/v1/transactions/{txn_id}").status_code, 200)
        self.assertEqual(
            client_a.post(
                "/api/v1/transactions",
                headers={"X-CSRF-Token": csrf_a},
                json=self._txn_payload(invoice_number="INV-MEM-1"),
            ).status_code,
            403,
        )
        self.assertEqual(
            client_a.patch(
                f"/api/v1/transactions/{txn_id}",
                headers={"X-CSRF-Token": csrf_a},
                json={"title": "Member Edit"},
            ).status_code,
            403,
        )
        self.assertEqual(
            client_a.delete(
                f"/api/v1/transactions/{txn_id}",
                headers={"X-CSRF-Token": csrf_a},
            ).status_code,
            403,
        )

    def test_alembic_phase3_migration_upgrade_and_downgrade(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            db_path = Path(tmpdir) / "alembic_phase3.db"
            db_url = f"sqlite:///{db_path.as_posix()}"
            alembic_cfg = AlembicConfig(str(BACKEND_ROOT / "alembic.ini"))
            alembic_cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))

            with patch.dict("os.environ", {"DATABASE_URL": db_url}):
                from app.core.config import get_settings

                get_settings.cache_clear()
                try:
                    command.upgrade(alembic_cfg, "head")
                    eng = create_engine(db_url)
                    tables = set(inspect(eng).get_table_names())
                    self.assertIn("transactions", tables)
                    self.assertIn("transaction_activity", tables)
                    eng.dispose()

                    command.downgrade(alembic_cfg, "c0cc532a7708")
                    eng2 = create_engine(db_url)
                    tables_after_down = set(inspect(eng2).get_table_names())
                    self.assertNotIn("transactions", tables_after_down)
                    self.assertNotIn("transaction_activity", tables_after_down)
                    eng2.dispose()

                    command.upgrade(alembic_cfg, "head")
                finally:
                    get_settings.cache_clear()

    def test_transaction_dashboard_analytics_scoped_and_accurate(self) -> None:
        client_a, csrf_a, _ = self._register_business("dash.a@alpha.in", "Alpha Works")
        client_b, csrf_b, _ = self._register_business("dash.b@beta.in", "Beta Works")

        # Alpha creates 1 active and 1 draft claim
        self.assertEqual(
            client_a.post(
                "/api/v1/transactions",
                headers={"X-CSRF-Token": csrf_a},
                json=self._txn_payload(invoice_number="INV-A1", claimed_amount="40000.00", status="active"),
            ).status_code,
            201,
        )
        self.assertEqual(
            client_a.post(
                "/api/v1/transactions",
                headers={"X-CSRF-Token": csrf_a},
                json=self._txn_payload(invoice_number="INV-A2", claimed_amount="15000.00", status="draft"),
            ).status_code,
            201,
        )
        # Beta creates 1 active claim (must NOT leak into Alpha)
        self.assertEqual(
            client_b.post(
                "/api/v1/transactions",
                headers={"X-CSRF-Token": csrf_b},
                json=self._txn_payload(invoice_number="INV-B1", claimed_amount="99999.00", status="active"),
            ).status_code,
            201,
        )

        # Unauthenticated request rejected
        unauth = TestClient(app)
        self.assertEqual(unauth.get("/api/v1/transactions/analytics").status_code, 401)

        for rng, expected_buckets in [("7d", 7), ("30d", 30), ("90d", 13), ("12m", 12)]:
            resp = client_a.get(f"/api/v1/transactions/analytics?range={rng}")
            self.assertEqual(resp.status_code, 200, resp.text)
            data = resp.json()
            self.assertEqual(data["range_key"], rng)
            self.assertEqual(data["total_claims"], 2)
            self.assertEqual(data["active_claims"], 1)
            self.assertEqual(data["draft_claims"], 1)
            self.assertEqual(data["pending_claims"], 2)
            self.assertEqual(data["incomplete_claims"], 2)
            self.assertEqual(data["verified_claims"], 0)
            self.assertEqual(len(data["activity_series"]), expected_buckets)
            self.assertEqual(sum(pt["count"] for pt in data["activity_series"]), 2)

        # Listing includes evidence completeness fields without leaking cross-tenant rows
        list_res = client_a.get("/api/v1/transactions").json()
        self.assertEqual(len(list_res["items"]), 2)
        self.assertEqual(list_res["items"][0]["evidence_docs_present"], 0)
        self.assertIsNone(list_res["items"][0]["verification_status"])


if __name__ == "__main__":
    unittest.main()
