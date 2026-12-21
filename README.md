# MEDUSA — Intelligent Digital Protection for Women

**MEDUSA** is an AI-powered digital safety, threat intelligence, and abuse analysis platform designed to protect women from online harassment, cyberstalking, doxxing, impersonation, and coordinated digital abuse.

Developed by **Team Code Hunters** (University of Peradeniya) for the **NEXT HER 2026 Buildathon**.

---

## Overview

Women and marginalized individuals face escalating risks of technology-facilitated gender-based violence (TFGBV), including non-consensual content sharing, coordinated harassment campaigns, impersonation, and threatening messages across social platforms.

**MEDUSA** empowers survivors and at-risk users with proactive threat detection, multi-agent abuse analysis, visual network/incident mapping, and privacy-preserving evidence documentation—delivered through an accessible, installable Progressive Web App (PWA).

---

## Implemented features

- **Multi-Agent Digital Abuse Analysis**
  - Experimental text classification using local rules in bounded LangGraph workflows, with an optional consent-gated external provider.
  - Supporting excerpts, uncertainty, observed concerns, and user review before saving findings. No probability of future violence is calculated.
  - Still-image face screening with manipulation, lower-signal, and inconclusive outcomes; profile and conversation-pattern assessments.
- **Interactive Threat & Relationship Mapping**
  - Visual incident timelines and incident/account observation graphs powered by **React Flow**, with editable relationships and confirmation states.
- **Privacy-First Evidence Vault**
  - Encrypted local originals, SHA-256 integrity checks, optional metadata sync, manual image redaction, and reviewed JSON/printable report exports.
- **Safe & Accessible PWA Experience**
  - Installable mobile-first Progressive Web App with quick-exit safety patterns, offline readiness, and low-friction reporting workflows.
- **Actionable Safety Guidance & Support Pathways**
  - Privacy checklists, learning lessons, recovery plans, manually prepared support messages, and dated official resource links.

---

## Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Vite, React 19, TypeScript, Tailwind CSS |
| **Backend** | FastAPI, Python, REST APIs |
| **AI Engine** | LangGraph, AI Agents, Digital Abuse Analysis Pipelines |
| **Database** | PostgreSQL 16, SQLAlchemy 2.0, Alembic, row-level security (RLS) |
| **Testing** | Functional, Integration, and Security Testing Suites |

---

## Repository Structure

```text
MEDUSA/
├── frontend/       # Vite, React 19, TypeScript, and Tailwind CSS
├── backend/        # FastAPI, Python, and REST APIs
├── ai-engine/      # LangGraph, AI agents, and digital abuse analysis
├── database/       # PostgreSQL migrations, policies, and fictional seeds
├── docs/           # Project documentation, API specs, security, and architecture
├── design/         # UI/UX designs, wireframes, logos, branding, and assets
├── tests/          # Functional, integration, and security testing
├── .env.example    # Environment variable placeholders
├── .gitignore      # Git exclusion rules
└── README.md       # Project overview
```

---

## Quick start

