# PRAMAAN Production Deployment & Infrastructure Guide

This document describes how to transition PRAMAAN from the local single-node SQLite MVP (`http://127.0.0.1:5173` / `:8000`) to a hardened production deployment without altering core business logic.

## 1. Environment Variables (`backend/.env`)

Always set strong secrets and HTTPS defaults when `APP_ENV=production` (enforced by `Settings.validate_runtime_security()` at FastAPI startup):

```env
APP_ENV=production
JWT_SECRET_KEY=<64-char cryptographically random secret>
COOKIE_SECURE=true
CORS_ORIGINS=https://app.pramaan.example
GEMINI_API_KEY=<production-google-ai-studio-or-vertex-key>
GEMINI_MODEL=gemini-2.5-flash
DATABASE_URL=postgresql+psycopg://<user>:<password>@<db-host>:5432/pramaan
DOCUMENT_STORAGE_DIR=/var/lib/pramaan/vault/documents
MAX_DOCUMENT_SIZE_MB=10
```

## 2. Database Migration to PostgreSQL 16+

1. Install PostgreSQL driver inside `backend/.venv`:
   ```bash
   pip install "psycopg[binary]>=3.2"
   ```
2. Provision a dedicated PostgreSQL database and user with least privileges.
3. Run existing Alembic migrations against the PostgreSQL target (`db51da09cad1`):
   ```bash
   cd backend
   alembic upgrade head
   ```
   `app/db/session.py` automatically omits SQLite `check_same_thread` / `PRAGMA` hooks and enables `pool_pre_ping=True` for PostgreSQL URLs.

## 3. Private Object Storage

Uploaded trade documents (`storage_key`: `<business_id>/<transaction_id>/<uuid>.<ext>`) must remain outside public web directories:
- **Single-instance / Docker VM:** Mount an encrypted private volume at `DOCUMENT_STORAGE_DIR`.
- **Multi-replica Cloud:** Swap `save_uploaded_file`, `resolve_storage_path`, and download streaming in `app/services/storage_service.py` to an S3-compatible bucket (private ACL, SSE-KMS encryption, authenticated backend streaming proxy preserving RBAC/session cookies — never expose pre-signed public URLs directly without short TTL & auth checks).

## 4. Reverse Proxy, TLS & Logging

- Serve the Vite production bundle (`frontend/dist/`) behind Nginx / Caddy / CloudFront with SPA fallback (`try_files $uri /index.html`) and reverse-proxy `/api/*` to Gunicorn/Uvicorn (`uvicorn app.main:app --workers 2 --proxy-headers`).
- FastAPI emits `X-Request-ID` headers and logs request method, path, status, and duration without logging cookies, CSRF headers, API keys, or extracted document contents.

## 5. Pre-Flight Verification Checklist

1. `alembic current` reports `db51da09cad1 (head)`.
2. `GET /api/v1/health` returns `200 {"status": "ok", "database": {"dialect": "postgresql", "connected": true}}`.
3. `backend/scripts/live_phase4_qa.py` succeeds against the live `GEMINI_API_KEY`.
4. `unittest discover -s tests -v`, `npm test`, `npm run typecheck`, and `npm run build` all pass cleanly.
