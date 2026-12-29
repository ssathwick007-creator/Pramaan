# PRAMAAN Project Architecture and Codebase Analysis

## 1. Executive Summary

PRAMAAN is a full-stack, SQLite-backed, role-separated evidence intelligence MVP for MSME payment claims. The application combines:

- A React/TypeScript/Vite supplier workspace.
- A FastAPI/SQLAlchemy/Alembic backend.
- Server-side opaque session cookies and CSRF protection.
- Local OCR and document text extraction.
- Gemini-based structured extraction and grounded agent chat.
- Deterministic cross-document verification.
- Deterministic evidence-readiness scoring.
- PDF/JSON dossier export.
- A separate Super Admin portal.

The implementation is substantial and internally coherent. Core supplier workflows, authentication, documents, extraction, verification, readiness, reporting, and admin controls are implemented. The frontend typecheck and all 21 frontend Vitest tests pass. The backend suite ran 65 tests: 64 passed and one assertion failed because the test expected HTTP 401 where the implementation intentionally returns HTTP 403 for an authenticated business session attempting to use the admin authentication endpoint.

The project is an MVP with production-oriented controls, but it is not deployment-ready until production secret/storage/database concerns are completed and the remaining test expectation is reconciled.

## 2. Project Overview

The domain is a supplier payment claim ("transaction") backed by four principal evidence categories:

- Purchase Order
- Tax Invoice
- Delivery Challan
- Goods Receipt Note

Supporting documents are also accepted. The transaction stores buyer, invoice, PO, amount, due-date, and status information. Uploaded documents receive immutable version records, OCR/text extraction, structured fields and line items, human review, deterministic verification findings, readiness assessments, and report exports.

### Primary actors

- **Supplier owner/admin/member**: manages a business workspace, transactions, documents, reviews, verification, readiness, agent chat, and reports.
- **Super Admin**: manages platform users and business workspaces, reviews audit logs, and inspects system health.

## 3. Technology Stack

### Backend

| Technology | Implementation evidence and purpose |
|---|---|
| Python/FastAPI | `backend/app/main.py`, route modules, Pydantic schemas, lifespan hooks |
| SQLAlchemy 2 | ORM models, relationships, scoped sessions, SQLite/PostgreSQL engine setup |
| Alembic | Linear migration chain in `backend/alembic/versions/` |
| SQLite | Default database at `backend/pramaan.db` |
| Pydantic v2 | Request/response schemas and strict AI response payload validation |
| Argon2id | Password hashing in `backend/app/core/security.py` |
| httpx | Gemini REST API calls |
| PyMuPDF | PDF text extraction and page rendering |
| Pillow | Image normalization and resizing |
| RapidOCR / ONNX Runtime | OCR fallback for scanned PDFs and images |
| unittest/TestClient | 65 backend tests across phase-oriented test modules |

### Frontend

| Technology | Implementation evidence and purpose |
|---|---|
| React 19 | Root provider/routing/component architecture |
| React Router 7 | Browser routes and protected/public/admin route guards |
| TypeScript 5.7 | Typed API responses and page/component code |
| Vite 6 | Development server, proxy, production build |
| Tailwind CSS 4 | Utility styling and theme tokens in `frontend/src/index.css` |
| Lucide React | Navigation/action icons |
| Vitest, Testing Library, jsdom | Frontend unit/component tests |

### Database and external services

- SQLite is the local database.
- PostgreSQL is the documented production target.
- Google Gemini is the external extraction/agent AI provider.
- Local private disk is the document storage backend.
- PDF/JSON exports are generated locally.

## 4. Complete Folder Structure

Generated/dependency directories present but excluded from source analysis:

- `backend/.venv/` — local Python virtual environment
- `frontend/node_modules/` — npm dependencies
- `frontend/dist/` — generated Vite production bundle
- `.git/` — repository metadata

