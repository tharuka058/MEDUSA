# MEDUSA — Phased Implementation Roadmap

**Approach:** Core Working MVP First (MoSCoW Prioritized)  
**Constraint:** Preserve existing pink/burgundy UI (`frontend/src/index.css` & `frontend/src/app/routes.tsx`) while replacing mock datasets with real backend, database, crypto, and AI integrations.

---

## 1. Approved Frontend Stack Alignment

Inspection of `frontend/` confirms the existing UI runs on **Vite 8 + React 19 + React Router 7 + Tailwind CSS v4 + TypeScript**. Per approved architecture:

- **Locked Frontend Path:** Keep the existing Vite 8 + React 19 + React Router 7 + Tailwind CSS v4 + TypeScript application in `frontend/` (no Next.js migration). Preserve 100% of the existing pink/burgundy UI, layouts, responsiveness, animations, and trilingual/theme behavior while incrementally adding `@xyflow/react` (React Flow), `idb` (IndexedDB), Web Crypto API (`AES-256-GCM` + `SHA-256`), and `vite-plugin-pwa`.

---

## 2. Phase Breakdown & Dependencies

Phase 0 covers database integrity and the development runtime. Phase 1 adds authenticated case and incident workflows. Phase 2 adds encrypted local capture, manual SafeShare, consent-gated metadata sync, and Quick Exit. Phase 3 adds text harassment analysis and review. Phase 4 adds the deterministic attack chain, interactive graph, observed concerns and in-app safety alerts. Recovery and the full dossier workflow remain pending.

```mermaid
flowchart LR
    P0["Phase 0: Infra & DB Foundation (PostgreSQL + Alembic + RLS)"] --> P1["Phase 1: Auth, Consent & Core Case APIs (FastAPI + Argon2id + JWT)"]
    P1 --> P2["Phase 2: Client Crypto Vault, SafeShare & Offline PWA (Web Crypto + IndexedDB)"]
    P2 --> P3["Phase 3: Harassment Detection & LangGraph"]
    P3 --> Chain["Phase 4: Attack-Chain Engine, Graph & Safety Alerts"]
    P2 --> P4["Phase 4: Dossier Export, Academy & Security QA Gates"]
    Chain --> P4
    P4 --> P5["Phase 5: Should & Experimental Modules (Post-MVP)"]
```

---

## 3. Core Working MVP (Priority 1 — Must Have)

### Stage 1 — Database & Migration Foundation (`database/` & `backend/`)
- Configure PostgreSQL 16 Docker service with `citext` and `pgcrypto` extensions.
- Implement SQLAlchemy 2.0 async models for all 17 normalized tables.
- Maintain the Alembic schema, RLS, and integrity revisions (`0001` through `0003`) and the fictional seed script for `educational_resources` (Sri Lanka helplines `119`, `109`, `101`, `1938`, `1929`, `1990` & offline academy lessons).
- Update `.env.example` to remove unused Supabase placeholders and add PostgreSQL, JWT, Argon2id, and LangGraph settings.

### Stage 2 — Authentication, Security Middleware & Core Case APIs (`backend/`)
- Implement `Argon2id` password hashing, short-lived JWT access tokens (`15 min`), `HttpOnly` refresh-token rotation with family reuse detection, strict CORS, CSRF guard, and rate limiting.
- Implement `/api/v1/auth/*`, `/api/v1/users/me/*`, `/api/v1/consent/*`, `/api/v1/cases/*`, `/api/v1/cases/{id}/incidents/*`, and `/api/v1/resources`.
- Wire repository-layer owner filtering + `SET LOCAL app.current_user_id` RLS transaction context.
- Implement privacy-preserving structured logger (with automatic redaction of tokens, emails, and message text) and `audit_events` writer.
- Phase 1 runs the API with access logging disabled and sanitized request errors, and records refresh-token reuse revocations. Its per-IP rate limiter is in-process. Multi-worker deployment needs a shared limiter and trusted ingress configuration. Broader application audit coverage and password-reset delivery remain follow-up work.

