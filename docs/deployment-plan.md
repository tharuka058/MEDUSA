# MEDUSA Infrastructure and Deployment

## Windows launcher

Start Docker Desktop in Linux-container mode, then run `.\medusa.cmd` from the repository root (or double-click it). The launcher generates a new `.env` only when none exists and no MEDUSA database volume is found, using distinct random database passwords and a random JWT secret. Existing configuration is preserved. Docker supplies Python and Node, applies migrations, builds the frontend, waits for service health and opens http://localhost:5173.

Run `.\medusa.cmd start -WithImageModel` to also download the pinned image model and verify both SHA-256 checksums before installing it. Existing valid model files are reused. Downloads go to temporary files; failed verification does not replace installed files. `.\medusa.cmd model` installs the model alone. First startup needs internet access and can take several minutes.

Run `.\medusa.cmd stop`, `.\medusa.cmd status`, or `.\medusa.cmd logs` to manage the local stack. Stopping retains the database volume. `-NoBrowser` suppresses browser opening. Keep the original `.env` with an initialized database; the launcher does not rotate database credentials. Validate the launcher without starting Docker using `python scripts/test_local_launcher.py` on Windows.

## Local Phase 0 workflow

Copy `.env.example` to `.env` if you do not already have one. Set distinct local values for `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`. Docker Compose starts PostgreSQL 16, runs Alembic in the one-shot `migrate` service, then starts FastAPI under the restricted `medusa_app` role. The backend receives only the runtime database credentials.

```powershell
docker compose up -d --build --wait backend
docker compose run --rm migrate python /app/database/seeds/seed_demo.py
docker compose ps -a
Invoke-RestMethod http://127.0.0.1:8000/api/v1/health
```

| Service | Local endpoint | Notes |
| --- | --- | --- |
| PostgreSQL | `127.0.0.1:55432` | Override with `MEDUSA_POSTGRES_PORT`. The container still listens on 5432. |
| FastAPI | `127.0.0.1:8000` | Health returns 200 when the restricted role can read the expected Alembic revision, otherwise 503. Swagger is available at `/api/v1/docs` in development. |
| Vite | `127.0.0.1:5173` | Optional. Start with `docker compose up -d frontend`. |

The existing named PostgreSQL volume persists. The bootstrap script creates `citext`, `pgcrypto`, and the fixed `medusa_app` role on initial volume creation. Changing the environment passwords later does not rotate roles in an initialized cluster. Update the existing role credentials deliberately if a rotation is needed. The seed is explicit, repeatable, and for fictional development data only.

### Migrations and tests

```powershell
docker compose run --rm migrate alembic -c /app/database/alembic.ini current
docker compose run --rm migrate alembic -c /app/database/alembic.ini check
```

From the repository root, configure `DATABASE_URL` and `MIGRATOR_DATABASE_URL` in `.env` for host-side tools. Use the Docker loopback port and credentials above. The host URLs need percent-encoded passwords if they contain URL separators.

```powershell
python -m pip install -r backend/requirements.txt
python -m alembic -c database/alembic.ini current
python -m pytest -p no:cacheprovider tests
```

Run the database suite against a migrated, fictionally seeded MEDUSA development database. Run downgrade and re-upgrade checks against a disposable development database. The ownership migration backfills case IDs on existing evidence links and stops if existing references violate the new constraints. Resolve those records deliberately before retrying.

## Account email (password reset)

Password reset emails go through a provider selected by `MAIL_PROVIDER`:

| Value | Use | Behaviour |
| --- | --- | --- |
| `console` | Development default | Prints the message, including the reset link, to the backend log. Nothing is sent. |
| `file` | Browser tests | Writes each message as JSON to `MAIL_OUTBOX_DIR`. Compose mounts the `medusa_mail_outbox` volume there. |
| `smtp` | Staging and production | Sends through `SMTP_HOST`/`SMTP_PORT` with `SMTP_SECURITY=starttls` (587) or `ssl` (465). It uses the system CA store and optional `SMTP_USERNAME`/`SMTP_PASSWORD`. `SMTP_FROM` is required. Plain unencrypted SMTP is not supported. |
| `disabled` | Any | Sends nothing and logs a warning. Users still get the generic confirmation. |