```text
/
├── README.md
├── DEPLOYMENT.md
├── PROJECT_ARCHITECTURE_AND_CODEBASE_ANALYSIS.md
├── backend/
│   ├── .env                         # Local runtime secrets/configuration; excluded from report values
│   ├── .env.example                 # Safe configuration template
│   ├── .gitignore
│   ├── .venv/                       # Generated Python environment
│   ├── alembic.ini                  # Alembic CLI configuration
│   ├── pramaan.db                   # Default live SQLite database
│   ├── requirements.txt             # Backend dependencies
│   ├── Images/                      # Source UI image assets used outside frontend
│   ├── alembic/
│   │   ├── env.py                   # Loads models/settings and creates migrations
│   │   ├── script.py.mako
│   │   └── versions/                # Ordered schema migrations
│   ├── app/
│   │   ├── __init__.py
│   │   ├── main.py                  # FastAPI app, middleware, lifespan, exception handlers
│   │   ├── api/
│   │   │   ├── deps.py              # Authentication, CSRF, and admin dependencies
│   │   │   └── v1/
│   │   │       ├── router.py        # Registers every API router
│   │   │       ├── health.py
│   │   │       ├── auth.py
│   │   │       ├── business.py
│   │   │       ├── transactions.py
│   │   │       ├── documents.py
│   │   │       ├── extractions.py
│   │   │       ├── verification.py
│   │   │       ├── agent.py
│   │   │       ├── readiness.py
│   │   │       ├── reports.py
│   │   │       └── admin.py
│   │   ├── core/
│   │   │   ├── config.py            # Environment/settings and runtime security validation
│   │   │   ├── security.py          # Argon2, session/CSRF/token helpers
│   │   │   ├── rate_limit.py        # In-memory login and agent limiters
│   │   │   └── metrics.py           # In-memory request/error counters
│   │   ├── db/
│   │   │   ├── base.py              # Declarative base and reusable mixins
│   │   │   └── session.py           # Engine, SQLite PRAGMAs, scoped DB sessions
│   │   ├── models/
│   │   │   ├── __init__.py          # Model registry
│   │   │   ├── user.py
│   │   │   ├── business.py
│   │   │   ├── membership.py
│   │   │   ├── session.py
│   │   │   ├── transaction.py
│   │   │   ├── document.py
│   │   │   ├── extraction.py
│   │   │   ├── verification.py
│   │   │   ├── agent.py
│   │   │   ├── readiness.py
│   │   │   └── admin.py
│   │   ├── schemas/
│   │   │   ├── auth.py
│   │   │   ├── business.py
│   │   │   ├── transaction.py
│   │   │   ├── document.py
│   │   │   ├── extraction.py
│   │   │   ├── verification.py
│   │   │   ├── agent.py
│   │   │   ├── readiness.py
│   │   │   ├── report.py
│   │   │   ├── admin.py
│   │   │   └── health.py
│   │   └── services/
│   │       ├── auth_service.py
│   │       ├── transaction_service.py
│   │       ├── document_service.py
│   │       ├── storage_service.py
│   │       ├── document_text_service.py
│   │       ├── ai_extraction_service.py
│   │       ├── extraction_service.py
│   │       ├── verification_rules.py
│   │       ├── verification_service.py
│   │       ├── agent_context_service.py
│   │       ├── agent_prompt_service.py
│   │       ├── agent_llm_service.py
│   │       ├── agent_service.py
│   │       ├── readiness_rules.py
│   │       ├── readiness_service.py
│   │       ├── report_service.py
│   │       └── admin_service.py
│   ├── scripts/
│   │   ├── bootstrap_admin.py       # Env-driven initial Super Admin provisioning
│   │   └── live_phase4_qa.py        # Live Gemini/document QA helper
│   ├── storage/
│   │   ├── documents/               # Private uploaded evidence files
│   │   └── qa_reports/              # Generated QA artifacts
│   └── tests/                       # Phase-oriented backend unittest suite
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── tsconfig.json
    ├── tsconfig.app.json
    ├── tsconfig.node.json
    ├── vite.config.ts
    ├── vitest.config.ts
    ├── dist/                        # Generated build output
    └── src/
        ├── main.tsx                 # ReactDOM entry point
        ├── App.tsx                  # Route configuration
        ├── index.css                # Tailwind theme and global styles
        ├── assets/                  # Logos and product icons
        ├── lib/
        │   ├── api.ts               # API request wrapper and endpoint methods
        │   └── formatters.ts
        ├── types/api.ts             # Shared frontend API models
        ├── components/
        │   ├── layout/AppShell.tsx
        │   └── ui/                  # Badge, button, card, table, chart, modal, skeleton
        ├── features/
        │   ├── auth/                # Auth provider, guards, login/register
        │   ├── onboarding/
        │   ├── admin/
        │   ├── transactions/
        │   ├── documents/
        │   ├── verification/
        │   ├── readiness/
        │   ├── agent/
        │   └── reports/             # Tests for report/settings behavior
        ├── pages/
        │   ├── DashboardPage.tsx
        │   ├── TransactionsPage.tsx
        │   ├── DocumentsPage.tsx
        │   ├── VerificationPage.tsx
        │   ├── EvidenceIntelligencePage.tsx
        │   ├── ReadinessPage.tsx
        │   ├── ReportsPage.tsx
        │   └── SettingsPage.tsx
        └── test/setup.ts
```