### Stage 3 — Local Encrypted Vault, SafeShare & Offline Shell (`frontend/`)
- Build Web Crypto API service (`AES-256-GCM` key derivation + unique 96-bit IV per item + `SHA-256` original digest computation).
- Build IndexedDB storage layer (`cases_local`, `encrypted_vault_blobs`, `sync_outbox`, `cached_resources`) so a fictional case can be captured, locked, unlocked, and inspected completely offline.
- Implement **SafeShare** canvas EXIF-stripping + manual black-box redaction with before/after preview (preserving original encrypted file separately).
- Connect `Vault` (`/app/vault`) and `Dashboard` (`/app`) to real IndexedDB + `/api/v1/cases/{id}/evidence` metadata sync.
- Add **Discreet Protection Mode**: persistent Quick Exit button, neutral notifications (`sensitive_notifications_enabled = false` by default), and temporary-view cache purge with honest browser/OS history caveats.

### Stage 4 — LangGraph AI Engine & React Flow Attack Chain (`ai-engine/` & `frontend/`)

Phase 3 implements harassment detection, optional consent-gated OpenAI, and reviewable case findings. Phase 4 implements the attack chain and React Flow integration. Both workflows have fictional evaluation fixtures with documented limitations. The synthetic results remain separate from independent validation.
- Implement bounded LangGraph workflows in `ai-engine/`:
  1. `harassment_detection` (`en`/`si`/`ta`/`mixed` with `PrivacyMinimizer`, verbatim span citation checks, and `OutputValidator`).
  2. `attack_chain_suggest` (deterministic rule-based entity/chronology linker + optional LLM explanation node).
  3. `report_draft` (editable neutral chronology + limitations banner).
- Connect `/app/detection` (`Detection`) to consent-gated `POST /api/v1/cases/{id}/ai-runs`, showing queued/running/completed/failed states and reviewable spans.
- Upgrade `/app/attack-chain` (`AttackChain`) from static SVG nodes to an interactive **React Flow** graph backed by `/api/v1/cases/{id}/relationships`, showing edge source/explanation/confirmation state (`suggested` / `confirmed` / `rejected`).

### Stage 5 — Report Dossier Export & MVP Release Gates (`frontend/`, `backend/`, `tests/`)
- Implement `/api/v1/cases/{id}/reports` and client-side dossier packager (chronology, selected SafeShare/verified items, SHA-256 manifest, limitations notice; user reviews before download—never auto-submits).
- Legal Resources uses the dated official-source registry. Offline trilingual guidance and Learning Hub integration remain future work.
- Execute full **Pytest** (unit, integration, IDOR, RLS, token-reuse, prompt-injection, deletion) and **Playwright** (offline capture, encryption round-trip, quick exit, mobile viewport) test suites.
- Conduct native-speaker review of all critical Sinhala (`si`) and Tamil (`ta`) flows and test against >= 120 balanced text evaluation cases (`precision >= 0.85`, `recall >= 0.80`).

---

## 4. Phase 2 — Post-MVP Enhancement Modules (Priority 2 — Should)

Only started after **all MVP Release Gates pass**:
1. **OCR-Assisted SafeShare Redaction (`ai-engine/` + `frontend/`):** OpenCV preprocessing + OCR bounding-box suggestions for handles/phone numbers requiring human confirmation before redaction.
2. **Identity Misuse & Fake Profile Review (`/app/module/impersonation-watch`):** Side-by-side comparison checklist of user-supplied screenshots and identifiers (no facial-recognition database).
3. **Escalation Concern Summarizer:** Summarizes observed repeated contact/threats with missing-context warnings (never outputs numerical violence probability).
4. **Sri Lankan Legal Intelligence (`/app/module/legal-resources`):** Phase 5 delivers a curated, dated directory. Offline access remains future work.
5. **Trusted Circle & Recovery Assistant (`/app/recovery` & `/app/module/trusted-circle`):** Phase 5 delivers manual support messages, locally encrypted contact channels, recovery tracking and optional in-app reminders. Mutual verification remains future work.
6. **Privacy & Stalking Auditor (`/app/module/doxxing-defense` / `account-monitor`):** Guided permissions and active-session review checklist.

---

## 5. Phase 3 — Experimental & Future Modules (Priority 3 — Could)

- **Identity Firewall (`/app/module/identity-shield`):** Guided public exposure checklist.
- **Multimodal Image Screening (`/app/module/deepfake-scan`):** Experimental image-only screening gated behind independent benchmark validation and explicit limitations warnings.
- **Grooming & Coercion Explainer:** Requires formal human safeguarding review before any youth-facing deployment.
- **Excluded (`Won't`):** Covert surveillance, continuous GPS/mic triggers, internet-wide image scanning, and automated law-enforcement submission.

