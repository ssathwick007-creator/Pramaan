r"""One-time CLI to securely provision or rotate an initial PRAMAAN Super Admin account.

Usage examples:
  .\.venv\Scripts\python.exe scripts\bootstrap_admin.py --email admin@pramaan.in --generate-password
  .\.venv\Scripts\python.exe scripts\bootstrap_admin.py --email admin@pramaan.in --reset-password --generate-password
"""

import argparse
import getpass
from pathlib import Path
import secrets
import sys

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import select

from app.core.security import hash_password
from app.db.session import SessionLocal
from app.models import AdminAuditLog, User
from app.schemas.auth import validate_password_strength
from app.services.auth_service import bootstrap_admin_account, normalize_email


def _generate_temp_password(length: int = 16) -> str:
    # Exclude visually ambiguous characters (I, l, 1, O, 0) for accurate terminal transcription
    upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    lower = "abcdefghijkmnopqrstuvwxyz"
    digits = "23456789"
    symbols = "!@#$%^&*"
    required = [
        secrets.choice(upper),
        secrets.choice(lower),
        secrets.choice(digits),
        secrets.choice(symbols),
    ]
    pool = upper + lower + digits + symbols
    rest = [secrets.choice(pool) for _ in range(max(length - len(required), 8))]
    chars = required + rest
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


def main() -> int:
    parser = argparse.ArgumentParser(description="Provision an initial PRAMAAN Super Admin account.")
    parser.add_argument("--email", required=True, help="Administrator email address.")
    parser.add_argument(
        "--name",
        default="Platform Administrator",
        help="Display name for the Super Admin user.",
    )
    parser.add_argument(
        "--generate-password",
        action="store_true",
        help="Generate a one-time cryptographically random temporary password.",
    )
    parser.add_argument(
        "--reset-password",
        action="store_true",
        help="Reset the temporary password for an existing Super Admin account.",
    )
    parser.add_argument(
        "--no-require-reset",
        action="store_true",
        help="Do not force password change on first login (not recommended for temporary passwords).",
    )
    args = parser.parse_args()

    generated = False
    if args.generate_password:
        password = _generate_temp_password()
        generated = True
    else:
        password = getpass.getpass("Enter temporary Super Admin password (min 8 chars, upper+lower+digit): ")
        confirm = getpass.getpass("Confirm temporary Super Admin password: ")
        if password != confirm:
            print("Error: Passwords do not match.", file=sys.stderr)
            return 1

    require_reset = not args.no_require_reset
    db = SessionLocal()
    try:
        normalized_email = normalize_email(args.email)
        existing = db.scalar(select(User).where(User.email == normalized_email))
        if existing is not None and args.reset_password:
            if existing.platform_role != "super_admin":
                print(
                    f"Error: Account '{normalized_email}' is not a Super Admin.",
                    file=sys.stderr,
                )
                return 1
            validate_password_strength(password)
            existing.password_hash = hash_password(password)
            existing.must_change_password = require_reset
            db.add(
                AdminAuditLog(
                    admin_user_id=existing.id,
                    admin_email_snapshot=existing.email,
                    action="admin_password_reset_cli",
                    target_type="user",
                    target_id=existing.id,
                    summary="Super Admin temporary password reset via local CLI.",
                    details_json={"require_password_change": require_reset},
                    ip_address="bootstrap-cli",
                )
            )
            db.commit()
            print(f"Super Admin password reset: email={existing.email}, id={existing.id}")
            print(f"Mandatory password change on next login: {existing.must_change_password}")
            if generated:
                print(f"One-time temporary password (save now, will not be shown again): {password}")
            return 0

        user, created = bootstrap_admin_account(
            db=db,
            email=args.email,
            password=password,
            full_name=args.name,
            require_reset=require_reset,
        )
    except Exception as exc:
        print(f"Error provisioning Super Admin: {exc}", file=sys.stderr)
        return 1
    finally:
        db.close()

    if not created:
        print(
            f"Super Admin '{user.email}' already exists (id={user.id}). "
            "Use --reset-password if you need a new temporary password."
        )
        return 0

    print(f"Super Admin provisioned successfully: email={user.email}, id={user.id}")
    print(f"Mandatory password change on first login: {user.must_change_password}")
    if generated:
        print(f"One-time temporary password (save now, will not be shown again): {password}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