## 5. Architecture Overview

### Architecture diagram

```mermaid
flowchart LR
    U[Supplier or Super Admin] --> R[React 19 SPA]
    R -->|same-origin /api/v1 in production| F[FastAPI]
    R -->|Vite proxy in development| F
    F --> D[SQLAlchemy]
    D --> S[(SQLite MVP / PostgreSQL target)]
    F --> FS[(Private document storage)]
    F --> OCR[PyMuPDF + RapidOCR]
    OCR --> AI[Gemini REST API]
    F --> AI
    F --> VR[Deterministic verification rules]
    F --> RR[Deterministic readiness rules]
    F --> RP[PDF/JSON report renderer]
```

### Communication model

- The browser uses `credentials: "include"` and sends the non-HttpOnly CSRF cookie value through `X-CSRF-Token`.
- Registration/login set separate business or admin session cookies and CSRF cookies.
- FastAPI resolves the opaque session by hashing the cookie token and matching `UserSession.token_hash`.
- Mutating requests require both a valid session and matching CSRF token.
- API responses are Pydantic models.
- React stores session state only in `AuthContext`; the server remains the source of truth.
- CORS is restricted by `CORS_ORIGINS`, with same-site cookie policy and secure-cookie settings.

## 6. Backend Architecture

### Startup

`backend/app/main.py` creates the FastAPI application, calls runtime security validation during lifespan startup, optionally bootstraps a Super Admin, registers CORS and request logging middleware, adds validation/unhandled exception handlers, includes `/api/v1`, and exposes the root and health routes.

### Router registration

`api_router` in `backend/app/api/v1/router.py` registers health, auth, business, transactions, documents, extraction, verification, agent, readiness, reports, and admin routers.

### Database sessions

`app/db/session.py` selects SQLite/PostgreSQL from configuration, enables SQLite foreign keys through `PRAGMA foreign_keys=ON`, and provides a scoped SQLAlchemy `Session` for each request.

### Authentication and authorization

- Business users: `get_current_session_context`
- State-changing business requests: `require_csrf`
- Super Admin: `get_current_admin_context`
- Admin password-reset session: `get_current_admin_session_allow_reset`
- Admin mutations: `require_admin_csrf`
- Membership write operations use owner/admin checks in services.

### Error handling

- Pydantic/FastAPI validation errors return sanitized 422 payloads.
- Unhandled exceptions return generic 500 responses and are logged by exception class.
- Domain services raise HTTP 401/403/404/409/422/429/500/502/503/504 exceptions based on the operation.
- Request middleware adds `X-Request-ID`, response timing, and runtime metrics.

## 7. Frontend Architecture

`frontend/src/main.tsx` mounts `App` in React `StrictMode`. `App.tsx` wraps routes in `AuthProvider` and `BrowserRouter`, lazy-loads pages, and separates public, protected supplier, and protected admin routes.

`AppShell` provides responsive desktop/mobile navigation, health polling, route titles, logout, and the agent launcher. Major route groups are:

- `/dashboard`
- `/transactions`, `/transactions/new`, `/transactions/:id`, `/transactions/:id/edit`
- `/documents`, `/documents/:id/review`
- `/verification`
- `/evidence-intelligence`
- `/readiness`
- `/reports`
- `/settings`
- `/admin`, `/admin/login`, `/admin/change-password`

The API layer is `frontend/src/lib/api.ts`. It:

- Uses same-origin requests by default.
- Reads `VITE_API_BASE_URL` for cross-origin deployments.
- Uses `credentials: "include"`.
- Supplies CSRF headers for mutating requests.
- Normalizes backend detail responses.
- Clears auth state on business/admin 401 responses.
- Supports JSON uploads and binary report/document downloads.

## 8. Database Architecture

Default technology: SQLite. The Alembic chain starts at auth/business and ends at the admin/RBAC migration.

### ERD