---

## 6. Complete 19-Module Allocation Matrix (MVP vs. Phase 2 vs. Experimental vs. Excluded)

Every one of the 19 proposed MEDUSA modules and every sidebar route in `frontend/src/app/routes.tsx` is explicitly accounted for below:

| # | Proposed Module | Proposal Priority | Target Phase | UI Route (`routes.tsx`) | Scope & Safety Boundary |
| :- | :--- | :--- | :--- | :--- | :--- |
| 01 | Identity Firewall | `Could` | Phase 3 (Future) | `/app/module/identity-shield` | Guided profile exposure checklist; no platform account takeover |
| 02 | SafeShare | `Must` | **MVP** | `/app/vault` & `/app/detection` | Client EXIF strip + manual redaction; OCR assist follows in Phase 2 |
| 03 | Privacy & Stalking Auditor | `Should` | Phase 2 | `/app/module/account-monitor` & `/app/module/doxxing-defense` | Device/account permission checklist; never claims spyware-free cert |
| 04 | Cyber Safety Academy | `Must` | **MVP** | `/app/module/learning-hub` | Offline-cached trilingual (`en`/`si`/`ta`) lessons |
| 05 | Multimodal Deepfake Scanner | `Could` | Phase 3 (Experimental) | `/app/module/deepfake-scan` | Image benchmark screening only; video/voice forensics excluded |
| 06 | Multilingual Harassment Detection | `Must` | **MVP** | `/app/detection` & `/app/module/harassment-radar` | Consent-gated `en`/`si`/`ta`/mixed text analysis with spans & uncertainty |
| 07 | Identity Misuse & Fake Profile Detection | `Should` | Phase 2 | `/app/module/impersonation-watch` | Compares user-supplied screenshots/identifiers; no face database |
| 08 | Grooming & Coercion Detection | `Could` | Phase 3 (Experimental) | `/app/detection` | Voluntary conversation pattern explainer; requires safeguarding review |
| 09 | Viral Spread Containment | `Won't` | Excluded | — | Internet-wide scanning and guaranteed deletion are excluded |
| 10 | Digital Abuse Attack-Chain Engine | `Must` | **MVP** | `/app/attack-chain` | Rule-based + optional AI candidate link engine; editable by user |
| 11 | Abuse Intelligence Graph | `Must` | **MVP** | `/app/attack-chain` & `/app/module/threat-map` | React Flow interactive timeline graph with edge source & review state |
| 12 | Escalation Risk Assessment | `Should` | Phase 2 | `/app` & `/app/attack-chain` | Summarizes observed concerns + missing context; no future violence score |
| 13 | Safety Alerts | `Must` | **MVP** | Topbar notifications (`AppShell`) | Pending/failed/completed job states; sensitive alerts off by default |
| 14 | Encrypted Evidence Vault | `Must` | **MVP** | `/app/vault` & `/app/module/incident-log` | Client-side Web Crypto AES-256-GCM + SHA-256 + IndexedDB |
| 15 | Reporting & Takedown Assistant | `Must` | **MVP** | `/app/attack-chain` & `/app/vault` | User-reviewed chronology & manifest export; never auto-submitted |
| 16 | Sri Lankan Legal Intelligence | `Should` | Phase 2 (Directory in **MVP**) | `/app/module/legal-resources` | Offline directory (`119`, `109`, `101`, `1938`, `1929`, `1990`) in MVP; live retrieval in Phase 2 |
| 17 | Survivor Recovery Assistant | `Should` | Phase 2 | `/app/recovery` & `/app/module/safety-plan` | Grounding, safety plan, support links; non-diagnostic |
| 18 | Trusted Circle | `Should` | Phase 2 | `/app/module/trusted-circle` | Mutually verified contacts + user-reviewed SMS composer |
| 19 | Discreet Protection Mode | `Must` | **MVP** | Global (`AppShell` & `/app/module/settings` & `/app/module/integrations`) | Neutral alerts, quick exit, temporary cache purge with honest disclaimers |

## Phase 5 delivery status

