<p align="center">
  <img src="frontend/public/medusa-icon-192.png" alt="MEDUSA logo" width="112" height="112">
</p>

<h1 align="center">MEDUSA</h1>

<p align="center"><strong>Intelligent Digital Protection for Women</strong><br>
<em>Protect her identity. Reclaim her power. Break the cycle.</em></p>

<p align="center">
  Team <strong>Code Hunters</strong> · Faculty of Engineering, <strong>University of Peradeniya</strong><br>
  Built for the <strong>NEXT HER 2026 Women Safe App Challenge</strong>
</p>

<p align="center">
  <a href="#quick-start-for-judges">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#privacy-and-safety-design">Privacy</a> ·
  <a href="#testing-and-evaluation">Testing</a> ·
  <a href="#documentation">Docs</a>
</p>

> **MEDUSA is a digital safety aid. It cannot replace police or emergency services.**
> In an emergency in Sri Lanka, call **119** (Police) or **109** (Police Children and Women Bureau).

---

## Contents

1. [Executive summary](#executive-summary)
2. [The problem in Sri Lanka](#the-problem-in-sri-lanka)
3. [Who MEDUSA is for](#who-medusa-is-for)
4. [Key innovations](#key-innovations)
5. [Features](#features)
6. [Architecture](#architecture)
7. [Technology stack](#technology-stack)
8. [Repository structure](#repository-structure)
9. [Quick start for judges](#quick-start-for-judges)
10. [Privacy and safety design](#privacy-and-safety-design)
11. [Offline use](#offline-use)
12. [Trilingual support](#trilingual-support)
13. [Testing and evaluation](#testing-and-evaluation)
14. [Known limitations](#known-limitations)
15. [Roadmap](#roadmap)
16. [Team](#team)
17. [Documentation](#documentation)

---

## Executive summary

MEDUSA is a privacy-first Progressive Web App (PWA) that helps Sri Lankan women respond to **technology-facilitated abuse**: harassment, impersonation, image abuse, doxxing, coercion and stalking.

Online abuse is rarely a single event. It is spread across messages, fake accounts and reused photos, and each platform sees only one piece. MEDUSA helps a survivor:

- **record** what happened;
- **keep proof** safely on her own device;
- **see** how events connect;
- **check** suspicious messages, photos and profiles;
- **prepare** a report she controls;
- **reach help**, including an SOS alert that works offline.

Every suggestion is explained, every external step needs her consent, and **MEDUSA never contacts platforms, police or anyone else on her behalf.**

## The problem in Sri Lanka

- **Abuse is common and rarely reported.** UNFPA's study of 2,500 women and girls aged 15–35 found that 90% had experienced sexual harassment on buses or trains, and only 4% reported it to police.
- **Online harm is the largest complaint category.** Sri Lanka CERT|CC reports that social media harassment, impersonation and privacy violations make up the largest share of annual cyber complaints.
- **Digital skills differ widely.** Official 2024 statistics put computer literacy at 47.3% in urban areas, 34.5% in rural areas and 14.9% in estate areas.
- **Help is hard to use at the worst moment.** A survivor has to rebuild the timeline, keep originals and find the right reporting route while under stress.

MEDUSA addresses this **evidence-and-action gap** with plain language, three equal language paths, low-data pages and offline tools. It does not attempt to watch anyone. Sources are listed in the [project proposal](docs/Proposals%20and%20instructions/MEDUSA_NEXT_HER_Expanded_Proposal.pdf).

## Who MEDUSA is for

| User | Needs |
| --- | --- |
| **Primary:** a young woman, such as a university student on a low-cost Android phone with patchy mobile data, whose impersonator is messaging her friends and demanding money | Discreet use, Sinhala or Tamil guidance, safe evidence, control over who she tells |
| Working women and women in rural areas, often on **shared devices** | Quick Exit, neutral appearance, nothing left on screen |
| **Trusted supporters** (family, friends) | Receive only what she chooses to share |

## Key innovations

- **Attack-chain view.** MEDUSA connects separate incidents into an explainable timeline and graph. Every link shows its evidence and can be confirmed or removed. Links are hypotheses, never accusations.
- **Evidence that never leaves the phone.** Originals are encrypted in the browser with a passphrase only she knows. The server stores only optional metadata.
- **An offline SOS with false-alarm protection.** A 5-second cancellable countdown is followed by an SMS draft for chosen contacts with an optional one-time location. It works without internet.
- **Built for unsafe moments.** Quick Exit and Quick Wipe, a Calculator decoy, discreet mode and a screen cover when she switches apps.
- **Consent per action.** AI services outside the device are off by default. Each request shows the exact text before anything is sent.
- **Three languages throughout:** English, Sinhala and Tamil, including the SOS alert and the offline library.

---

## Features

### Respond to abuse
| Feature | What it does |
| --- | --- |
| **Dashboard** | Record what happened in a few words and see next steps. |
| **Check messages** | Spots threats, blackmail and coercion cues in pasted text using local rules, with supporting excerpts and uncertainty. An external AI is optional. |
| **Evidence Vault** | Encrypted local storage for photos, PDFs and text, with SHA-256 integrity checks and an optional auto-lock countdown. |
| **Incident Log** | All recorded incidents in date order, with filters. |
| **Connect incidents** | Timeline and graph that suggest links between incidents for her to confirm or reject. |
| **Prepare a report** | Builds an editable report from chosen incidents and evidence, exported as PDF or JSON. She submits it herself. |

### Check something
| Feature | What it does |
| --- | --- |
| **Check a photo** | Experimental screening of a face photo for signs of editing, with an honest "We couldn't tell" result. |
| **Check a fake profile** | Compares profile details and photos she provides, and produces a review checklist. |
| **Check before sharing / SafeShare** | Finds private details in text or photos, reads text in images on the device (OCR), and exports a covered copy. |

### Stay safer
| Feature | What it does |
| --- | --- |
| **Privacy checklist** | A guided review of account and device privacy, with official platform links. |
| **If your details leak** | Tracks exposed links and removal requests. |
| **Learning Hub** | Eleven short lessons with quizzes, readable offline. |

### Get support
| Feature | What it does |
| --- | --- |
| **SOS danger alert** | Always-visible SOS button. See [SOS and emergency help](#sos-and-emergency-help). |
| **Recovery Centre** | A recovery checklist, next step and in-app reminder for each case. |
| **Trusted Circle** | Encrypted contacts, mutual verification and a reviewed support message. |
| **Legal help** | Dated official Sri Lankan and platform guidance, and tap-to-call emergency numbers. |
| **Ask MEDUSA** | A step-by-step guide that works without AI. Optional AI chat asks for approval before every question. |

### Settings
| Feature | What it does |
| --- | --- |
| **Privacy settings** | Shows her current protection: discreet mode, auto-lock, Quick Exit destination, outside sharing. Includes Quick Wipe, sessions and account deletion. |
| **Optional features** | Every feature that shares data, with consent history and off switches. |
| **Offline tools** | Install the app, save the public library, emergency numbers, SOS contacts. |

---

## Architecture

```mermaid
flowchart LR
  subgraph Device["User's device (browser / installed PWA)"]
    UI["React 19 PWA<br/>EN · SI · TA"]
    Vault[("Evidence Vault<br/>IndexedDB, AES-256-GCM")]
    Local["On-device tools<br/>SafeShare OCR, privacy checks,<br/>SOS contacts"]
    SW["Service worker<br/>offline shell + public library"]
    UI --- Vault
    UI --- Local
    UI --- SW
  end

  subgraph Server["MEDUSA server (Docker Compose)"]
    API["FastAPI REST API<br/>auth, cases, consent, audit"]
    AI["AI engine<br/>LangGraph rules,<br/>ONNX photo screening"]
    DB[("PostgreSQL 16<br/>row-level security")]
    API --> AI
    API --> DB
  end

  SMS["Phone's SMS app<br/>(user presses Send)"]
  Ext["Optional external AI<br/>(off by default, per-request consent)"]

  UI -- "HTTPS, same origin" --> API
  UI -. "sms: link, works offline" .-> SMS
  AI -. "only after approval" .-> Ext
```

- **Originals stay on the device.** Evidence is encrypted in the browser. The server receives only case records, incident text she enters, and optional metadata.
- **Server isolation.** Every private query runs under PostgreSQL row-level security for the signed-in user, with short-lived signed tokens and rate limits.
- **No automatic outside contact.** The SOS alert opens her own messaging app, and external AI calls need explicit approval each time.

More detail: [architecture](docs/architecture.md), [security](docs/security.md), [database design](docs/database-design.md).

## Technology stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router 7, React Flow (`@xyflow/react`), Tesseract.js (on-device OCR), Web Crypto API, service worker PWA |
| **Backend** | Python, FastAPI, Pydantic 2, SQLAlchemy 2, Alembic, Uvicorn |
| **AI engine** | LangGraph workflows, local rule baseline, ONNX Runtime (optional photo model), optional OpenAI adapter |
| **Database** | PostgreSQL 16 with forced row-level security and restricted roles |
| **Infrastructure** | Docker Compose. Production adds Caddy (automatic HTTPS) and Redis (shared rate limits). |
| **Testing** | Playwright end-to-end with axe accessibility checks, pytest (functional, integration, security) |

## Repository structure

```text
MEDUSA/
├── frontend/        React PWA: features/, e2e/ Playwright tests, public/ (calculator decoy, icons)
├── backend/         FastAPI app: API routes, models, services, rate limiting, audit
├── ai-engine/       LangGraph agents, detection pipelines, image screening, evaluation sets
├── database/        Alembic migrations, row-level security policies, fictional seed data
├── deploy/          Production Compose file, Caddyfile, production env template
├── docs/            Architecture, security, API, deployment, developer guide, proposal
├── scripts/         Windows launcher (local.ps1) and its tests
├── tests/           Backend functional, integration, security and companion tests
├── medusa.cmd       One-click Windows launcher
├── docker-compose.yml
└── .env.example     Environment placeholders (never commit .env)
```

---

## Quick start for judges

You only need **[Docker Desktop](https://www.docker.com/products/docker-desktop/)** (Linux containers) and **Git**. Python and Node are not needed. The first start downloads and builds everything, which takes several minutes and needs internet.

### Windows (recommended)

1. Install and start **Docker Desktop**, and wait until it says the engine is running.
2. Get the code:
   ```powershell
   git clone https://github.com/tharuka058/MEDUSA.git
   cd MEDUSA
   ```
3. Double-click **`medusa.cmd`**, or run:
   ```powershell
   .\medusa.cmd
   ```
4. The browser opens at **http://localhost:5173**. Register with a made-up email such as `judge@example.org`.

The launcher creates `.env` with random local passwords on the first run. It keeps an existing `.env`, runs the database migrations and opens the app. Useful commands:

| Command | Purpose |
| --- | --- |
| `.\medusa.cmd` | Start or rebuild the app and open the browser |
| `.\medusa.cmd start -WithImageModel` | Also download and verify the optional photo-check model (about 51 MB) |
| `.\medusa.cmd status` | Show service status |
| `.\medusa.cmd logs` | Show recent logs |
| `.\medusa.cmd stop` | Stop the app and keep its data |

### macOS or Linux (Docker)

```bash
git clone https://github.com/tharuka058/MEDUSA.git
cd MEDUSA
cp .env.example .env
# Edit .env: give POSTGRES_PASSWORD and APP_DB_PASSWORD two different random values.
docker compose up -d --build --wait
```

Open **http://localhost:5173**. To add fictional demo data, run `docker compose run --rm migrate python /app/database/seeds/seed_demo.py`.

### What to try (about 7 minutes)

1. **Dashboard.** Record a fictional incident, for example *"Someone made a fake profile with my photos."*
2. **Evidence Vault.** Create a vault passphrase, save a text note, and see its integrity check.
3. **Check messages.** Paste `Pay me or I will post the recording.` and review the cues it finds.
4. **Connect incidents.** Link two incidents and confirm or reject a suggested connection.
5. **SOS.** Tap the red **SOS** button. Cancel the countdown, then try **Prepare now** and choose recipients. Nothing is sent.
6. **Quick Exit.** Set the destination to **Calculator** in *Privacy settings*, then press **Quick Exit**.
7. **Offline.** Open **Offline tools**, save the library, then switch the browser to offline in DevTools.

A full scripted walkthrough is in [docs/buildathon-demo.md](docs/buildathon-demo.md). Troubleshooting and every launcher option are in the [developer guide](docs/developer-guide.md#local-development).

### Optional AI configuration

MEDUSA works fully **without any API key**: message checks use local rules, and the photo model runs on the server's CPU. To enable the optional external AI for message analysis and the *Ask MEDUSA* chat, add `AI_EXTERNAL_ENABLED=true`, `AI_OPENAI_MODEL` and a server-side `OPENAI_API_KEY` to `.env`, then restart with `.\medusa.cmd`. Each user must still switch it on in **Optional features** and approve every request. See the [developer guide](docs/developer-guide.md#optional-ai-configuration).

---

## Privacy and safety design

### SOS and emergency help
- **Always reachable.** A red **SOS** button is on every page, including the offline page, without signing in.
- **False-alarm protection.** A **5-second countdown** with vibration, a large **Cancel** button and **Prepare now** to skip the wait. Cancelling stops everything and discards any late location.
- **She chooses recipients.** Up to 5 emergency contacts are saved **only on her device**. Numbers are masked until she chooses to show them, and she can tick or untick each person.
- **Optional location, read once.** **Include my location** can be switched off. Location is never tracked continuously and never requested when no contacts exist. Refused, unavailable, slow and approximate locations are each explained.
- **She sends it.** MEDUSA opens her phone's SMS app with the message and numbers filled in, and she presses **Send**. SMS works without internet. MEDUSA never claims an alert was delivered.
- **Hotlines always visible.** Police **119** and Women and Children Bureau **109** are shown throughout. The offline library also lists 101, 1938, 1929, 1990 and WIN.

### Trusted Circle and contact verification
- **Encrypted contact details.** A contact's phone or email is encrypted in the browser (AES-256-GCM, PBKDF2-SHA-256 with 600,000 iterations) with a separate passphrase. Revealed details hide again after 30 seconds.
- **Mutual verification.** Both people use MEDUSA. One reads an invite code aloud, and both compare a six-digit code. Badges show **Verified with each other**, **Pending** and **Not verified**.
- **Reviewed support messages.** She sees what a message shares and what is **never** included (case names, evidence, contact details, location). She is warned if her text contains a link or coordinates. She copies or downloads it herself.
- **Neutral check-in reminders** are created as calendar files.

### Evidence Vault encryption
- **Browser encryption.** Originals are encrypted in the browser with **AES-256-GCM**, using a key derived from her vault passphrase (**PBKDF2-SHA-256, 600,000 iterations**), and stored in IndexedDB.
- **Integrity checks.** **SHA-256** hashes show whether a file changed after it was saved. They cannot show whether it was true when captured.
- **Auto-lock.** The vault locks after 1, 2 or 5 minutes without activity, on Quick Exit, and when she switches away in discreet mode.
- **The passphrase never leaves the device.** A forgotten passphrase cannot be recovered.

### Calculator decoy, Quick Exit and Quick Wipe
- **Quick Exit** is on every screen. Without any confirmation, it:
  - locks the vault and closes open windows;
  - clears unsaved text and photo previews;
  - leaves for a neutral website of her choice, or the cached neutral page when offline.
- **Calculator decoy.** Quick Exit can instead open a **working calculator**, offline too, and sign her out in that browser.
- **Quick Wipe** in Privacy settings does the same. It never deletes saved evidence, cases, contacts, emergency contacts, settings or the offline library. A page brought back with **Back** is reloaded instead of shown.
- **Honest about limits.** Browser history, downloads and other device traces may remain, and the app says so.

### Discreet mode, consent and auto-lock
- **Discreet mode:**
  - uses a neutral tab title (*Workspace*) and hides case names in shared views;
  - locks the vault when the window loses focus;
  - **covers the screen** when she returns from another app.
- **Consent first.** Any feature that shares data outside the device is **off by default**, is listed under **Optional features**, and keeps a consent history she can withdraw from.
- **Security controls.** Sessions can be reviewed and ended. Sign-in tokens are short-lived, the server keeps an audit log, and requests are rate-limited.

## Offline use

| Works offline | Needs a connection |
| --- | --- |
| App shell (once installed or visited), Quick Exit and Calculator | Signing in and account changes |
| **SOS alert** (SMS needs mobile signal, not internet) and emergency numbers | Cases, incidents, reports and Trusted Circle |
| Check before sharing and SafeShare (photos and text stay local) | Message analysis, photo screening, connecting incidents |
| Learning Hub and Legal help, after **Save library for offline use** (EN/SI/TA) | Quiz scoring and progress |
| Evidence Vault in a tab that was already signed in | Optional external AI and metadata sync |

**Limitations:**
- A fresh offline tab opens a restricted workspace.
- Offline sign-out cannot end the server session until she is back online.
- Location needs device permission.
- Some phones only allow location on HTTPS or localhost.

## Trilingual support

- **Three languages.** The full interface is available in **English, සිංහල (Sinhala) and தமிழ் (Tamil)**, switchable at any time.
- **Translated safety text.** The SOS alert, the emergency disclaimer, privacy controls and the offline library are translated, and the SOS message itself is written in her chosen language.
- **Fallback.** English is shown where a translation is missing.
- **Review pending.** Sinhala and Tamil wording, especially for legal and emergency text, is marked for **native-speaker review**.

## Testing and evaluation

- **End-to-end:** Playwright covers 68 browser scenarios in 23 files. The latest full run had **66 passed and 2 skipped**; the skipped ones need special environments. The scenarios cover:
  - sign-in and password reset;
  - Evidence Vault encryption, integrity and Quick Exit;
  - SOS countdown, cancellation, slow GPS, location refused, offline use and recipient choice;
  - Quick Wipe, keeping saved data, discreet mode and the calculator decoy;
  - Trusted Circle mutual verification;
  - offline PWA behaviour;
  - Sinhala and Tamil OCR;
  - accessibility (axe WCAG 2 A/AA) and mobile layouts down to 320 px.
- **Backend:** pytest suites for functional behaviour, integration, security, cross-account isolation, audit events and the companion.
- **AI evaluation:**
  - fictional, held-out harassment datasets with documented results and gaps (see [ai-engine/evaluation](ai-engine/evaluation/README.md));
  - image-screening tests that report inconclusive results separately.
- **Test data:** all tests use **fictional** accounts, contacts, coordinates and content. No real message is ever sent and no real call is made.

How to run them: [developer guide → Testing](docs/developer-guide.md#testing).

## Known limitations

- **Detection is experimental.** Local rules miss quoted speech, indirect threats and mixed-language messages. Results need human review.
- **Photo screening is a model signal, not proof.** It cannot certify that an image is real or fake. Video and voice are not supported.
- **SOS needs her to press Send.** A web app cannot send SMS or track location in the background.
- **Evidence lives in one browser.** Clearing browser storage or forgetting the passphrase loses it. Hashes do not prove legal admissibility.
- **Device traces remain.** Quick Exit and Quick Wipe cannot remove browser history, downloads or the installed app icon.
- **Translations** need native-speaker review.
- **No automatic reporting.** MEDUSA does not submit reports to platforms or police. Platform acceptance is outside its control.

## Roadmap

- Native Android companion for background SOS, lock-screen trigger and automatic SMS with consent.
- Sinhala, Tamil and mixed-language detection models evaluated on consented local data.
- Video and voice deepfake screening on licensed benchmarks.
- Guided, one-tap evidence bundles for Sri Lanka CERT|CC and the Police Children and Women Bureau.
- Legal content review against Sri Lanka's PDPA and its 2025 amendment, with a safeguarding adviser.
- A staged pilot with university students and women's support organisations.

## Team

**Team Code Hunters**, Faculty of Engineering, University of Peradeniya

| Role | Member |
| --- | --- |
| Team leader | Matheesha Bimsara |
| Member | Shehani Weerasekara |
| Member | Tharuka Cooray |
| Member | Akash Neelawathura |

Built for the **NEXT HER 2026 Women Safe App Challenge**, organised by the Leo Club of the University of Sri Jayewardenepura (Leo District 306 D2).

## Documentation

| Document | Contents |
| --- | --- |
| [Developer guide](docs/developer-guide.md) | Manual setup, AI and model configuration, testing, HTTPS deployment, feature notes |
| [Architecture](docs/architecture.md) | System design and trust boundaries |
| [Security](docs/security.md) | Threat model, encryption, authentication, consent |
| [Database design](docs/database-design.md) · [ER diagram](docs/er-diagram.md) | Schema and row-level security |
| [API contract](docs/api-contract.md) | REST endpoints |
| [AI engine design](docs/ai-engine-design.md) | Detection pipelines, models and evaluation |
| [Deployment plan](docs/deployment-plan.md) | Infrastructure, production deployment, PWA |
| [Buildathon demo](docs/buildathon-demo.md) | Seven-minute scripted walkthrough |
| [Project proposal](docs/Proposals%20and%20instructions/MEDUSA_NEXT_HER_Expanded_Proposal.pdf) | Full proposal and references |

---

<p align="center"><sub>Use fictional data when testing. Never commit <code>.env</code>, keys or real evidence.<br>
MEDUSA is a digital safety aid. It cannot replace police or emergency services.</sub></p>