```mermaid
erDiagram
    USERS ||--o{ BUSINESS_MEMBERSHIPS : has
    BUSINESSES ||--o{ BUSINESS_MEMBERSHIPS : contains
    USERS ||--o{ USER_SESSIONS : owns
    BUSINESSES o|--o{ USER_SESSIONS : scopes

    BUSINESSES ||--o{ TRANSACTIONS : owns
    USERS o|--o{ TRANSACTIONS : created_updated
    TRANSACTIONS ||--o{ TRANSACTION_ACTIVITY : has
    TRANSACTIONS ||--o{ DOCUMENTS : contains
    BUSINESSES ||--o{ DOCUMENTS : owns

    DOCUMENTS ||--o{ DOCUMENT_VERSIONS : versioned
    DOCUMENTS ||--o{ DOCUMENT_ACTIVITY : audited
    DOCUMENTS ||--o{ DOCUMENT_EXTRACTION_RUNS : extracted
    DOCUMENT_EXTRACTION_RUNS ||--o{ EXTRACTED_FIELDS : fields
    DOCUMENT_EXTRACTION_RUNS ||--o{ EXTRACTED_LINE_ITEMS : lines
    DOCUMENT_EXTRACTION_RUNS ||--o{ EXTRACTION_REVIEW_EVENTS : review_events

    TRANSACTIONS ||--o{ VERIFICATION_RUNS : verified
    VERIFICATION_RUNS ||--o{ VERIFICATION_FINDINGS : findings
    VERIFICATION_RUNS ||--o{ VERIFICATION_LINE_COMPARISONS : compares

    TRANSACTIONS ||--o{ AGENT_CONVERSATIONS : has
    AGENT_CONVERSATIONS ||--o{ AGENT_MESSAGES : messages

    TRANSACTIONS ||--o{ READINESS_ASSESSMENTS : assessed
    USERS o|--o{ ADMIN_AUDIT_LOGS : produces
```

### Migration and constraints

- Eight migrations form one linear chain through `2621a3760b61`.
- UUID primary keys are stored as `String(36)`.
- UTC timestamps use SQLAlchemy `DateTime(timezone=True)`.
- Unique constraints cover business+invoice, business+transaction code, membership pairs, and document version numbers.
- Foreign keys use cascade or `SET NULL` behavior as appropriate.
- Composite indexes optimize transaction status, documents, extraction, verification, readiness, and agent queries.

## 9. API Documentation

Base prefix: `/api/v1`.

| Area | Methods and endpoints | Purpose |
|---|---|---|
| Health | `GET /health` | Database and runtime health |
| Auth | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | Supplier registration and sessions |
| Business | `GET/PATCH /business/me` | Active business profile/onboarding |
| Transactions | `POST/GET /transactions`, `GET/PATCH/DELETE /transactions/{id}` | Create, list, retrieve, update, soft-archive |
| Documents | `POST /transactions/{id}/documents`, `GET /transactions/{id}/documents`, `GET /documents`, `GET /documents/{id}`, `GET /documents/{id}/content`, `POST /documents/{id}/replace`, `DELETE /documents/{id}` | Document lifecycle and secure content |
| Extractions | `POST /documents/{id}/extract`, `GET /documents/{id}/extraction`, `GET /documents/{id}/extractions`, `GET/PATCH /extractions/{run_id}...` | OCR/AI extraction and human review |
| Verification | `POST /transactions/{id}/verify`, `GET /transactions/{id}/verification`, `GET /transactions/{id}/verifications`, `GET /verification/overview` | Deterministic verification |
| Agent | `GET /transactions/{id}/agent/{summary,suggestions,conversations}`, `POST /transactions/{id}/agent/chat`, `DELETE /transactions/{id}/agent/conversations/{conversation_id}` | Evidence intelligence |
| Readiness | `GET /readiness/overview`, `GET /transactions/{id}/readiness`, `POST /transactions/{id}/readiness/assess` | Readiness assessment |
| Reports | `GET /transactions/{id}/report`, `GET /transactions/{id}/report/export` | JSON/PDF dossier |
| Admin | `POST /admin/auth/login`, `POST /admin/auth/logout`, `GET /admin/auth/me`, `POST /admin/auth/change-password`, overview/users/business/audit/system-health endpoints | Super Admin |

Authentication is cookie-based rather than bearer-token-based. All state-changing supplier/admin endpoints require CSRF.

## 10. Authentication Flow

### Supplier registration

1. `/auth/register` validates Pydantic payload and password strength.
2. The service atomically creates a user, business, owner membership, and opaque session.
3. The session token is hashed with SHA-256 before database storage.
4. Passwords are Argon2id hashes.
5. Business session and CSRF cookies are returned.

