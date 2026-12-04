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

## Planned CI and deployment

GitHub Actions, production TLS and headers, backup retention, and deployment environments are future work. The planned release gate includes frontend build and type checking, a PostgreSQL migration round-trip, database and API security tests, offline browser tests, secret scanning, and AI evaluation. The Compose stack is for local development.