| I want to… | Do this |
| --- | --- |
| Run MEDUSA on my Windows computer | Start Docker Desktop, then run `.\medusa.cmd` in the project folder and open http://localhost:5173. See [Run locally on Windows](#run-locally-on-windows). |
| Run it on macOS or Linux | `cp .env.example .env`, set the two database passwords, then `docker compose up -d --build --wait`. See [Run locally on macOS or Linux](#run-locally-on-macos-or-linux). |
| Put it on a server with a domain name and HTTPS | Follow [Deploy to a server (HTTPS)](#deploy-to-a-server-https). |

Everything runs in Docker, so you only need [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine with Compose v2.24 or newer) and Git. Python and Node are not needed on your machine.

## Run locally on Windows

On Windows, install and start Docker Desktop with Linux containers, then double-click **medusa.cmd** or run this from the repository root:

```powershell
.\medusa.cmd
```

The launcher creates `.env` with random local credentials on the first run, preserves existing configuration, starts the database and migrations, builds the app, and opens http://localhost:5173. Python and Node are supplied by Docker. First startup requires internet access and can take several minutes.

To also download and checksum-verify the optional photo-check model (approximately 51 MB):

```powershell
.\medusa.cmd start -WithImageModel
```

Run these commands in PowerShell or the VS Code terminal **inside the MEDUSA project folder**, where `medusa.cmd` and `docker-compose.yml` are located. For example:

```powershell
cd "C:\path\to\MEDUSA"
.\medusa.cmd start -WithImageModel
```

| Command | Purpose |
| --- | --- |
| `.\medusa.cmd` | Start or rebuild the app and open the browser. |
| `.\medusa.cmd start -WithImageModel` | Download/verify the optional image model, then start the app. Valid cached model files are reused. |
| `.\medusa.cmd start -NoBrowser` | Start without opening a browser. |
| `.\medusa.cmd model` | Download/verify only the model. Start the app afterward, or restart its backend if already running. |
| `.\medusa.cmd status` | Show service status, including migration completion. |
| `.\medusa.cmd logs` | Show the latest service logs. |
| `.\medusa.cmd stop` | Stop services while retaining the database volume. |

Keep your `.env`: an initialized database needs its original credentials. The launcher preserves existing configuration and refuses to generate replacement credentials if it finds an existing MEDUSA database volume. Existing placeholder credentials are not automatically replaced. Local vault files remain in the browser's storage, separately from Docker's database volume. No OpenAI key is needed for the local text rules or image scanner.

After startup, register an account and open **Check a photo**. Choose a PNG/JPEG face crop, choose or create a situation, give permission, then click **Check photo**. Review the result and optionally keep a record with an existing or new incident.

### Startup troubleshooting

- **Docker unavailable:** open Docker Desktop, select Linux containers, wait for the engine to finish starting, then rerun the launcher.
- **Missing `.env` with an existing database:** restore the original configuration. Changing passwords in `.env` does not rotate credentials in an initialized PostgreSQL volume.
- **Model unavailable:** run `.\medusa.cmd start -WithImageModel`. Failed downloads or checksum mismatches stop installation; retry when connected. The backend also verifies checksums before inference.
- **Service fails or a port is occupied:** run `.\medusa.cmd status` and `.\medusa.cmd logs`. Default local ports are 5173 (app), 8000 (API), and 55432 (database).

## Run locally on macOS or Linux

```bash
git clone https://github.com/tharuka058/MEDUSA.git
cd MEDUSA
cp .env.example .env
# Edit .env: give POSTGRES_PASSWORD and APP_DB_PASSWORD two different random values.
docker compose up -d --build --wait
```

Open http://localhost:5173 and register an account with a made-up email such as `test@example.org`. The first start builds everything and can take several minutes.

| Task | Command |
| --- | --- |
| Add fictional demo data | `docker compose run --rm migrate python /app/database/seeds/seed_demo.py` |
| See service status | `docker compose ps -a` |
| Read the logs | `docker compose logs -f backend frontend` |
| Stop (keeps your data) | `docker compose stop` |
| Start again | `docker compose up -d --wait` |
| Update after `git pull` | `docker compose up -d --build --wait` |

Locally, password-reset emails are not sent. The reset link is printed in `docker compose logs backend`. Evidence you add to the vault stays in your browser's storage, not in Docker.

## Development and manual setup

MEDUSA provides sign-in, cases, incidents, and a local encrypted Evidence Vault with SafeShare. Use **Evidence Vault** in the dashboard to create a separate vault passphrase, import a PNG, JPEG, PDF, or UTF-8 text file, or enter text. Case and incident links can be saved locally. Metadata sync is opt-in, and originals and descriptive text stay on the device.

Open **Check messages** to analyze a manually entered excerpt or use **Use text in analysis** from an unlocked vault text preview. The local LangGraph baseline runs on the MEDUSA server without a paid provider. By default the check does not save results to a case. Choose a case in the optional settings if you want to save and review findings. Quoted excerpts remain transient. [Fictional evaluation and limitations](ai-engine/evaluation/README.md)

Install the AI package for host-side development with `python -m pip install -e ./ai-engine`. Docker includes the AI engine. The optional OpenAI adapter requires `AI_EXTERNAL_ENABLED=true`, `AI_OPENAI_MODEL`, and a server-side `OPENAI_API_KEY`. Each account must also turn it on in **Integrations**, and every request still requires an exact excerpt preview and case-specific consent.

Open **Connect incidents** to choose a situation, review or add incidents, connect two events, review saved or suggested connections, and see safety suggestions. If there are fewer than two recorded events, add an incident in the review step or continue to safety and support. The review screen offers a readable timeline, an optional graph, and optional account details such as an observed username. **Safety alerts** opens neutral in-app suggestions. Try the [fictional walkthrough and evaluation](docs/phase-4-demo.md).

Open **Prepare a report** to choose a situation and report type, select incidents, optionally include evidence references and reviewed findings, add a personal statement, and review before saving a PDF or JSON copy. Saved report selections can be reopened. Custom headings, statements, and original attachments stay on the device and must be added again when reopening a report. Start from the unlocked Evidence Vault if you want to include original files.

Open **Check a fake profile** to record what made you worried, optionally compare two accounts or photos you provide, choose a situation and approve the check. The photo comparison runs on this device; only the comparison result is sent with the observations and text you choose. The check does not visit accounts automatically or identify account owners. Review possible clues, optionally keep selected notes with an incident, or open evidence and support tools.

Open **Check before sharing** to choose a message or a photo. Text checks highlight possible private details, then create an editable copy with the selected details covered. Photo checks show possible hidden information and open SafeShare so you can cover visible names, faces and private details and download a new copy. Text and original images stay on the device. Saving a check summary is optional and sends only counts, never the text or photo. The same workflow is available in Offline tools with no account summary saving.

Forgotten vault passphrases or cleared browser storage can make evidence unrecoverable. SafeShare lets you review and export manually redacted PNG copies. Quick Exit locks the vault and leaves the app. Browser history, downloads, device activity, and network records may remain.

Copy `.env.example` to `.env` if needed and set separate PostgreSQL passwords. Keep `.env`, keys, and evidence out of Git.

```powershell
docker compose up -d --build --wait backend
docker compose run --rm migrate python /app/database/seeds/seed_demo.py
docker compose up -d frontend
```

See the [deployment plan](docs/deployment-plan.md) for database ports, migrations, and tests. For a public HTTPS deployment (Caddy proxy, multi-worker API with shared Redis rate limits, internal database network), see its "Production deployment (HTTPS)" section and `deploy/`.

Open `http://localhost:5173` for the app and `http://localhost:8000/api/v1/docs` for development API documentation. Keep the browser and API on the same site for the refresh cookie. Use fictional data for development.

From `frontend/`, run the following after the Docker stack is healthy.

```powershell
npm ci
npm exec -- tsc --noEmit
npm run build
npm exec -- playwright install chromium
npm run test:e2e
```

Set `MEDUSA_E2E_BROWSER=msedge` to run Playwright against installed Edge instead. The backend suite requires the restricted and migrator database URLs described in the deployment plan. Production requires HTTPS, explicit origins, and Ed25519 PEM keys. Production password reset requires an SMTP relay (`MAIL_PROVIDER=smtp`) or `MAIL_PROVIDER=disabled`. The development console and file providers are refused outside development. To run the full emailed-link browser scenario, start the backend with `MAIL_PROVIDER=file` and set `MEDUSA_E2E_MAIL_DIR` to the mounted outbox. Without it, that scenario is skipped.

## Deploy to a server (HTTPS)

Use this to make MEDUSA reachable on the internet at your own domain, for example `https://medusa.example.org`. It adds a Caddy proxy with automatic HTTPS certificates, several API workers with shared Redis rate limits, and a private network for the database. The local setup above is not meant to be exposed to the internet.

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

The [deployment plan](docs/deployment-plan.md#production-deployment-https) explains what runs, the security settings, rate limits, audit logging and the known limits.

---

## Team — Code Hunters

**University of Peradeniya**  
Built for **NEXT HER 2026 Buildathon**

## Phase 5 reporting and recovery

Open **Reporting** from a case to select incidents, synced evidence references, reviewed findings and confirmed relationships. Review the preview and edit the heading and personal statement before exporting structured JSON or using the browser's print dialog to save a PDF. For optional device attachments, open the same workspace from the unlocked vault. Explicitly approve the attachments before each export. JSON can embed selected originals up to 12 MiB total. PDF supports PNG and JPEG previews. Both formats can include synced metadata references.

The **Legal Resources** directory links to dated official Sri Lankan and platform guidance. The **Recovery Centre** saves a checklist, next step and optional in-app reminder per case. **Trusted Circle** saves aliases and optional encrypted channels and prepares text for manual sharing. The contact passphrase is needed to read an encrypted channel. Two MEDUSA users can verify each other by comparing codes, and optional check-in reminders can be downloaded as a neutral calendar file. MEDUSA does not send reports, messages or reminders outside the app.

## Phase 6 advanced detection experiments

Use **Check a photo** for still PNG or JPEG face crops, **Check a fake profile** to compare supplied profile observations, and **Check a conversation** from Check messages. Each assessment asks for processing approval. You can review and save category decisions to an existing incident. The graph displays these decisions without proposing shared operators or relationships from them.

The still-image workflow checks the original and mirrored views and displays **This photo may have been changed**, **Few signs of editing found**, or **We couldn't tell**. Weak or inconsistent outputs are inconclusive. This experimental consistency check cannot certify a file as real or fake, and its threshold has not been calibrated on an independent face benchmark. Review the source and context before relying on any result.

The optional image model is a CPU experiment. Run `.\medusa.cmd start -WithImageModel` to install it automatically, or place both `deepfake_hybrid_final.onnx` and `deepfake_hybrid_final.onnx.data` from the pinned [model release](https://huggingface.co/nihal4/Deep_Fake_Hybrid_Model/tree/2a766f25def3f394fc6c7a4ebe638ee99b7472ff) in the Git-ignored `.model-cache` directory, then run Docker Compose. Both files must match the checksums in `ai-engine/medusa_ai/image_screening.py`. The backend verifies them before inference. The scanner reports unavailable if weights are absent and offers a retry after installation. Inputs must be still PNG/JPEG face crops, at least 64 pixels per side, no more than 12 megapixels and 5 MiB. **Check a photo** lets you choose and preview the image locally, select or create a situation, explicitly approve the server transfer, and review the experimental result. The image is cleared from the check after processing. You can optionally save reviewed findings to an existing or newly recorded incident. Choose a saved photo in the unlocked Evidence Vault and select **Check this photo**, or open **Check a saved photo** from More vault tools. A photo can be checked even if it has not been linked to a situation yet. The transfer includes the selected file's embedded metadata.

See docs/ai-engine-design.md for model selection, evaluation commands and limitations. Video, audio, biometric identity matching and production forensic conclusions are outside this experiment.

## Phase 7 prevention tools

- **Check before sharing** inspects text and hidden image details locally. Choose what to hide in a text copy, or draw directly on a photo copy and use the optional movable cover or text suggestions. Download the reviewed copy. An optional save stores only counts by category.
- **Privacy Audit** opens the Privacy and Stalking Auditor. Record your own observations and completed actions across eleven areas, with links to official platform instructions.
- **Learning Hub** offers eleven Academy lessons with fictional scenarios, two scored questions per lesson, and a completion badge. Sinhala and Tamil lesson content is marked for native-speaker review.
- **Exposure Response** tracks URLs and reporting or removal status you enter, with optional same-case evidence references. Start a private-disclosure draft in the existing reporting workspace and choose what to include before sharing.
- **Overview** shows account-specific counts and progress. Evidence totals reflect synced metadata only. Concern and relationship counts reflect saved case observations and pending reviews.

The prevention tools do not contact platforms or open recorded URLs. The audit does not inspect external accounts or devices. Pattern matching cannot guarantee that content is safe to share.

## Ask MEDUSA companion

Choose **Ask MEDUSA** at the bottom-right of a signed-in workspace. Ask how to check an image, save evidence, connect incidents or prepare a report. The companion provides step-by-step instructions and links to the relevant screens without changing the dashboard layout.

- **Platform guide** works with no AI key. It matches questions to curated instructions and is labeled separately from AI answers. Guide instructions are currently in English.
- **AI chat** uses the existing server-side `AI_EXTERNAL_ENABLED=true`, `AI_OPENAI_MODEL`, and `OPENAI_API_KEY` configuration. Set a model available to your API project, then rebuild/start the backend with `.\medusa.cmd`. The companion shows AI chat as unavailable when configuration is missing; it never presents guide answers as generated AI.
- Before **each** AI question, review the exact question, up to six recent chat messages, interface language and known page path. Common identifiers are masked, but this is not complete anonymization. Choose **Approve and send to OpenAI** to send that preview. Approval is bound to the text, model and signed-in session and expires after five minutes. The existing external-analysis flag also enables the optional text-analysis provider.
- The companion cannot read cases, incident records or vault contents, run image scans, change settings, submit reports, or contact anyone. It explains the steps and leaves actions to you. Keep sensitive evidence, passwords and personal details out of questions.
- Chats remain in browser memory and are not saved by MEDUSA. Closing, clearing, hiding the tab, locking evidence or signing out clears the chat and cancels pending browser requests. Clearing cannot retract text already sent to a provider. External processing follows that provider's API data policies. No API responses or chat messages are added to the service-worker cache.
- Chat needs connectivity to MEDUSA. If the AI call fails or its output fails validation, a clearly labeled platform-guide fallback appears. API access requires sign-in and has bounded request sizes, rate limits, provider timeout and concurrency limits.

Companion checks: `python -m pytest tests/companion --confcutdir=tests/companion -q` with backend/AI dependencies installed and `PYTHONPATH` including `backend` and `ai-engine`; browser checks: `npm run test:e2e -- companion.spec.ts` from `frontend/` against the running frontend. Provider tests use mocked responses and do not send real questions externally.

The companion backend suite passed 10 tests covering authentication, input limits, guide-only processing, preview approval, changed-text/session rejection, configuration revocation, labeled fallback, rate limiting and validated provider navigation. Three browser scenarios cover guide navigation, per-question AI approval, chat clearing, mobile layout and a scoped automated accessibility audit. A generated-account browser walkthrough also exercised guide answers against the running backend; its temporary accounts were removed. TypeScript and the production build pass. Live external-provider quality and native-speaker review remain unverified.

## Phase 8 PWA and offline use

Open **Offline tools and installation** from the workspace. Use a production build on HTTPS or localhost to install the app shell. On a supported browser, use its Install or Add to Home screen menu. Android and desktop installation depend on browser support. Installation can make a MEDUSA icon visible. Use **Apply update** after saving work when an update is ready.

| Capability | Offline availability |
| --- | --- |
| App shell and local privacy inspection and SafeShare | Available after the production shell is installed. These tools can be used without an account. |
| Public Academy reading and the legal and reporting directory | Available in English, Sinhala and Tamil after choosing **Save library for offline use** on the offline workspace. Learning Hub and Legal Resources then show the saved copy while offline. **Check for updates** refreshes it, and the panel shows when the content was last updated and when it was saved. Sinhala and Tamil text is marked *Pending native-speaker review*. Scored quizzes and progress require MEDUSA. Check live sources when connected. |
| Local privacy checklist | Available in the restricted workspace for the current visit. Account audit progress requires MEDUSA. |
| Unlock, add, read, hash and redact local vault evidence | Available in the same previously authenticated tab with the vault passphrase. A fresh offline tab or reload opens the restricted workspace. |
| Encrypted recovery draft | Available from the unlocked vault. Attach or review a case online. Synchronization is explicitly requested and uses the current case plan for conflict detection. |
| Case data, account changes, synced evidence metadata, reports, Trusted Circle and recovery sync | Require the MEDUSA server. Original files stay local. |
| Harassment classification, deepfake inference and attack-chain processing | Require the MEDUSA server. Optional external text analysis additionally requires configured and approved external processing. |

Offline sign-out closes private access in this browser and prevents silent restoration. It cannot revoke the server session while offline. Signing in online again is required. Quick Exit clears local views and uses a neutral cached page while offline. Device records, browser history, downloads, installed icons and network activity may remain visible.

English, Sinhala and Tamil share a centralized interface catalog. English is shown when a string has no translation. Native-speaker review remains pending, especially for legal, emergency and safety wording.

## Buildathon release

Run `docker compose up -d --build --wait`, then open <http://localhost:5173>. Compose builds and serves the production PWA locally and forwards same-origin API calls to FastAPI. The database volume remains in place. The local release uses Vite Preview as a loopback verification and demonstration server. Public deployment is outside this release.

Use the [fictional demonstration](docs/buildathon-demo.md) and [evaluation notes](ai-engine/evaluation/README.md) to rehearse. The detection rules are experimental, and the separate release challenge exposed substantial gaps for quoted speech, indirect threats and mixed-language messages. Review results in context throughout the demonstration.

## Phase 10 remaining features

**Incident Log** lists the incidents you recorded across all of your cases in date order. Start a record here with a short description; adding a category, platform or existing situation is optional. MEDUSA clears filters after saving so the new entry is easy to find. Filter by case, category, review state or date range, and update an incident's review state in place. Each entry opens the Attack Chain with that incident selected, or opens the Evidence Vault filtered to evidence you linked to it on this device. Incidents without a recorded date are placed by the time they were saved. Evidence counts reflect synced metadata only.

**Integrations** shows every optional feature that sends information beyond the device or keeps extra copies on it, with its current consent state and an off switch:
- **External text analysis** is off for every account until you turn it on, and only when the server has a provider configured. Turning it off withdraws every related consent, including for a request not yet sent.
- **Evidence metadata sync** can be turned on or off per case, or off for all cases at once. References already synced stay until you remove them in the vault.
- **Offline public library** lists which languages are saved in this browser, and each can be removed.

The page also lists your full consent history, where you can withdraw individual consents. MEDUSA has no integrations that contact platforms, police or emergency services.

**Password reset.** Choose **Forgot password?** on the sign-in page and enter your email.
- The confirmation looks the same whether or not an account exists.
- The emailed link works once and expires after 30 minutes. The email uses neutral wording.
- Choosing a new password signs you out on every device.
- A reset does not unlock the Evidence Vault, whose passphrase never leaves your device.
- In local development the email is printed to the backend log (`docker compose logs backend`) rather than sent.
- For production, set `MAIL_PROVIDER=smtp` and the `SMTP_*` values in `.env`. See the deployment plan.

**SafeShare suggestions.** In SafeShare, choose **Find suggestions** to look for phone numbers, email addresses, handles, profile links and names in the image.
- Text is read inside your browser. The image, its text and any names you type are never uploaded.
- The recognition files come from the MEDUSA server, not a third party, the first time you use it.
- Suggestions show as dashed outlines and are never exported on their own. Tick the ones you want and choose **Apply selected**; you can still undo them or draw boxes yourself.
- OCR can miss text, and it does not detect faces or locations. Always check the sanitized preview before exporting.

**Verify a trusted contact.** In **Trusted Circle**, select a contact and use **Verify with each other**. Do this together, in person or on a call you already trust.
- One person chooses **Start a check** and reads the invite code aloud. The other enters it on their own contact for that person.
- Both screens then show a six-digit comparison code. Each person confirms only if the codes are the same. Both contacts show **Verified with each other** only after both people confirm.
- Both people need a MEDUSA account. MEDUSA never messages the other person.

**Check-in reminders.** In **Trusted Circle**, **Check-in reminders (optional)** creates a calendar file on your device with a neutral title such as *Check-in*. You then open it in your own calendar app.
- The file contains no details and never mentions MEDUSA.
- In discreet mode the title is always *Reminder*.
- Anyone who can see your calendar can still see the title and time.

## Latest fixes and verification

- **JPEG uploads:** fixed a preprocessing crash caused by checking an animation property absent from JPEG images. Still JPEG and PNG inputs are supported; animated PNG files remain rejected.
- **Image screening:** the `screen-v2` workflow checks original and mirrored views. Weak signals or class disagreement return `model_inconclusive`. The result panel explains the outcome and next steps; the category can be reviewed and saved using the existing consent and case-ownership checks. Two views use the same model and do not independently establish authenticity.
- **Evaluation:** image evaluation reports inconclusive counts and coverage separately from metrics on conclusive results, so abstentions are not counted as reference-class predictions.
- **Local launcher:** first-run credentials are randomly generated, existing `.env` files are preserved, downloads are checksum-verified before replacing model files, and failed startup does not report the app as ready. Stopping retains the database volume.

The focused image-screening tests (14) pass, including still JPEG/PNG preprocessing and animated-PNG rejection. After the JPEG fix, the rebuilt local backend reached healthy status, and approved JPEG and PNG API requests both returned HTTP 200 using the installed model and generated images; the temporary test account was deleted. Earlier checks passed the Windows launcher tests (5), TypeScript check, and frontend production build. The full API/browser suites were not rerun for this fix. Generated-image checks verify execution, not detection accuracy.

To repeat the focused checks from the repository root, install Python with `numpy` and `pytest`, then run:

```powershell
python scripts/test_local_launcher.py
$env:PYTHONPATH = 'ai-engine'
python -m pytest ai-engine/evaluation/test_image_screening.py --confcutdir=ai-engine/evaluation -q
```

The launcher tests run on Windows with mocked Docker/downloads. The screening tests use synthetic outputs and do not require model weights. For TypeScript and build checks, run `npm ci`, `npm exec -- tsc --noEmit`, and `npm run build` from `frontend/`. Full integration/browser setup is described in the [deployment plan](docs/deployment-plan.md).
