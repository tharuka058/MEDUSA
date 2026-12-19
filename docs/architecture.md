# MEDUSA — System Architecture

**Project:** MEDUSA — Intelligent Digital Protection for Women  
**Team:** Code Hunters, Faculty of Engineering, University of Peradeniya  
**Hackathon:** NEXT HER 2026 Buildathon  
**Status:** Phase 4 implementation and target architecture

---

## 1. Executive Summary & Architectural Philosophy

MEDUSA is an offline-capable, privacy-first digital protection and evidence intelligence platform designed for women experiencing online impersonation, cyberharassment, coercion, doxxing, and non-consensual image abuse.

The architecture replaces managed BaaS platforms (such as Supabase or Firebase) with a **custom full-stack PostgreSQL + FastAPI + LangGraph** engineering stack under full team control. It is organized around three strict security and privacy principles:

1. **Zero-Plaintext Server Evidence by Default:** Sensitive original evidence (screenshots, message exports, audio recordings, personal media) is encrypted client-side using **AES-256-GCM (Web Crypto API)** before storage in **IndexedDB** or optional ciphertext sync. PostgreSQL stores only pseudonymous metadata, SHA-256 integrity hashes, editable graph links, consent receipts, and report manifests.
2. **Bounded, Human-in-the-Loop AI:** The LangGraph AI engine runs as constrained software roles behind an explicit **Output Validator**. It produces candidate links, span-cited harassment flags, and draft dossiers with explicit uncertainty—never automated accusations, violence predictions, or automatic external reporting.
3. **Resilient Offline-First Experience:** The installed shell supports local redaction, explicitly downloaded public guidance and, in an already authenticated tab, the local encrypted vault. Server incident capture requires connectivity.

---

## 2. Repository Inventory

### 2.1 Actual Repository State (`D:\MEDUSA`)

Inspection of `D:\MEDUSA` shows:

| Path | Current State | Notes |
| :--- | :--- | :--- |
| `frontend/` | **Implemented UI Prototype** | Built with **Vite 8.4.1, React 19, React Router 7.18.7, Tailwind CSS v4, TypeScript 5.7** (`medusa-frontend` in `frontend/package.json`). Preserves the pink/burgundy design system (`frontend/src/index.css`) and trilingual (`en`/`si`/`ta`) + light/dark mode (`RootLayout` + `PreferencesContext`). |
| `backend/` | Phase 1 API | FastAPI readiness, authenticated sessions, user settings, cases, incidents, and consent. Requests bind the authenticated owner to the PostgreSQL transaction. |
| `ai-engine/` | Directory scaffold only (`.gitkeep`) | Target home for LangGraph graphs, bounded agents, OpenCV/OCR processors, and schema validators. |
| `database/` | Phase 0 foundation | PostgreSQL 16, Alembic, RLS, ownership and consent constraints, and fictional seeds. |
| `tests/` and `frontend/e2e/` | Database, API, and browser tests | Pytest covers the schema, RLS, authentication, and ownership. Playwright exercises protected routes and the case workflow. |
| `docs/` | Proposal and architecture documents | The PDF records the original proposal. The roadmap and API contract define the current stack and planned endpoints. |

> **Approved Frontend Stack Alignment:**  
> The existing UI in `frontend/` is built on **Vite 8 + React 19 + React Router 7 + Tailwind CSS v4 + TypeScript**, preserving the pink/burgundy design system (`frontend/src/index.css`), animations, responsiveness, and trilingual state (`frontend/src/app/routes.tsx`). Rather than migrating to Next.js, MEDUSA retains this Vite + React 19 application and incrementally integrates **React Flow** (`@xyflow/react`), **IndexedDB** (`idb`), **Web Crypto API** (`AES-256-GCM` + `SHA-256`), and **PWA offline caching** (a build-generated static allowlist) directly against the FastAPI REST API.

### 2.2 Existing Frontend Routes, Forms, Mock Data & Workflows

Inspection of `frontend/src/app/routes.tsx` identified the following UI surfaces and required backend mappings:

| Route | Component | Current Mock Data / Interactions | Required Backend / Client Services |
| :--- | :--- | :--- | :--- |
| `/` | `Landing` | Hero, 4 protection pillars (`Spot`, `Understand`, `Save`, `Recover`), 3 preview cards, language (`en`/`si`/`ta`), light/dark toggle | `UserPreferences` sync (when signed in), public static/cached content |
| `/app` | `CaseDashboard` | Protected dashboard listing saved cases and incidents, with forms for creating both | `GET/POST /cases` and `GET/POST /cases/{case_id}/incidents` |
| `/app/detection` | `Detection` | Tabs (`Image`, `Video`, `Audio`, `Message`), file dropzone, `Preview analysis flow` spinner, sample `98%` result bars, 3 recent checks | Client-side SafeShare/EXIF/hash (`Web Crypto`), `POST /cases/{case_id}/ai-runs` and run status |
| `/app/attack-chain` and Threat Map | `AttackChainWorkspace` | Authorized case graph, timeline alternative, review and in-app safety suggestions | [React Flow](https://reactflow.dev/api-reference/react-flow) renders `GET /cases/{case_id}/graph`. A server-local LangGraph runs via `POST /cases/{case_id}/attack-chain`. |
| `/app/vault` | `EvidenceVault` | Encrypted local capture, search, links, verification, export, and SafeShare with manual redaction and on-device OCR suggestions | IndexedDB with AES-256-GCM. Optional evidence metadata sync uses the authenticated case API. |
| `/app/module/trusted-circle` | `TrustedCircle` | Contact aliases with optional encrypted channels, manual message preparation, mutual verification by invite and comparison codes, and on-device `.ics` check-in reminders | `/trusted-contacts` and `/trusted-contacts/{id}/verification` (Phase 10.5). Short-lived `contact_verifications` rows with RLS and definer functions. Reminders are never sent to the server. |
| `/offline`, `/app/module/learning-hub`, `/app/module/legal-resources` | `OfflineWorkspace`, `Academy`, `ResourcesWorkspace` | Opt-in public library in EN/SI/TA with last-updated and saved dates, refresh, and a "Pending native-speaker review" badge for SI/TA. Learning Hub and Legal Resources read the saved copy offline. | `GET /public-library?language=` and `GET /resources?language=` (Phase 10.6). Packs stored in Cache Storage `medusa-public-library-v2` and served by the service worker from `/public-library/{lang}.json` only. |
| `/app/privacy` | `PrivacyControls` | Discreet mode and Quick Exit destination | Authenticated preferences and synchronous local vault lock |
| `/app/recovery` | `Recovery` | Mood check-in (`Overwhelmed`, `Uncertain`, `Steady`, `Stronger`), safety plan `60%` progress, support circle (`LK`, `MN`), legal guidance checklist, support CTA | `GET/PATCH /cases/{case_id}` for safety plan progress, `GET/POST/DELETE /trusted-contacts`, `GET /resources` (offline cached) |
| `/app/module/:slug` | `ModulePage` | 14 Protection Suite routes (`identity-shield` through `settings`) sharing generic preview template | Phased binding: MVP wires core modules (`incident-log`, `trusted-circle`, `legal-resources`, `learning-hub`, `settings`); Phase 2/3 wires remaining modules |

---

## 3. High-Level System Architecture

```mermaid
flowchart TB
    subgraph BoundaryA["Trust Boundary A - User Device (Browser / PWA)"]
        UI["Frontend App (React / TypeScript / Tailwind CSS)"]
        RF["React Flow Attack-Chain Graph"]
        Crypto["Web Crypto Module (AES-256-GCM + SHA-256)"]
        SafeShare["Client SafeShare (EXIF Strip + Manual Redact + On-device OCR Suggestions)"]
        IDB[("IndexedDB Encrypted Vault & Offline Queue")]
        UI --> RF
        UI --> Crypto
        UI --> SafeShare
        Crypto --> IDB
    end

    subgraph BoundaryB["Trust Boundary B - Application Backend (Docker / FastAPI)"]
        API["FastAPI REST API (/api/v1)"]
        Auth["Auth & Security Middleware (JWT + Refresh Rotation + CSRF + Rate Limit)"]
        Services["Service Layer (Case, Incident, Evidence, Consent, Report, AI Job)"]
        Repos["Repository Layer (SQLAlchemy 2.0 Async)"]
        PG[("PostgreSQL 16 + RLS Policies")]
        PrivacyLogs["Privacy-Preserving Audit & Structured Logger"]
        API --> Auth --> Services --> Repos --> PG
        Services --> PrivacyLogs
    end

    subgraph BoundaryC["Trust Boundary C - AI Engine & Optional External LLM"]
        LG["LangGraph Orchestrator & Specialist Nodes"]
        OCR["Local OCR & OpenCV Pipeline (Metadata / Text Extraction)"]
        Validator["Output Validator (Citations, Schema, Untrusted Data Guard)"]
        LLM["External Model Provider (Opt-in Plaintext Excerpts Only)"]
        LG --> OCR
        LG --> LLM
        OCR --> Validator
        LLM --> Validator
    end

    UI -->|"TLS 1.3 HTTPS + Bearer JWT / HttpOnly Refresh Cookie"| API
    Services -->|"Bounded Job (Approved Excerpt + Consent Receipt ID)"| LG
    Validator -->|"Validated Findings + Uncertainty + Evidence Spans"| Services
```

---

## 4. Clean Layered Backend Architecture

The FastAPI backend (`backend/app/`) follows a strict dependency-injected layered architecture:

```text
backend/app/
├── api/v1/          # Thin HTTP routers (request parsing, status codes, dependency wiring)
├── schemas/         # Pydantic v2 request/response DTOs & strict input validators
├── core/            # Config, Argon2id hashing, JWT/refresh rotation, CORS, rate limit, RLS session context
├── services/        # Business logic, consent enforcement, ownership verification, AI job orchestration
├── repositories/    # SQLAlchemy 2.0 async data access (user_id / case_id scoped queries)
├── models/          # SQLAlchemy ORM declarative models matching PostgreSQL schema
└── utils/           # Hash helpers, pagination cursors, structured privacy-safe logging
```

### Layer Responsibilities & Dependency Flow

```mermaid
flowchart LR
    Router["API Router (FastAPI)"] -->|"Pydantic DTO"| Service["Service Layer"]
    Router -->|"Depends(get_current_user)"| AuthDep["Auth & Consent Guards"]
    AuthDep --> Service
    Service -->|"Scoped AsyncSession + app.current_user_id"| Repo["Repository Layer"]
    Repo -->|"SQLAlchemy 2.0 Parameterized SQL"| DB[("PostgreSQL with RLS")]
    Service -->|"Consent-Verified Payload"| AIEngine["LangGraph AI Engine"]
```

1. **API Layer (`api/v1`)**: No SQL queries or business logic. Enforces HTTP semantics, Pydantic schema validation, OpenAPI documentation, and rate-limit decorators.
2. **Security & Auth Dependencies (`core/security.py`)**: Extracts and validates short-lived JWT access tokens (`15 min`), validates refresh-token cookie rotation, verifies active `user_id`, and sets PostgreSQL session context (`SET LOCAL app.current_user_id = '<uuid>'`) for RLS defense in depth.
3. **Service Layer (`services/`)**: Enforces business invariants—case ownership checks, granular `ConsentReceipt` verification before any AI analysis or external export, state transitions for reports and AI runs, and privacy-preserving audit event emission.
4. **Repository Layer (`repositories/`)**: Encapsulates all SQLAlchemy 2.0 queries, enforcing `owner_user_id` filters on every read/write/delete query in addition to PostgreSQL RLS.

---

## 5. Core Data Flows & Trust Boundaries

### 5.1 Local Evidence Encryption & Metadata Sync Flow

The browser stores a wrapped vault key and separate encrypted catalog and original records per account. Evidence details and selected relationships stay in the encrypted catalog. The server receives technical metadata only on explicit sync. An interrupted upload remains pending locally and can be retried with the same ID. Existing server metadata can be removed independently of the original.

```mermaid
sequenceDiagram
    actor User
    participant UI as Frontend (PWA)
    participant Crypto as Web Crypto (AES-256-GCM)
    participant IDB as IndexedDB (Device)
    participant API as FastAPI Backend
    participant DB as PostgreSQL

    User->>UI: Select screenshot / file + incident context
    UI->>Crypto: Compute SHA-256 hash of original bytes
    Crypto-->>UI: sha256_hash + byte_size + mime_type
    UI->>Crypto: Generate random 96-bit IV & encrypt with User Vault Key
    Crypto-->>IDB: Store ciphertext blob + wrapped metadata locally
    Note over UI,API: Original plaintext bytes and decryption key NEVER leave device
    opt Cloud Metadata Sync Enabled (Consent = true)
        UI->>API: POST /api/v1/cases/{caseId}/evidence (hash, mime, iv_ref, no plaintext)
        API->>API: Verify JWT + Case Ownership + ConsentReceipt
        API->>DB: Insert evidence_metadata row (RLS enforced)
        DB-->>API: 201 Created (evidence_id)
        API-->>UI: Metadata record synced
    end
```

### 5.2 Consent-Gated AI Analysis Flow

```mermaid
sequenceDiagram
    actor User
    participant UI as Frontend
    participant API as FastAPI Service
    participant Consent as Consent Service
    participant LG as LangGraph AI Engine
    participant DB as PostgreSQL

    User->>UI: Click "Analyze Selected Excerpt"
    UI->>User: Display exact excerpt, provider, purpose & retention notice
    User->>UI: Confirm opt-in consent
    UI->>API: POST /api/v1/consent (scope: ai_text_analysis, granted: true)
    API->>DB: Store ConsentReceipt
    UI->>API: POST /api/v1/cases/{caseId}/ai-runs (excerpt, language, consent_id)
    API->>Consent: Verify active ConsentReceipt for scope
    API->>DB: Create ai_analysis_runs (status: queued -> running)
    API->>LG: Execute bounded LangGraph workflow
    LG->>LG: Privacy Redactor -> Harassment/Intel Node -> Output Validator
    LG-->>API: Validated JSON (findings, spans, uncertainty, warnings)
    API->>DB: Save ai_analysis_runs (status: completed, bounded summary)
    API-->>UI: Return findings for user review (Accept / Edit / Reject)
```

---

## 6. MVP vs. Post-MVP Architectural Scope

Following the MoSCoW prioritization in the project proposal, MEDUSA separates the **Core Working MVP** from **Phase 2 (Should)** and **Phase 3 (Could / Experimental)** modules:

| Tier | Modules Included | Architectural Implementation |
| :--- | :--- | :--- |
| **Tier 1 — Core MVP (Must)** | Auth & Privacy Controls, Discreet Quick Exit, Offline Trilingual Shell (`en`/`si`/`ta`), Case & Incident Log, Encrypted Local Evidence Vault (Web Crypto + IndexedDB), SafeShare (EXIF strip + manual redaction), Multilingual Harassment Detection (text), Attack-Chain Engine & React Flow Graph, Report & Takedown Dossier Export, Cyber Safety Academy & Emergency Directory (119/109/101/1938/1929/1990) | Full PostgreSQL schema, FastAPI REST APIs, LangGraph text/link workflow, Docker Compose dev stack |
| **Tier 2 — Phase 2 (Should)** | Privacy & Stalking Auditor, Identity Misuse & Fake Profile Screenshot Review, OCR-Assisted SafeShare Redaction, Escalation Concern Summarizer (non-predictive), Sri Lankan Legal Intelligence Retrieval, Survivor Recovery Assistant, Trusted Circle (verified contacts + user-reviewed SMS composer) | Additional LangGraph retrieval/OCR nodes, `trusted_contacts` & `educational_resources` endpoints |
| **Tier 3 — Phase 3 (Could / Experimental)** | Identity Firewall, Image Deepfake Screening (benchmark-gated experimental badge only), Grooming & Coercion Pattern Explainer (requires safeguarding review) | Isolated experimental model workers; explicitly disabled unless benchmarked & consented |
| **Explicitly Excluded (Won't)** | Internet-wide viral spread scanning, video/voice deepfake forensics, continuous background GPS/mic/accelerometer monitoring, automated police/platform submission | Not implemented; excluded from APIs and permissions |

## Phase 5 reporting and support boundaries

The reporting workspace uses the existing case, incident, reviewed finding and relationship APIs through a dedicated report service. The browser combines the factual draft with the user's statement and, from an unlocked vault, approved local files. Optional attachments and printable copies stay on the device. The source directory is a versioned registry of official links. Recovery plans and contact aliases are stored under existing owner policies. Optional trusted contact addresses are encrypted on the browser before storage.

## Phase 6 advanced workspaces

The dedicated authenticated API executes three bounded LangGraph assessments and returns an ephemeral review token. Browser-local duplicate-image comparison returns a coarse similarity indicator. The face-image processor is an optional read-only, checksum-pinned ONNX CPU model on the configured MEDUSA backend. Server inference requires an approved upload; ordinary vault handling remains local. The graph displays saved categories on their source incident, outside its relationship generation rules. Migration 0008 extends the existing consent guard and retains RLS and scoped foreign keys. Safeguarding review and independent model validation remain release gates beyond this experimental workspace.

## Phase 7 prevention architecture

The Identity Firewall runs bounded text pattern matching and image metadata inspection in the browser. It can hand the selected image to SafeShare without an upload. The prevention API serves the curated platform guides and versioned multilingual Academy lessons. Attempts are scored on the server. Audit states, approved summary counts and learning progress reuse the owner-scoped preferences row. Exposure records reuse the case owner policy. The dashboard derives counts from current authorized records and saved user actions. Prevention uses no external model, device inspection, automatic link fetching or platform submission.

## Phase 8 application and offline boundary

The production Vite build emits a versioned service worker with an exact static asset list. It precaches the shell, icons, generated chunks and packaged fonts. It does not use runtime API caching. The user can separately download the public lesson and official source snapshot, which is stored in a separate cache. The authenticated account stays in memory. A cold offline launch has only restricted local tools and downloaded public material. The vault and its encrypted recovery draft share the existing passphrase and account namespace. The case recovery draft endpoint uses a content baseline with the case row locked to detect concurrent changes.