### Supplier login

1. `/auth/login` normalizes email and applies login rate limiting.
2. Unknown accounts perform a dummy Argon2 verification to reduce timing differences.
3. User and business status are checked.
4. The first membership becomes the active business.
5. A session is persisted and cookies are set.

### Admin login

Super Admin accounts use the `/admin` route and separate admin session/CSRF cookies. Initial bootstrap requires a forced password reset before admin controls are accessible.

### Logout

Logout revokes the server-side `UserSession` and expires the cookies.

## 11. End-to-End Application Workflows

### Transaction creation

`TransactionForm` → `api.createTransaction` → `POST /transactions` → `create_transaction` → transaction and activity persistence → detail response → route/UI update.

Status values and lifecycle behavior are implemented by the transaction service.

### Document upload

Upload zone → multipart `POST /transactions/{id}/documents` → MIME/magic/size validation → private storage save → document + version + activity persistence. Storage cleanup and database rollback are implemented.

### Extraction

`ExtractionReviewPage` or API call → `POST /documents/{id}/extract` → resolve current document version → extract PDF/image text or OCR → call Gemini with strict Pydantic JSON schema → create extraction run, fields, line items, and review events → frontend review UI.

Human review supports accepted/edited/rejected fields and line items plus run-level accept/reject.

### Verification

`run_transaction_verification` loads active documents and latest extraction runs, feeds PO/invoice/challan/GRN evidence into `verification_rules.py`, creates a verification run, findings, and 3-way line comparisons. Staleness is computed from the document/extraction snapshot.

### Readiness

Readiness loads required document categories, extraction status, verification freshness, discrepancies, uncertainties, and missing evidence. `readiness_rules.py` generates a deterministic status and action set; `/assess` persists a historical checkpoint.

### Agent chat

The frontend sends a transaction-scoped question → `run_agent_chat` checks rate limits and context → `build_transaction_agent_context` constructs summary/evidence citations → Gemini produces strict structured JSON → user/assistant messages and citations are persisted.

### Reporting

The report service compiles transactions, documents, extraction summaries, verification findings, readiness, and citations into a dossier. It can return structured JSON or render PDF/JSON bytes for download.

### Dashboard

The dashboard concurrently loads transactions, documents, verification overview, and readiness overview. It derives profile completeness and attention items from real API data.

## 12. External Integrations

### Google Gemini

Used for:

- Document structured extraction
- Evidence Intelligence chat

Direct REST calls use `x-goog-api-key`, configurable model name, JSON response mode, low temperature, timeout, and retry behavior.

Without an API key, extraction and agent endpoints return explicit 503-class configuration/provider errors.

### Local OCR

PyMuPDF handles digital PDF text and page rendering. RapidOCR handles OCR fallback and uploaded images. Images are capped/resized before model submission.

### Deployment integrations

No deployment automation is implemented in source. `DEPLOYMENT.md` documents PostgreSQL, private storage, reverse proxy/TLS, and process configuration.

## 13. AI/ML Implementation

The AI extraction and agent systems are implemented but grounded around local deterministic evidence.

- OCR is hybrid: digital text first, OCR for low-text pages/images.
- Gemini receives extracted text plus up to a bounded set of page images.
- Extraction output is Pydantic-validated and retry-validated.
- Missing values must be `null`; fabrication is explicitly prohibited by prompt instructions.
- Human review is persisted and effective values use corrected values.
- Verification and readiness do not rely on Gemini; they use deterministic rules.
- Agent responses use Pydantic payload validation and source citations derived from the transaction context.

Limitations: Gemini output and citations still require human review; there is no independent model evaluation framework or vector database/RAG retrieval.

## 14. Dependencies

Backend dependencies are pinned by minimum/major ranges in `backend/requirements.txt`. Frontend dependencies are npm ranges in `package.json`.

No separate monorepo package manager or Docker Compose file is present.

## 15. Feature Implementation Status

