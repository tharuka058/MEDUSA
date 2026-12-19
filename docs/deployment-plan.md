# MEDUSA Infrastructure and Deployment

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

## Planned CI and deployment

GitHub Actions, production TLS and headers, backup retention, and deployment environments are future work. The planned release gate includes frontend build and type checking, a PostgreSQL migration round-trip, database and API security tests, offline browser tests, secret scanning, and AI evaluation. The Compose stack is for local development.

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
