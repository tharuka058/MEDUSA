# MEDUSA — Infrastructure, Docker Compose & Deployment Plan

**Local Dev Runtime:** Docker Compose (`frontend`, `backend`, `postgres`)  
**CI/CD Platform:** GitHub Actions  
**Database Migrations:** Alembic + RLS Verification

---

## 1. Docker Compose Development Architecture

```mermaid
flowchart LR
    Dev(["Developer Browser :5173"]) --> FE["frontend container (Node 22 / Vite 8 + React 19)"]
    FE -->|"/api/v1 proxy or CORS"| BE["backend container (Python 3.12 / FastAPI + LangGraph)"]
    BE -->|"SQLAlchemy Async + RLS"| PG[("postgres container (PostgreSQL 16 Alpine + persistent volume)")]
    BE -.->|"Opt-in Consent Only"| LLM["External LLM Provider API (HTTPS TLS 1.3)"]
```

### 1.1 Planned `docker-compose.yml` Service Design

| Service | Base Image | Ports | Volumes | Health Check |
| :--- | :--- | :--- | :--- | :--- |
| `postgres` | `postgres:16-alpine` | `127.0.0.1:5432:5432` | `medusa_pg_data:/var/lib/postgresql/data` | `pg_isready -U ${POSTGRES_USER} -d ${POSTGRES_DB}` (`interval: 5s`, `retries: 10`) |
| `backend` | `python:3.12-slim` (with `libmagic`, `tesseract-ocr`, OpenCV runtime libs) | `127.0.0.1:8000:8000` | `./backend:/app/backend`, `./ai-engine:/app/ai-engine`, `./database:/app/database` | `curl -fsS http://localhost:8000/api/v1/health` (`depends_on: postgres: service_healthy`) |
| `frontend` | `node:22-alpine` | `127.0.0.1:5173:5173` | `./frontend:/app/frontend`, `/app/frontend/node_modules` | `wget -qO- http://localhost:5173/` (`depends_on: backend: service_healthy`) |

> **Security Binding Rule:** Development ports bind to `127.0.0.1` (loopback only) so PostgreSQL and dev APIs are never exposed on untrusted LAN/Wi-Fi networks.

---

## 2. Database Initialization & Alembic Migration Workflow

1. **Bootstrap Extensions:** On fresh database creation, an init script (`database/schemas/00_extensions.sql`) enables `pgcrypto` and `citext` and creates a non-superuser application role (`medusa_app`) subject to `FORCE ROW LEVEL SECURITY` (migrations run under `medusa_migrator` / owner role, runtime app connects as `medusa_app` so RLS is never bypassed!).
2. **Migration Commands (Reproducible Lifecycle):**
   - Apply migrations: `docker compose exec backend alembic -c /app/database/alembic.ini upgrade head`
   - Create new migration: `docker compose exec backend alembic -c /app/database/alembic.ini revision --autogenerate -m "<desc>"`
   - Rollback check in CI: `alembic downgrade -1 && alembic upgrade head`
3. **Seed Data:** Idempotent Python/SQL seed script loads trilingual `educational_resources` (Sri Lanka CERT `101`, Police `119` / `109`, Women Helpline `1938`, NCPA `1929`, Suwa Seriya `1990`, Women In Need) into PostgreSQL and exports a versioned JSON snapshot for the frontend offline PWA bundle.

---

## 3. Environment Configuration Strategy

When moving to implementation, `.env.example` will be updated (without real credentials) to cover:

| Group | Variables (Placeholders Only) | Notes |
| :--- | :--- | :--- |
| **PostgreSQL** | `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DATABASE_URL`, `MIGRATOR_DATABASE_URL` | Separate runtime role (`medusa_app` with RLS enforced) vs migration role |
| **Auth & Security** | `JWT_ALGORITHM=EdDSA`, `JWT_PRIVATE_KEY_PEM`, `JWT_PUBLIC_KEY_PEM`, `ACCESS_TOKEN_EXPIRE_MINUTES=15`, `REFRESH_TOKEN_EXPIRE_DAYS=7`, `CSRF_SECRET`, `CORS_ORIGINS` | Never commit keys; generate fresh dev keys per workstation |
| **AI Engine** | `AI_PROVIDER=gemini`, `AI_MODEL`, `GOOGLE_API_KEY` / `OPENAI_API_KEY`, `AI_MAX_INPUT_CHARS=4000`, `AI_TIMEOUT_SECONDS=20`, `AI_DAILY_RUN_CAP=25` | Optional in local dev; local rule-based fallback works without API key |
| **Frontend** | `VITE_API_BASE_URL=http://localhost:8000/api/v1` | Zero secret keys exposed in `VITE_*` client build variables |

---

## 4. GitHub Actions CI/CD Pipeline Strategy

```mermaid
flowchart TD
    PR["Push / Pull Request to main"] --> Lint["1. Lint & Typecheck (tsc, ruff, mypy, secret scan)"]
    Lint --> BackendTests["2. Pytest Suite + PostgreSQL 16 Service (Unit + Integration + RLS/IDOR Security)"]
    Lint --> FrontendBuild["3. Frontend Build + Playwright E2E (Offline Vault, Quick Exit, Trilingual Flows)"]
    BackendTests --> SecurityGate{"4. All Security & Eval Gates Pass?"}
    FrontendBuild --> SecurityGate
    SecurityGate -->|"Yes"| DockerBuild["5. Build & Tag Hardened Docker Images (Non-root users)"]
    SecurityGate -->|"No"| Block["Block Merge / Release"]
```

### 4.1 CI Stages
1. **Static & Secret Hygiene:**
   - Frontend: `tsc --noEmit`, `npm run build`
   - Backend / AI: `ruff check`, `mypy`, Bandit / custom check banning raw SQL concatenation and verifying log redaction
   - Secret Scan: `gitleaks` / `detect-secrets` to prevent accidental commit of `.env` or API keys
2. **Automated Testing (`tests/`):**
   - `tests/functional/` — Core incident, vault, SafeShare, report export, and trilingual UI flows via **Playwright**
   - `tests/integration/` — FastAPI + PostgreSQL 16 + Alembic migration round-trip + LangGraph mocked/recorded AI workflows via **Pytest**
   - `tests/security/` — Cross-account IDOR/RLS isolation (`medusa_app` role), Argon2id verification, refresh-token reuse revocation, CSRF origin check, prompt-injection validator rejection, and deletion cascade verification
3. **Deployment Hardening (Staging / Production):**
   - Reverse proxy (Caddy / Nginx) terminating **TLS 1.3**, enforcing HSTS, CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy` (camera/mic/geolocation denied by default).
   - FastAPI Swagger/OpenAPI docs (`/api/v1/docs`, `/openapi.json`) disabled when `APP_ENV=production`.
   - Non-root container execution (`USER appuser`), read-only root filesystem where feasible, automated encrypted PostgreSQL backups with documented retention expiry aligned with user deletion policies.