The settings refuse `console` and `file` unless `APP_ENV=development`, because they would expose reset links in logs or on disk. The default is `console`, so a non-development deployment does not start until `MAIL_PROVIDER` is set to `smtp` or `disabled`. This is deliberate. `PUBLIC_APP_URL` is the origin used in reset links and must be HTTPS outside development. It defaults to the first CORS origin. Delivery failures are logged as "Account email delivery failed", without the address, link or server reply. Messages use neutral wording because a shared inbox may be read by someone else. `PASSWORD_RESET_TTL_MINUTES` (5–60, default 30) and `PASSWORD_RESET_HOURLY_LIMIT` (1–10, default 3) tune the tokens. Keep SMTP credentials in the deployment secret store, never in Git.

Migration `0010_password_reset` adds `password_reset_tokens` under FORCE RLS. The application role can only read its own rows. Two SECURITY DEFINER functions issue and consume tokens, as the `0004` sign-in functions already do. They run as the migration role and must see every row under FORCE RLS, so production must run migrations as a role with `BYPASSRLS` (the local Compose migrator is the PostgreSQL superuser). The application role must never have that attribute.

To run the full password-reset browser test locally, start the backend with `MAIL_PROVIDER=file`. Mount the `medusa_medusa_mail_outbox` volume read-only into the Playwright container and set `MEDUSA_E2E_MAIL_DIR` to the mount point. Without it, the full-flow scenario is skipped. The outbox holds live reset links. Clear it with `docker volume rm medusa_medusa_mail_outbox` after testing.

## SafeShare OCR files

`npm run build` copies the tesseract.js worker, the three LSTM WebAssembly core builds and the English, Sinhala and Tamil `4.0.0_best_int` language data from `node_modules` into `dist/ocr/`. That is about 17 MB in total, but a browser fetches only one core and the languages it uses.
- **Not in Git or the precache.** These files are not committed and are not part of the service-worker precache.
- **Serving.** Serve them as static files from the frontend origin, with long-lived caching and `nosniff`. Keep them out of the navigation fallback.
- **CSP.** The Content Security Policy needs `script-src 'self' 'wasm-unsafe-eval'` and `worker-src 'self'` for these paths. Do not add `'unsafe-eval'` or a CDN host.
- **Updating.** Version them by upgrading the pinned npm packages.

The Apache-2.0 licences of tesseract.js and its language data ship with the packages.

## Production deployment (HTTPS)

The default Compose stack is for local development. A production host uses the same file plus the overlay `deploy/compose.production.yml`, and the `production` profile:

```bash
docker compose -f docker-compose.yml -f deploy/compose.production.yml \
  --env-file .env.production --profile production up -d --build --wait
```

The overlay runs as its own Compose project (`medusa-production`) with its own volumes, so it never shares a database with a local development stack on the same machine.

### What runs

| Service | Role | Published |
| --- | --- | --- |
| `proxy` | Caddy 2. HTTPS with automatic certificates, security headers, the built PWA, and `/api/*` proxied to the API. | 80 (redirects to HTTPS) and 443 |
| `backend` | FastAPI under uvicorn with `WEB_CONCURRENCY` workers (default 2), `APP_ENV=production`. | No |
| `redis` | Redis 7 holding only rate-limit counters. Password required, no persistence, 64 MB cap. | No |
| `postgres`, `migrate` | As in development, but on an internal network. | No |
| `frontend` | Not started. The PWA is built into the proxy image. | — |

**Networks.**
- **`data` (internal, no internet route):** PostgreSQL, Redis, the migrate job and the API.
- **`edge` (fixed subnet):** the proxy and the API only. The API reaches SMTP and the optional AI provider through this network. The proxy cannot reach the database or Redis.

**Container hardening.**
- Backend and Redis run read-only, with no Linux capabilities and `no-new-privileges`. Redis runs as a non-root user.
- The proxy keeps only the capability it needs to bind ports 80 and 443.

### Before the first start

