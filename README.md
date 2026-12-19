# MEDUSA — Intelligent Digital Protection for Women

**MEDUSA** is an AI-powered digital safety, threat intelligence, and abuse analysis platform designed to protect women from online harassment, cyberstalking, doxxing, impersonation, and coordinated digital abuse.

Developed by **Team Code Hunters** (University of Peradeniya) for the **NEXT HER 2026 Buildathon**.

---

## Overview

Women and marginalized individuals face escalating risks of technology-facilitated gender-based violence (TFGBV), including non-consensual content sharing, coordinated harassment campaigns, impersonation, and threatening messages across social platforms.

**MEDUSA** empowers survivors and at-risk users with proactive threat detection, multi-agent abuse analysis, visual network/incident mapping, and privacy-preserving evidence documentation—delivered through an accessible, installable Progressive Web App (PWA).

---

## Planned Features

- **Multi-Agent Digital Abuse Analysis**
  - Automated classification of harassment, cyberstalking, hate speech, blackmail, and impersonation using LangGraph-orchestrated AI agents.
  - Severity scoring, escalation detection, and contextual risk assessment.
- **Interactive Threat & Relationship Mapping**
  - Visual incident timelines, perpetrator/account link graphs, and escalation flow diagrams powered by **React Flow**.
- **Privacy-First Evidence Vault**
  - Tamper-aware evidence ingestion, metadata preservation, and structured incident reports ready for legal or platform reporting.
- **Safe & Accessible PWA Experience**
  - Installable mobile-first Progressive Web App with quick-exit safety patterns, offline readiness, and low-friction reporting workflows.
- **Actionable Safety Guidance & Support Pathways**
  - Tailored mitigation steps, platform takedown guidance, and local/institutional support resource routing.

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

## Development setup

MEDUSA provides sign-in, cases, incidents, and a local encrypted Evidence Vault with SafeShare. Use **Evidence Vault** in the dashboard to create a separate vault passphrase, import a PNG, JPEG, PDF, or UTF-8 text file, or enter text. Case and incident links can be saved locally. Metadata sync is opt-in, and originals and descriptive text stay on the device.

Open **AI Detection** to analyze a manually entered excerpt or use **Use text in analysis** from an unlocked vault text preview. The local LangGraph baseline runs on the MEDUSA server without a paid provider. Review possible findings and save category decisions to the case. Quoted excerpts remain transient. [Fictional evaluation and limitations](ai-engine/evaluation/README.md)

Install the AI package for host-side development with `python -m pip install -e ./ai-engine`. Docker includes the AI engine. The optional OpenAI adapter requires `AI_EXTERNAL_ENABLED=true`, `AI_OPENAI_MODEL`, and a server-side `OPENAI_API_KEY`. Each account must also turn it on in **Integrations**, and every request still requires an exact excerpt preview and case-specific consent.

Open **Attack Chain** or **Threat Map** to connect existing incident records, review suggestions and inspect recorded concerns. The graph uses a local LangGraph workflow and React Flow, with a keyboard-accessible timeline. **Safety alerts** opens neutral in-app suggestions. Try the [fictional walkthrough and evaluation](docs/phase-4-demo.md).

Forgotten vault passphrases or cleared browser storage can make evidence unrecoverable. SafeShare lets you review and export manually redacted PNG copies. Quick Exit locks the vault and leaves the app. Browser history, downloads, device activity, and network records may remain.

Copy `.env.example` to `.env` if needed and set separate PostgreSQL passwords. Keep `.env`, keys, and evidence out of Git.

```powershell
docker compose up -d --build --wait backend
docker compose run --rm migrate python /app/database/seeds/seed_demo.py
docker compose up -d frontend
```

See the [deployment plan](docs/deployment-plan.md) for database ports, migrations, and tests.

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

---

## Team — Code Hunters

**University of Peradeniya**  
Built for **NEXT HER 2026 Buildathon**