| Feature | Status | Evidence |
|---|---|---|
| Supplier registration/login/logout | COMPLETE | Auth routes, Argon2, sessions, CSRF, tests |
| Business onboarding/profile | COMPLETE | Business routes/pages and profile completeness |
| Transaction CRUD/archive | COMPLETE | Transaction routes/service and UI |
| Document upload/preview/replace/delete | COMPLETE | Storage/version/activity implementation |
| PDF/image OCR and extraction | COMPLETE | PyMuPDF/RapidOCR/Gemini implementation |
| Extraction field/line review | COMPLETE | Review endpoints, UI, audit events |
| Cross-document verification | COMPLETE | Deterministic rules and persisted findings |
| Evidence readiness | COMPLETE | Deterministic rules and persisted assessments |
| Evidence Intelligence agent | COMPLETE | Gemini grounded chat and persisted conversations |
| Reports JSON/PDF | COMPLETE | Report service/UI/export endpoints |
| Super Admin portal | COMPLETE | Separate auth, audit, user/business controls |
| PostgreSQL deployment | PARTIALLY IMPLEMENTED | Documented but not provisioned/source adapter beyond SQLAlchemy URL support |
| S3/private object storage | PARTIALLY IMPLEMENTED | Interface and local implementation exist; deployment guide describes future adapter |
| Production Docker/Kubernetes | NOT IMPLEMENTED | No Docker or IaC files found |
| External auth/SSO | NOT IMPLEMENTED | Server-side cookies only |
| Vector/RAG search | NOT IMPLEMENTED | Agent is context-building plus Gemini, not vector retrieval |
| Background extraction workers | NOT IMPLEMENTED | Extraction runs synchronously in request flow |
| Automated frontend/backend CI | NEEDS VERIFICATION | No CI workflow files found in project |

## 16. Code Quality Audit

### Confirmed findings

| Severity | Finding | Evidence |
|---|---|---|
| MEDIUM | One backend test fails by status-code expectation | 65 backend tests ran; 64 passed; `test_simultaneous_admin_and_business_sessions_do_not_clobber_cookies` expected 401 but implementation returned 403 for an authenticated business user at admin auth/me |
| MEDIUM | In-memory rate limiting and runtime metrics do not scale across multiple processes | `LoginRateLimiter`, `AgentRateLimiter`, and `RuntimeMetricsTracker` are process-local |
| MEDIUM | Production PostgreSQL migration is documented but not exercised in source tests | Deployment guide exists; default/tests are SQLite |
| MEDIUM | Synchronous AI/OCR processing can hold request workers | Extraction and agent calls execute inside HTTP request service functions |
| MEDIUM | No server-side extraction queue/job state beyond persisted run status | Large PDFs/OCR/AI work may block API workers |
| LOW | Broad exception handling in auth lifespan logs and skips bootstrap failures | This is intentional but can hide provisioning misconfiguration unless logs are monitored |
| LOW | CORS header allowlist does not include arbitrary custom headers | Custom CSRF header is included explicitly |
| LOW | README is minimal and mostly setup-focused | Main architecture details only exist across source and this report |
| INFORMATIONAL | Test suite is phase-oriented and slow | 65 backend tests took approximately 607 seconds |
| INFORMATIONAL | Unclosed SQLite ResourceWarning appeared in test output | Python test process cleanup warning; no confirmed application impact |

### Potential issues requiring verification

- Verify whether cookie `SameSite=Lax` is sufficient for any future cross-origin production frontend.
- Verify PostgreSQL behavior for timezone, JSON, Numeric, and SQLite-specific migration assumptions.
- Verify production proxy header and cookie secure configuration.
- Verify storage cleanup in concurrent replacement/delete cases.
- Verify Gemini key rotation/secret-provider integration.

## 17. Security Assessment

### Positive controls

- Argon2id password hashing
- SHA-256 session-token hashes stored in database
- HttpOnly session cookies
- Separate admin and business cookies
- CSRF double validation
- Explicit state-changing mutation dependencies
- Business-scoped service queries
- Super Admin role separation
- Server-side user/business status checks
- Password reset gate for initial admins
- Login and agent rate limiters
- Private document serving by backend
- Generic unhandled 500 response
- Sanitized Pydantic 422 output
- Production startup rejection of placeholder JWT secrets
- Secure cookie configuration in production

### Security weaknesses or gaps

| Severity | Finding | Assessment |
|---|---|---|
| HIGH | No real production secrets/Key Vault integration in source | Production deployment depends on environment variables and documented values |
| MEDIUM | Multi-instance login/agent limits are in-memory | A distributed deployment can bypass request limits |
| MEDIUM | JWT secret setting is configured but no JWT usage was found | Cookie/session architecture is internally consistent; unused `JWT_SECRET_KEY` is misleading |
| MEDIUM | Storage backend is local disk only | Private volume/S3 is not implemented despite deployment guidance |
| LOW | CSRF cookie is readable by JavaScript as designed | This is the CSRF token, while session token remains HttpOnly |
| LOW | Admin audit IP values may reflect proxy directly | Ensure trusted reverse-proxy header handling before production |
| INFORMATIONAL | Upload magic/size validation exists, but malware scanning is absent | Appropriate as a future deployment control |