1. Point a DNS record for the domain at the host, and open ports 80 and 443. Caddy obtains and renews the certificate itself, and port 80 must stay reachable for the ACME HTTP challenge.
2. Copy `deploy/production.env.example` to `.env.production` at the repository root. It is ignored by Git.
   - Fill in every value, using random secrets (`python -c "import secrets; print(secrets.token_urlsafe(48))"`).
   - `MEDUSA_TLS` is the ACME contact email. `internal` gives a locally signed test certificate.
   - `MAIL_PROVIDER` must be `smtp` or `disabled`.
3. Create the EdDSA signing keys. They are mounted as Docker secrets, never passed as environment values:
   ```bash
   mkdir -p deploy/secrets
   openssl genpkey -algorithm ed25519 -out deploy/secrets/jwt_private_key.pem
   openssl pkey -in deploy/secrets/jwt_private_key.pem -pubout -out deploy/secrets/jwt_public_key.pem
   ```
   `deploy/secrets/` and `*.pem` are ignored by Git. Back up the private key with the other deployment secrets. Rotating it signs every user out.
4. Run migrations as a role with `BYPASSRLS` (see Account email above). The API role must never have it, and the health check returns 503 if it does.

The settings refuse to start the API if a production rule is broken. The error names the rule, never the values:
- plain-HTTP origins
- console or file mail
- HS256 tokens
- several workers without Redis
- Redis without a password
- a missing or short `RATE_LIMIT_KEY_SECRET`

### Edge behaviour

Defined in `deploy/Caddyfile`:

- **HTTPS and redirects.** HTTPS only. HTTP redirects with 308, and HSTS is sent for one year.
- **Headers.** The Content Security Policy matches local preview but allows only same-origin API calls (`connect-src 'self'`), and keeps `'wasm-unsafe-eval'` for SafeShare OCR. Also sent: `X-Frame-Options: DENY`, `nosniff`, `no-referrer`, a restrictive `Permissions-Policy`, and same-origin opener and resource policies. The `Server` header is removed.
- **Caching.**
  - `sw.js`, `index.html`, the manifest and the offline exit page are `no-cache`, so updates reach users.
  - Hashed `/assets/*` files are immutable for one year.
  - OCR files are cached for 30 days.
  - The API's own `Cache-Control: no-store` passes through unchanged.
- **Client routes.** Extension-less paths fall back to `index.html`. Missing files with an extension, and anything under `/assets`, `/ocr`, `/icons`, `/licenses` or `/api`, return 404 instead of HTML.
- **Request size.** Bodies over 6 MB are refused at the edge. The API keeps its tighter per-route limits.
- **Logging.** There is no access log. Request lines and client addresses of a safety app are sensitive, so Caddy writes only its own operational errors.
- **Client addresses.** The proxy replaces `X-Forwarded-For` with the connecting address and drops `X-Real-IP` and `Forwarded`. Uvicorn trusts forwarding headers only from the proxy's fixed address (`MEDUSA_PROXY_IP`). A client therefore cannot choose its own address to escape per-address rate limits.

### Rate limits across workers

Every API worker shares one limiter. With `RATE_LIMIT_BACKEND=redis`:
- **Atomic window.** Requests are counted in a sliding window by an atomic Redis script that uses Redis's own clock, so workers and hosts with drifting clocks still agree.
- **No raw keys.** Keys are HMAC-SHA-256 digests of the bucket and client address (or session) under `RATE_LIMIT_KEY_SECRET`. Neither Redis nor worker memory holds a raw IP address or session id.
- **Expiry.** Counters expire with their window, and Redis is configured not to save them.

| Limit | Key | Budget |
| --- | --- | --- |
| Register, login, refresh, logout, sessions, revoke, reset request, reset confirm | Client address | 5–30 per minute each (see `backend/app/api/v1/auth.py`) |
| Platform companion | Session | 24 per minute |

These limits stay per worker or in the database by design:
- The AI-analysis and image-screening concurrency slots are per worker, so total concurrency is slots × workers.
- The daily external-analysis quota, the password-reset caps and the Trusted Circle code attempts are enforced in PostgreSQL, so they were already shared.

If Redis is unreachable, each worker falls back to its own in-memory limits:
- Limits stay on, but each worker has its own budget.
- The worker logs "Shared rate limiter unavailable; using per-worker limits" once, without any key or address, and logs again when Redis returns.
- Restarting Redis clears all counters.