## Phase 5 reporting and recovery

Open **Reporting** from a case to select incidents, synced evidence references, reviewed findings and confirmed relationships. Review the preview and edit the heading and personal statement before exporting structured JSON or using the browser's print dialog to save a PDF. For optional device attachments, open the same workspace from the unlocked vault. Explicitly approve the attachments before each export. JSON can embed selected originals up to 12 MiB total. PDF supports PNG and JPEG previews. Both formats can include synced metadata references.

The **Legal Resources** directory links to dated official Sri Lankan and platform guidance. The **Recovery Centre** saves a checklist, next step and optional in-app reminder per case. **Trusted Circle** saves aliases and optional encrypted channels and prepares text for manual sharing. The contact passphrase is needed to read an encrypted channel. MEDUSA does not send reports, messages or reminders outside the app.

## Phase 6 advanced detection experiments

Use **Deepfake Scan** for still PNG or JPEG face crops, **Impersonation Watch** to compare supplied profile observations, and **Conversation patterns** from AI Detection. Each assessment asks for processing approval. You can review and save category decisions to an existing incident. The graph displays these decisions without proposing shared operators or relationships from them.

The optional image model is a CPU experiment. Place both files from the pinned [model release](https://huggingface.co/nihal4/Deep_Fake_Hybrid_Model/tree/2a766f25def3f394fc6c7a4ebe638ee99b7472ff) in the Git-ignored .model-cache directory, then run Docker Compose. Both files must match the checksums in ai-engine/medusa_ai/image_screening.py. The backend verifies them before inference. The scanner reports unavailable if weights are absent and never substitutes simulated findings. Use the unlocked vault's **Screen a vault face image** action to select a linked original. The transfer includes the selected file's embedded metadata.

See docs/ai-engine-design.md for model selection, evaluation commands and limitations. Video, audio, biometric identity matching and production forensic conclusions are outside this experiment.

## Phase 7 prevention tools

- **Identity Firewall** inspects text and PNG or JPEG metadata locally. Dismiss possible false positives and open the current image in SafeShare. An optional save stores only counts by category.
- **Privacy Audit** opens the Privacy and Stalking Auditor. Record your own observations and completed actions across eleven areas, with links to official platform instructions.
- **Learning Hub** offers eleven Academy lessons with fictional scenarios, two scored questions per lesson, and a completion badge. Sinhala and Tamil lesson content is marked for native-speaker review.
- **Exposure Response** tracks URLs and reporting or removal status you enter, with optional same-case evidence references. Start a private-disclosure draft in the existing reporting workspace and choose what to include before sharing.
- **Overview** shows account-specific counts and progress. Evidence totals reflect synced metadata only. Concern and relationship counts reflect saved case observations and pending reviews.

The prevention tools do not contact platforms or open recorded URLs. The audit does not inspect external accounts or devices. Pattern matching cannot guarantee that content is safe to share.

## Phase 8 PWA and offline use

Open **Offline tools and installation** from the workspace. Use a production build on HTTPS or localhost to install the app shell. On a supported browser, use its Install or Add to Home screen menu. Android and desktop installation depend on browser support. Installation can make a MEDUSA icon visible. Use **Apply update** after saving work when an update is ready.

| Capability | Offline availability |
| --- | --- |
| App shell and local privacy inspection and SafeShare | Available after the production shell is installed. These tools can be used without an account. |
| Public Academy reading and safety resources | Available after downloading the public library for the selected language. Scored quizzes and progress require MEDUSA. Check live sources when connected. |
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

**Incident Log** lists the incidents you recorded across all of your cases in date order. Filter by case, category, review state or date range, and update an incident's review state in place. Each entry opens the Attack Chain with that incident selected, or opens the Evidence Vault filtered to evidence you linked to it on this device. Incidents without a recorded date are placed by the time they were saved. Evidence counts reflect synced metadata only.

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