No confirmed hardcoded API key or real secret was found in source review. Actual `.env` presence was identified, but values were not inspected or reported.

## 18. Performance Assessment

- Dashboard uses `Promise.all` for independent overview calls.
- Verification/readiness services include bulk-loading helpers to reduce repeated queries.
- SQLAlchemy relationships and indexes support most core paths.
- Document extraction is synchronous and CPU/IO heavy.
- PDF/OCR processing caps OCR pages and text size.
- Gemini calls have timeout/retry controls.
- SQLite is suitable for MVP but has limited concurrency for large uploads and simultaneous writes.
- PDF page rendering and OCR results may consume substantial memory.
- The frontend lazy-loads routes and UI chunks.
- Runtime metrics and rate limits are in memory and not durable.

## 19. Testing and Build Status

### Frontend

- `npm test`: 7 test files passed, 21 tests passed.
- `npm run typecheck`: passed.
- `npm run build`: passed; Vite built the production bundle.

### Backend

- `python -m unittest discover -s tests -v`: 65 tests ran in 607.091 seconds.
- 64 tests passed.
- 1 test failed:
  - It expected 401 from `GET /api/v1/admin/auth/me` after the client also held a business session.
  - The implementation returned 403 because the business session is authenticated but lacks Super Admin privileges.
- The suite also logged intentional unhandled RuntimeError cases in test paths; those tests themselves passed.

Migration tests validate upgrade and downgrade phases, including the final admin migration.

## 20. Technical Debt

- Process-local auth/rate-limit/runtime state should move to Redis or a durable shared store.
- Backend file storage should abstract object storage and support private bucket/S3 adapters.
- PostgreSQL/S3/TLS deployment should be codified and exercised.
- A durable job/queue system should be introduced for OCR/extraction.
- Alembic and test environment warnings should be addressed.
- API contract tests could assert final status-code semantics consistently.
- Deployment secrets and admin bootstrap should use a secret manager.
- README should include architecture, API, test, and deployment entry points.
- Real malware scanning and document retention policy are absent.

## 21. Known Limitations

- No Dockerfile or Compose deployment configuration.
- No CI workflow was found.
- No production database provisioning.
- No external object store implementation.
- No background task queue or worker process.
- No public evidence verification or external audit service.
- No vector database or semantic retrieval.
- No formal AI evaluation/latent hallucination benchmark.
- No user invitation/multi-user membership UI beyond registration and admin status control.
- No confirmed cross-device collaboration beyond separate sessions and workspaces.

## 22. Recommended Improvements

1. Reconcile the one admin-session test with the intended 401 vs 403 API contract.
2. Add PostgreSQL integration tests and migration upgrade/rollback tests on PostgreSQL.
3. Introduce Redis-backed login/agent limits and shared runtime metrics.
4. Move extraction and AI calls into background jobs with retry and per-job status.
5. Add object-storage abstraction and private bucket support.
6. Add Docker/Compose or Azure deployment assets.
7. Add CI for backend unittest, frontend test/typecheck/build, and migration checks.
8. Add an OpenAPI contract snapshot or API integration suite.
9. Add malware/format scanning and document retention controls.
10. Replace placeholder JWT setting if it remains unused, or implement JWT explicitly.
11. Add secret-manager guidance for Gemini and bootstrap credentials.
12. Expand RBAC tests for owner/admin/member mutation paths.

## 23. Final Architectural Assessment

PRAMAAN is a well-developed functional MVP with a clear modular backend, typed frontend, rich domain model, real document-processing pipeline, deterministic verification/readiness, and an isolated admin system. The architecture is stronger than a typical hackathon prototype because it includes migrations, session and CSRF controls, audit records, versioning, Pydantic validation, component tests, and production deployment notes.

The largest risks are operational rather than core-domain risks: SQLite/local storage, synchronous AI/OCR, process-local limits/metrics, missing production automation, and undistributed state. The single backend test mismatch is a contract expectation issue that should be resolved explicitly rather than automatically changed in source.