`RATE_LIMIT_BACKEND=memory` remains the default for local development and is refused with `WEB_CONCURRENCY` above 1.

### Audit events and log redaction

`audit_events` rows are written in the same transaction as the action they describe, so a rolled-back action leaves no row:

| Area | Events |
| --- | --- |
| Sign-in | `auth.registered`, `auth.login`, `auth.login_failed` (outcome `denied`), `auth.logout`, `auth.session_revoked` |
| Account | `account.deleted` |
| Records | `case.deleted`, `incident.deleted`, `evidence.deleted`, `report.exported`, `report.deleted` |
| Consent | `consent.granted`, `consent.revoked` |
| Trusted Circle | `trusted_contact.added`, `trusted_contact.removed` |
| Integrations | `integration.external_ai_enabled`, `integration.external_ai_disabled`, `integration.metadata_sync_disabled` |
| AI | `ai.external_analysis_requested` |

These sit alongside the existing database-function events for token reuse, password reset and contact verification.

**What a row holds.**
- **Fields:** the actor, the event type, the resource type and id, the outcome and allowlisted metadata.
- **Allowed metadata:** consent scope, provider name, a failure reason from a fixed list, an "all cases" flag, a "current session" flag and a count.
- **Redaction:** any other field, or an allowed field with an unexpected value, is dropped and only counted as `redacted_fields`. Keys that look like credentials or personal data are refused even if allowlisted by mistake.
- **Never stored:** email addresses, passwords, tokens, IP addresses, device labels, case titles, consent purposes or any user-written text.

**Who sees what.**
- **Unknown accounts:** a failed sign-in for an address with no account is recorded without an actor.
- **Account deletion:** a deleted account's rows lose their actor through `ON DELETE SET NULL`, leaving only "an account was deleted".
- **Reading rows:** under RLS the API role can insert rows only for the signed-in account (or with no actor), and can read only that account's rows. It cannot update or delete any row.

**Logs.** A redacting filter on the API's log handlers removes these before anything is written:
- bearer tokens, JWTs and long random tokens
- `password=`, `token=` and similar values
- reset-link fragments
- email addresses
- IPv4 addresses
- credentials embedded in Redis, PostgreSQL and SMTP URLs

It also drops exception text and tracebacks, keeping only the exception type. The root log level stays at WARNING because INFO would make SQLAlchemy log statements.

### Verification on 2026-12-19

The production overlay was started on a development machine with `MEDUSA_DOMAIN=localhost`, `MEDUSA_TLS=internal`, two workers and throwaway secrets. All five services became healthy, and only the proxy published ports. Checks:

- **Headers and routing.** HTTPS responses carried HSTS and the CSP. HTTP redirected with 308. An unknown `Host` was refused. Client routes returned the app shell, and missing assets, OCR files and images returned 404.
- **Shared limits.** Twelve failed logins, each forging a different `X-Forwarded-For`, were accepted ten times and then refused with 429 and `Retry-After`. That is one budget across both workers.
- **Redis contents.** Redis held one digest key.
- **Logs.** Backend logs contained no client or test address.
- **Redis outage.** With Redis stopped, limits continued per worker, and the single log line held no key or address. After Redis restarted, the shared limiter was used again.
- **Cookies.** The refresh cookie was `__Secure-`, `Secure` and `HttpOnly`.
- **Browser.** `frontend/e2e/production.spec.ts` passed 8 of 8 runs against this stack. It checks the edge headers and 404 behaviour, and sign-in, service-worker install and offline opening under the production CSP with no CSP violations. It needs `MEDUSA_E2E_PRODUCTION_URL`, plus `MEDUSA_E2E_PRODUCTION_TEST_CERT=1` with a test certificate, and is skipped otherwise.

### Still open

