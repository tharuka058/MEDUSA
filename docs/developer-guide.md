# MEDUSA developer guide

This guide holds the detailed setup, configuration, testing and deployment notes that used to live in the README. Start with the [README](../README.md) for the overview and quick start.

- [Local development](#local-development)
- [Optional AI configuration](#optional-ai-configuration)
- [Optional photo-check model](#optional-photo-check-model)
- [Ask MEDUSA companion](#ask-medusa-companion)
- [Testing](#testing)
- [Deploy to a server (HTTPS)](#deploy-to-a-server-https)
- [Feature notes](#feature-notes)

---

## Local development

Everything runs in Docker. You need [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine with Compose v2.24 or newer) and Git. Python and Node are only needed for host-side development and tests.

Copy `.env.example` to `.env` if needed and set separate PostgreSQL passwords. Keep `.env`, keys, and evidence out of Git.

```powershell
docker compose up -d --build --wait backend
docker compose run --rm migrate python /app/database/seeds/seed_demo.py
docker compose up -d frontend
```

Open `http://localhost:5173` for the app and `http://localhost:8000/api/v1/docs` for development API documentation. Keep the browser and API on the same site for the refresh cookie. Use fictional data for development.

| Task | Command |
| --- | --- |
| Add fictional demo data | `docker compose run --rm migrate python /app/database/seeds/seed_demo.py` |
| See service status | `docker compose ps -a` |
| Read the logs | `docker compose logs -f backend frontend` |
| Stop (keeps your data) | `docker compose stop` |
| Start again | `docker compose up -d --wait` |
| Update after `git pull` | `docker compose up -d --build --wait` |

Locally, password-reset emails are not sent. The reset link is printed in `docker compose logs backend`. Evidence you add to the vault stays in your browser's storage, not in Docker.

Install the AI package for host-side development with `python -m pip install -e ./ai-engine`. Docker includes the AI engine.

See the [deployment plan](deployment-plan.md) for database ports, migrations, and tests.

### Windows launcher commands

| Command | Purpose |
| --- | --- |
| `.\medusa.cmd` | Start or rebuild the app and open the browser. |
| `.\medusa.cmd start -WithImageModel` | Download/verify the optional image model, then start the app. Valid cached model files are reused. |
| `.\medusa.cmd start -NoBrowser` | Start without opening a browser. |
| `.\medusa.cmd model` | Download/verify only the model. Start the app afterward, or restart its backend if already running. |
| `.\medusa.cmd status` | Show service status, including migration completion. |
| `.\medusa.cmd logs` | Show the latest service logs. |
| `.\medusa.cmd stop` | Stop services while retaining the database volume. |

Keep your `.env`: an initialized database needs its original credentials. The launcher preserves existing configuration and refuses to generate replacement credentials if it finds an existing MEDUSA database volume. Existing placeholder credentials are not automatically replaced. Local vault files remain in the browser's storage, separately from Docker's database volume.

### Startup troubleshooting

- **Docker unavailable:** open Docker Desktop, select Linux containers, wait for the engine to finish starting, then rerun the launcher.
- **Missing `.env` with an existing database:** restore the original configuration. Changing passwords in `.env` does not rotate credentials in an initialized PostgreSQL volume.
- **Model unavailable:** run `.\medusa.cmd start -WithImageModel`. Failed downloads or checksum mismatches stop installation; retry when connected. The backend also verifies checksums before inference.
- **Service fails or a port is occupied:** run `.\medusa.cmd status` and `.\medusa.cmd logs`. Default local ports are 5173 (app), 8000 (API), and 55432 (database).

---

## Optional AI configuration

No API key is needed for the local text rules or the image scanner. The optional OpenAI adapter requires these server-side settings in `.env`:

```dotenv
AI_EXTERNAL_ENABLED=true
AI_OPENAI_MODEL=<a model available to your API project>
OPENAI_API_KEY=<server-side key, never committed>
```

Rebuild or restart the backend afterwards (for example with `.\medusa.cmd`). Each account must also turn the feature on in **Optional features**, and every request still requires an exact excerpt preview and case-specific consent. The same flag enables the companion's AI chat.

**Check messages** runs the local LangGraph baseline on the MEDUSA server without a paid provider. By default the check does not save results to a case. Choose a case in the optional settings to save and review findings. Quoted excerpts remain transient. See the [fictional evaluation and limitations](../ai-engine/evaluation/README.md).

---

## Optional photo-check model

The optional image model is a CPU experiment. Run `.\medusa.cmd start -WithImageModel` to install it automatically (about 51 MB), or place both `deepfake_hybrid_final.onnx` and `deepfake_hybrid_final.onnx.data` from the pinned [model release](https://huggingface.co/nihal4/Deep_Fake_Hybrid_Model/tree/2a766f25def3f394fc6c7a4ebe638ee99b7472ff) in the Git-ignored `.model-cache` directory, then run Docker Compose. Both files must match the checksums in `ai-engine/medusa_ai/image_screening.py`. The backend verifies them before inference. The scanner reports unavailable if weights are absent and offers a retry after installation.

Inputs must be still PNG/JPEG face crops, at least 64 pixels per side, no more than 12 megapixels and 5 MiB. The workflow checks the original and mirrored views and displays **This photo may have been changed**, **Few signs of editing found**, or **We couldn't tell**. Weak or inconsistent outputs are inconclusive. This experimental consistency check cannot certify a file as real or fake, and its threshold has not been calibrated on an independent face benchmark. The transfer includes the selected file's embedded metadata.

See [ai-engine-design.md](ai-engine-design.md) for model selection, evaluation commands and limitations. Video, audio, biometric identity matching and production forensic conclusions are outside this experiment.

---

## Ask MEDUSA companion

- **Platform guide** works with no AI key. It matches questions to curated instructions and is labeled separately from AI answers. Guide instructions are currently in English.
- **AI chat** uses the `AI_EXTERNAL_ENABLED`, `AI_OPENAI_MODEL` and `OPENAI_API_KEY` configuration above. The companion shows AI chat as unavailable when configuration is missing; it never presents guide answers as generated AI.
- Before **each** AI question, the user reviews the exact question, up to six recent chat messages, interface language and known page path. Common identifiers are masked, but this is not complete anonymization. Approval is bound to the text, model and signed-in session and expires after five minutes.
- The companion cannot read cases, incident records or vault contents, run image scans, change settings, submit reports, or contact anyone.
- Chats remain in browser memory and are not saved by MEDUSA. Closing, clearing, hiding the tab, locking evidence, Quick Exit or signing out clears the chat. Clearing cannot retract text already sent to a provider.

---

## Testing

From `frontend/`, run the following after the Docker stack is healthy.

```powershell
npm ci
npm exec -- tsc --noEmit
npm run build
npm exec -- playwright install chromium
npm run test:e2e
```

Set `MEDUSA_E2E_BROWSER=msedge` to run Playwright against installed Edge instead. To run the full emailed-link browser scenario, start the backend with `MAIL_PROVIDER=file` and set `MEDUSA_E2E_MAIL_DIR` to the mounted outbox. Without it, that scenario is skipped. Production-PWA scenarios run when `MEDUSA_E2E_PWA=1`.

The backend suite requires the restricted and migrator database URLs described in the [deployment plan](deployment-plan.md).

Companion checks: `python -m pytest tests/companion --confcutdir=tests/companion -q` with backend/AI dependencies installed and `PYTHONPATH` including `backend` and `ai-engine`.

Launcher and image-screening checks, from the repository root with Python, `numpy` and `pytest` installed:

```powershell
python scripts/test_local_launcher.py
$env:PYTHONPATH = 'ai-engine'
python -m pytest ai-engine/evaluation/test_image_screening.py --confcutdir=ai-engine/evaluation -q
```

The launcher tests run on Windows with mocked Docker/downloads. The screening tests use synthetic outputs and do not require model weights. A rehearsal script for the live demonstration is in [buildathon-demo.md](buildathon-demo.md).

---

## Deploy to a server (HTTPS)

Use this to make MEDUSA reachable on the internet at your own domain, for example `https://medusa.example.org`. It adds a Caddy proxy with automatic HTTPS certificates, several API workers with shared Redis rate limits, and a private network for the database. The local setup is not meant to be exposed to the internet.

**You need:**
- a Linux server with Docker Engine and Compose v2.24 or newer, and at least 2 GB of RAM
- a domain name whose DNS `A` (or `AAAA`) record points at the server
- ports **80 and 443** open to the internet; port 80 is used to obtain the certificate
- an SMTP account for password-reset emails, or set `MAIL_PROVIDER=disabled`

**1. Get the code.**

```bash
git clone https://github.com/tharuka058/MEDUSA.git
cd MEDUSA
```

**2. Create the settings file.** `.env.production` is ignored by Git.

```bash
cp deploy/production.env.example .env.production
nano .env.production
```

Set at least these values. For each secret, generate a random value with `openssl rand -base64 36`.

| Setting | Value |
| --- | --- |
| `MEDUSA_DOMAIN` | Your domain, for example `medusa.example.org` |
| `MEDUSA_TLS` | Your email address. It is the contact for the free Let's Encrypt certificate. |
| `POSTGRES_PASSWORD`, `APP_DB_PASSWORD` | Two different random values |
| `REDIS_PASSWORD`, `RATE_LIMIT_KEY_SECRET` | Two more random values |
| `MAIL_PROVIDER` and `SMTP_*` | `smtp` with your mail server details, or `disabled` |

**3. Create the sign-in signing keys.** They are mounted as secrets and are ignored by Git.

```bash
mkdir -p deploy/secrets
openssl genpkey -algorithm ed25519 -out deploy/secrets/jwt_private_key.pem
openssl pkey -in deploy/secrets/jwt_private_key.pem -pubout -out deploy/secrets/jwt_public_key.pem
```

**4. Start it.**

```bash
docker compose -f docker-compose.yml -f deploy/compose.production.yml \
  --env-file .env.production --profile production up -d --build --wait
```

Open `https://<your domain>`. The first certificate can take a minute to arrive.

**Day-to-day operation.** Put the long command in a shell variable first:

```bash
PROD="docker compose -f docker-compose.yml -f deploy/compose.production.yml --env-file .env.production --profile production"
```

| Task | Command |
| --- | --- |
| Status | `$PROD ps -a` |
| Logs | `$PROD logs -f backend proxy` |
| Update after `git pull` | `$PROD up -d --build --wait` |
| Stop (keeps data) | `$PROD stop` |
| Back up the database | `$PROD exec -T postgres pg_dump -U medusa_migrator medusa > medusa-$(date +%F).sql` |

**Before real users rely on it:**
- **Backups.** Keep secure backups of `.env.production`, `deploy/secrets/` and the database. Losing the signing key signs everyone out. Losing the database loses accounts and case records. Evidence stays on users' devices either way.
- **Trying it without a domain.** Set `MEDUSA_DOMAIN=localhost` and `MEDUSA_TLS=internal`. You get a test certificate that browsers warn about.
- **Never commit secrets.** Do not commit `.env.production`, the key files or real user data.

Production requires HTTPS, explicit origins, and Ed25519 PEM keys. Production password reset requires an SMTP relay (`MAIL_PROVIDER=smtp`) or `MAIL_PROVIDER=disabled`. The development console and file providers are refused outside development. The [deployment plan](deployment-plan.md#production-deployment-https) explains what runs, the security settings, rate limits, audit logging and the known limits.

---

## Feature notes

**Reporting.** Open **Prepare a report** to choose a situation and report type, select incidents, optionally include evidence references and reviewed findings, add a personal statement, and review before saving a PDF or JSON copy. JSON can embed selected originals up to 12 MiB total. PDF supports PNG and JPEG previews. Custom headings, statements, and original attachments stay on the device. Start from the unlocked Evidence Vault to include original files.

**Connect incidents.** Choose a situation, review or add incidents, connect two events, review saved or suggested connections, and see safety suggestions. The review screen offers a readable timeline, an optional graph, and optional account details such as an observed username. Try the [fictional walkthrough and evaluation](phase-4-demo.md).

**Check a fake profile.** Record what made you worried, optionally compare two accounts or photos you provide, and approve the check. The photo comparison runs on the device; only the comparison result is sent with the observations and text you choose. The check does not visit accounts or identify account owners.

**Check before sharing and SafeShare.** Text checks highlight possible private details and create an editable copy with the selected details covered. Photo checks show hidden information and open SafeShare to cover names, faces and private details. **Find suggestions** reads text inside the browser with self-hosted OCR files; suggestions are never exported until the user applies them. OCR can miss text and does not detect faces or locations.

**Incident Log.** Lists recorded incidents across cases in date order, with filters by case, category, review state or date range. Each entry opens Connect incidents or the Evidence Vault filtered to linked evidence.

**Optional features.** Shows everything that sends information beyond the device or keeps extra copies: external text analysis (off by default), evidence metadata sync per case, and the saved offline library. The page lists the full consent history, where individual consents can be withdrawn.

**Password reset.** The confirmation looks the same whether or not an account exists. The emailed link works once and expires after 30 minutes. Choosing a new password signs out every device. A reset does not unlock the Evidence Vault.

**Trusted Circle reminders.** **Check-in reminders (optional)** creates a calendar file with a neutral title such as *Check-in* (always *Reminder* in discreet mode). The file contains no details and never mentions MEDUSA.

**Latest verification notes.** The `screen-v2` image workflow checks original and mirrored views, and weak or disagreeing signals return `model_inconclusive`. Image evaluation reports inconclusive counts separately from metrics on conclusive results. The local launcher generates random first-run credentials, preserves existing `.env` files and checksum-verifies downloads.