Phase 5 adds the deterministic reporting workflow, a dated legal and platform resource directory, owner-scoped recovery plans and manual Trusted Circle messages. Migration 0007 adds report review state and case recovery fields on the existing RLS tables. Optional external report drafting, independently reviewed Sinhala and Tamil support guidance, mutual contact verification and out-of-app reminders remain outside this delivery. Deepfake screening remains a demonstration.

Official-source checks used Sri Lanka CERT, Sri Lanka Police, the Ministry of Women and Child Affairs, Parliament and the Data Protection Authority, together with official platform help pages. Some direct Meta help pages required sign-in or could not be inspected, so the directory links to Meta's accessible official guidance. Detailed Penal Code classifications for threats and extortion remain unverified in the directory because the official consolidated text could not be inspected. The tool provides reporting options and avoids classifying an individual incident as an offence.

Verification on 2026-12-04 passed 75 backend, database and workflow tests and 8 Playwright tests using installed Microsoft Edge. TypeScript and the Vite production build passed. Docker Compose reported healthy application services, Alembic reached 0007_reporting_recovery, and the schema check detected no drift.

## Phase 6 evaluation and release boundary

The face-image, identity-misuse and ordered-conversation workspaces replace their demonstration routes. Model weights are opt-in and excluded from source control. The image experiment needs an independent licensed held-out face benchmark before broader release. Conversation results use small phrase catalogs, and Sinhala, Tamil, Singlish, Tanglish and mixed-language coverage remains experimental. A formal safeguarding review is required before youth-facing deployment. Video/audio analysis and automated identity matching remain outside this phase.

Verification on 2026-12-04 passed 78 backend, database and workflow tests, including actual ONNX inference, and 9 Playwright tests in installed Microsoft Edge. TypeScript and the Vite production build passed. Docker Compose reached healthy status after disabling native FastAPI telemetry. Alembic reached 0008_advanced_detection, and the schema check detected no drift. The local database volume was preserved.

## Phase 7 implementation and limits

Identity Firewall, Privacy and Stalking Auditor, Cyber Safety Academy, Exposure Response and the account activity dashboard are implemented. On 2026-12-05 the audit guidance was checked against Meta for Business, WhatsApp Help Center, TikTok Help Center, Google Account Help and the Safety Net Project. The source list records the date. Platform menus may vary by version. Sinhala and Tamil Academy text needs native-speaker review. The pattern checks have no real-world accuracy estimate, and image review uses metadata flags and manual redaction. Automated viral-spread search, device scanning, automatic removal and independently verified platform status remain outside this phase.

Verification on 2026-12-05 passed 80 backend, database and workflow tests and 11 Playwright tests in installed Microsoft Edge. TypeScript and the Vite production build passed. Docker Compose reached healthy status, Alembic reached 0009_prevention, and the schema check detected no drift. The existing PostgreSQL volume was preserved.

## Phase 8 roadmap and release limits

The application shell is installable on supported browsers, public downloads work offline, and the authenticated tab supports local encrypted evidence and recovery drafts. Cold offline access remains restricted. Synchronization of recovery drafts is initiated by the user and checks for conflicts. App navigation and core screens use the centralized English, Sinhala and Tamil catalog; untranslated strings fall back to English, and native-speaker review is pending. The browser test plan checks representative viewport widths and attempts a standards-based automated audit. A manual assistive technology audit and physical low-cost Android testing remain release gates.

Verification on December 5, 2026 passed 81 backend, database and workflow tests, and 15 Playwright tests served from the production Vite build. TypeScript and the production build passed. PostgreSQL and the backend were healthy during verification, Alembic found no schema drift at revision 0009_prevention, and the existing database volume was preserved. The browser tests exercised disconnected startup, private vault access within an already signed-in tab, offline sign-out and account switching, cache allowlisting, recovery retry, approved worker activation, language rendering and keyboard navigation.

## Phase 9 Buildathon release

The existing local Compose workflow now serves the production PWA rather than the Vite development server. Release verification uses the same origin, container configuration, worker, policy headers and existing database volume as the demonstration. The rehearsal uses disposable fictional browser accounts and the documented review flow. The frozen review-only rules were tested against a new fictional challenge, with misses and false positives documented. Public deployment remains separate. [Buildathon demo](buildathon-demo.md)