- **Automation.** There is no CI pipeline, backup job or monitoring.
- **Backups.** PostgreSQL backups and restore drills must be set up on the host. Back up the `medusa-production_medusa_pg_data` volume and the JWT private key.
- **Single host.** This runs on one machine. Several hosts would need a shared Redis and PostgreSQL reachable from each, a load balancer in front of the proxies, and an equivalent `MEDUSA_PROXY_IP` trust rule.
- **Images.** Images use moving tags (`caddy:2-alpine`, `redis:7-alpine`, `postgres:16-alpine`, `node:22-alpine`, `python:3.12-slim`). Pin digests in the deployment repository and update them deliberately.
- **Real host.** The configuration has not run on a public host with a real ACME certificate.
- **HTTP/3.** It is not enabled, because it would need UDP 443.

## Phase 8 PWA deployment

Run npm ci and npm run build from frontend. Serve the contents of dist at the origin root via HTTPS. Serve sw.js, manifest.webmanifest, offline-exit.html and icon paths directly. Allow browser navigation fallback to index.html for client routes. Give hashed assets immutable caching and revalidate sw.js and index.html on requests. Exclude API routes and private files from navigation fallback and static asset caching. If API and frontend origins differ, configure the API URL at build time and allow the exact frontend origin for CORS.

For local PWA testing, serve the production build on the authorized localhost origin with Vite preview. The normal Vite development server does not register the service worker. Run the existing Playwright tests with MEDUSA_E2E_PWA=1 and an installed browser channel. Run node scripts/measure-pwa.mjs from frontend against the same preview for repeatable CPU, network and Axe measurements. Preview is a local verification server. See README for the offline capability matrix.

### Production PWA measurements

Measured locally on December 5, 2026, with Microsoft Edge 158.0.4370.61 and a 390×844 touch viewport. Browser emulation used 4× CPU throttling, 150 ms network latency and 1.6 Mbps download. One navigation per condition was measured from the load request until the Offline workspace heading was visible.

| Item | Observed |
| --- | ---: |
| Initial JavaScript entry | 435,241 bytes |
| Initial JavaScript entry, gzip | 131,620 bytes |
| Service worker script | 3,820 bytes |
| Cold workspace navigation | 3,856 ms |
| Warm workspace reload | 1,116 ms |
| Disconnected workspace reload | 855 ms |

The workspace returned from the precached shell when the browser context disconnected. Axe reported zero violations in the audited offline workspace in light and dark mode. This automated audit covered that workspace and state only. The browser checks include 320, 360, 390, 768 and 1440 CSS pixels, keyboard access, and two local scripts. These results come from desktop browser emulation. Physical Android testing, manual assistive-technology review and native-speaker localization review remain open. The shared catalog contains 464 distinct English lookup keys with Sinhala and Tamil entries, including existing and legacy interface copy. Unmatched text still uses English.

## Phase 9 local release measurements

The Compose frontend serves the production bundle and its service worker with a same-origin API proxy. Loopback testing used Vite Preview, which supports custom preview headers and API proxy rules. [Vite Preview options](https://vite.dev/config/preview-options)

On December 5, 2026, Microsoft Edge 158.0.4370.61 emulated a 390×844 touch viewport with 4× CPU throttling, 150 ms latency, and a 1.6 Mbps download limit. The initial entry measured 420,658 bytes, or 128,156 bytes gzip in the measurement script. A single cold navigation reached the Offline workspace heading in 8,875 ms. The warm reload took 3,323 ms and the disconnected reload 2,827 ms. The smaller initial bundle reflects lazy loading of recovery, guidance, and Trusted Circle. These timings use the Compose-served build and should be read independently of the earlier host-preview sample.

The offline and sign-in screens had zero Axe violations in the audited light and dark states. Desktop browser emulation and automated checks leave manual assistive-technology assessment and physical mobile testing as follow-up work.

The local Compose build reached healthy status for PostgreSQL, the API and the production frontend. The migration service completed successfully and `alembic check` reported no new upgrade operations. The backend, database and workflow suite passed 83 tests, and TypeScript and the production PWA build passed. The PostgreSQL volume was retained.

All 17 Edge Playwright scenarios passed across the full run and the focused rerun of the corrected same-origin evidence sync check. They cover the fictional case and reporting workflows, vault and SafeShare, metadata retry and Quick Exit, account isolation and cache privacy, Sinhala and Tamil navigation, and approval before a service worker update reloads the page.
