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

## Phase 10 remaining features

Phase 10 delivers the remaining roadmap items one at a time. Each entry records what shipped, how it was verified and the limits that remain open.

### 10.1 Incident Log

`/app/module/incident-log` replaces the placeholder with an owner-scoped chronological log of incidents across all of the user's cases. A new read-only endpoint, `GET /api/v1/incidents`, joins incidents with their case and returns counts of synced evidence references and active attack-chain relationships. It filters by case, category (`incident_type`), review state and an inclusive date range, and supports both sort orders. No schema change was needed. Undated incidents are placed by the time they were saved and labelled as such. Each entry can change its review state in place and links to the Attack Chain with the incident preselected (`?case=…&incident=…`). It also links to the Evidence Vault, which filters the unlocked local list to items linked to that incident (`?incident=…`). Existing per-case incident endpoints are unchanged.

Verification on 2026-12-19: three new pytest cases cover filters, ordering, pagination, link counts, input validation without echo, cross-account isolation, and a 404 for a foreign `case_id` with RLS confirmed at the database role. The full backend suite passed 85 tests with 1 skip, which is the optional model-weights smoke test. TypeScript and the production build passed. Alembic remained at `0009_prevention` with no drift. A new Playwright scenario covers filtering, review updates, the Attack Chain preselection, the Vault filter and Sinhala rendering.

Open limits:
- Vault links between local evidence and incidents stay encrypted on the device. The server-side count covers synced metadata only, and the Vault filter applies only after the vault is unlocked in the same browser.
- Date filters use the browser's local calendar day converted to UTC. Incidents recorded with only a platform-reported time keep that time as entered.
- Incident notes are not shown in the log, because they are stored as client ciphertext.

### 10.2 Integrations

`/app/module/integrations` replaces the placeholder with a settings page for the three optional integrations. Each shows its consent state and has an off switch that asks for confirmation:

- **External text analysis (OpenAI).** Each account is now opted out by default. The opt-in is an active account-level consent receipt (`policy_version=external-ai-v1`) rather than a new column, so the consent history and the switch cannot disagree. `PUT /integrations/external-ai` creates or revokes it. Turning it off revokes the opt-in and every OpenAI case consent in one transaction. Preview and run return 403 `EXTERNAL_AI_DISABLED` without the opt-in. The pre-dispatch consent check also requires it, so withdrawing the opt-in mid-run cancels the request before anything is sent. Turning it on is refused when no provider is configured. AI Detection offers OpenAI only when the server has it configured and the account has opted in.
- **Evidence metadata sync.** Shows per-case state, the consent date and the number of synced references. It can be turned on per case through the existing consent flow, or off per case or for all cases. `POST /integrations/metadata-sync/disable` sets `device_only` and revokes the matching receipts atomically, replacing the earlier multi-request client sequence.
- **Offline public library.** Lists the saved language packs with their dates, removes one or all from Cache Storage, and links to the download page.

The page also lists the full consent history with a withdraw action. No integration contacts platforms, police or emergency services, and none was added. No schema change was needed. Alembic remains at `0009_prevention` with no drift.

Verification on 2026-12-19: six new pytest cases cover default-off and unavailable states, atomic revocation, local consents left untouched, the opt-in withdrawn mid-run blocking dispatch, per-case and global sync switches, and cross-account isolation. The existing external-analysis test now opts in first. The backend suite passed 91 tests with 1 skip, the optional model-weights test. TypeScript and the production build passed. All 19 Playwright scenarios passed, including a new Integrations scenario.

Open limits:
- Already-synced evidence references remain on the server after sync is turned off. They are removed per item in the Vault or by deleting the case, because removing them from the server would leave the local vault records stale.
- The OpenAI on path is covered by pytest with a stub provider. The browser test environment has no provider configured.
- A request already sent to OpenAI cannot be recalled by turning the integration off.
- The offline library state is per browser and is not shown on other devices.
- Integration changes are recorded as consent receipts, and since 10.8 also as `audit_events` rows.

### 10.3 Password reset

Phase 10.3 adds a complete password reset flow.

- **Endpoints.** `POST /auth/password-reset/request` and `POST /auth/password-reset/confirm`.
- **Pages.** `/forgot-password` and `/reset-password`, reached from "Forgot password?" on the sign-in page.
- **Request.** The request endpoint always returns the same 202 message, so it does not reveal whether an account exists.
- **Tokens.** Each token is 256 bits. Only its SHA-256 digest is stored.
- **Single use and lifetime.** A token works once and expires after 30 minutes by default; the database caps this at 60. A newer request supersedes older tokens.
- **Rate limits.** 5 requests per minute per IP and 3 per hour per account. Confirmation is limited to 10 per minute per IP.
- **Link handling.** The token travels in the URL fragment. The page removes it from the address bar as soon as it is read, including when the link opens in a tab already on the page.
- **Successful reset.** It revokes every session, clears the refresh cookie, and signs out other tabs.
- **Database.** Migration `0010_password_reset` adds `password_reset_tokens` with FORCE RLS. The application role can only `SELECT` its own rows. Narrow SECURITY DEFINER functions issue and consume tokens and write `auth.password_reset_requested` and `auth.password_reset_completed` audit events.
- **Email delivery.** It sits behind a `MailProvider` interface with these providers:
  - `console`: development default.
  - `file`: browser tests.
  - `smtp`: STARTTLS or TLS, configured through `.env`.
  - `disabled`.

  The development providers are refused outside development. Mail is sent after the response, so delivery time is not visible to the caller. Email text is neutral and available in English, Sinhala and Tamil.
- **Vault.** Both pages state that a reset does not unlock the Evidence Vault.

Verification on 2026-12-19: seven new pytest cases cover the following:
- non-enumeration and the stored digest and TTL
- the Sinhala template
- weak password rejection
- revocation of sessions on two devices
- old password rejection
- single use, superseding and expiry
- audit events
- the per-account cap and the per-IP limit
- Origin/CSRF enforcement
- RLS isolation of token rows and refused direct writes by the application role
- the database TTL ceiling

Seventeen more cover the mail layer with a stub SMTP client:
- STARTTLS with a verifying TLS context, the TLS-on-connect mode, and login
- failure logs that omit the address, link and server reply
- the file outbox
- neutral wording in all three languages
- the configuration guards: development-only providers, required SMTP settings, and an HTTPS origin-only `PUBLIC_APP_URL`

The schema test now expects 18 tables. The backend suite passed 115 tests with 1 skip, the optional model-weights test. Alembic reached `0010_password_reset` with no drift, and a downgrade and upgrade round-trip succeeded. TypeScript and the production build passed. Two new Playwright scenarios cover the following:
- the generic confirmation and the invalid and mismatched link states
- the full emailed-link flow through the file outbox, checking that a second signed-in device is signed out, the link works once, the old password is refused and the new one works

The full Playwright run passed 20 of 21. The failure was the existing offline test's mobile navigation focus check, which passed 12 of 12 on repeat and is unrelated to this change.

Open limits:
- Rate limits are in-process per worker until the shared Redis limiter (10.8). The per-account hourly cap is enforced in the database and already holds across workers.
- Response time can still differ slightly between existing and unknown accounts because of the database write. Email delivery itself happens after the response.
- Sinhala and Tamil email and screen text are drafts pending native-speaker review.
- Email addresses are not verified at registration, so a reset goes to whatever address was registered.
- A reset cannot recover the Evidence Vault. A forgotten vault passphrase still means local evidence cannot be decrypted.
- SMTP delivery was tested against a stub SMTP client only. Sending through a real relay, including SPF/DKIM alignment for the sender domain, has to be checked during deployment.
- A non-development deployment refuses to start until `MAIL_PROVIDER` is set to `smtp` or `disabled`.
- The file outbox used by browser tests holds live reset links. It is development-only and should be cleared after testing.

### 10.4 OCR-assisted SafeShare

SafeShare now offers **Find suggestions** alongside manual redaction. Drawing and coordinate entry are unchanged.

- **Where text recognition runs.** It runs in the browser with tesseract.js 7, loaded only when the user asks.
  - **Self-hosted files.** The Web Worker, the WebAssembly core and the English, Sinhala and Tamil language data are copied from npm into `/ocr/` at build time and served by MEDUSA itself. No CDN or third party is contacted.
  - **The image stays local.** It is passed only to the in-browser worker.
  - **Footprint.** Language data is not cached in IndexedDB. The worker is terminated after each run, when SafeShare closes, on vault lock and on Quick Exit.
  - **Download size.** The OCR files are not in the offline precache. Only one of three core builds is fetched, about 3.9 MB, plus 1.1–3.0 MB per language.
- **What it detects.** A pure detection module (`redactionSuggestions.ts`) finds:
  - phone numbers, including spaced Sri Lankan formats with or without `+94`, while ignoring dates and over-long digit runs
  - email addresses
  - `@handles`. When OCR reads an underscore as a space, it covers the next close word too.
  - profile links on common platforms
  - names: the names the user types (kept in memory only), words after name labels in English, Sinhala and Tamil, and runs of capitalised Latin words
- **Confidence.** Each suggestion is marked *Likely* or *Possible*. Boxes are padded by 20% of the text height.
- **Confirmation.** Suggestions appear as dashed outlines on the preview only and are never exported. Nothing is pre-selected. The user ticks each suggestion and presses **Apply selected**; applied boxes become ordinary masks that can be undone. There is no "select all".
- **CSP.** The local Content Security Policy adds `'wasm-unsafe-eval'` so WebAssembly can compile. JavaScript `eval` stays blocked, and a release test asserts this.
- **Change from the original plan.** The roadmap first planned server-side OCR in `ai-engine/` with OpenCV preprocessing. Recognition is client-side instead, so images never leave the device.

Verification on 2026-12-19:
- **Detection unit tests.** Four Playwright unit tests cover phone formats and dates, emails, handles including split handles, profile links, typed names, label cues in all three languages, capitalised runs, and box padding.
- **English browser test.** It runs real OCR on a fictional rendered screenshot and checks that:
  - every request goes to the MEDUSA origin, nothing is POSTed, and no IndexedDB cache is created
  - phone, email, handle and name suggestions appear
  - nothing is applied before confirmation
  - the export blacks out exactly the confirmed identifiers, leaves the unconfirmed name visible, and contains no outline pixels
  - axe reports no violations on the panel in either theme
- **Sinhala and Tamil browser test.** It reads names rendered in Noto Sans Sinhala and Noto Sans Tamil with the self-hosted data.
- **Stability.** The OCR specs passed 18 of 18 on repeat.
- **Accessibility test fix.** The existing release check could measure contrast mid-transition after a theme switch, so it now waits for transitions to finish. It passed 16 of 16 on repeat.
- **Builds.** TypeScript and the production build passed. `npm audit` reported 0 vulnerabilities.
- **Backend.** No backend change was needed. The backend suite passed 125 tests with 1 skip, including the merged companion tests.
- **Full browser run.** All 30 Playwright tests passed, including the emailed-link password reset through the file outbox.

Open limits:
- OCR is a helper, not a guarantee. It misses stylised fonts, low-contrast text, handwriting, rotated or curved text and text inside photos. Accuracy on real Sinhala and Tamil screenshots has not been measured.
- Faces, profile pictures, addresses, locations and other identifiers are not detected. Manual redaction is still required for them.
- Name detection is heuristic: it can miss names, and it flags capitalised phrases that are not names. Sinhala and Tamil names are found only with a label or when the user types them.
- The first use needs a connection to the MEDUSA server, about 5–7 MB for English. Suggestions do not work fully offline.
- Recognition of large images takes several seconds on mid-range phones, and memory use was not measured on physical devices.
- Sinhala and Tamil interface text for this panel is a draft pending native-speaker review.

### 10.5 Trusted Circle verification and reminders

Trusted Circle adds mutual verification between two MEDUSA accounts, and optional check-in reminders in the user's own calendar.

- **How verification works.** It is a two-step check that both people do together, in person or on a call they already trust:
  1. One person presses **Start a check** for their contact and reads out a one-time invite code (10 characters, valid for 15 minutes).
  2. The other person enters it on their own contact. Both screens then show the same six-digit comparison code, derived from the check id and a random value from each side.
  3. Each person confirms that the codes match. Only when both confirm do both contacts show **Verified with each other**. A single "Codes do not match" sets both contacts back to *Not verified* and ends the check.
- **What the server stores.** Migration `0011_contact_verification` adds the short-lived `contact_verifications` table with FORCE RLS:
  - Either participant can read or delete a check. Only the initiator can create one, and nobody can update one directly.
  - Joining and confirming go through two SECURITY DEFINER functions with a fixed search path. They are the only way to set a contact to `mutually_verified`.
  - The invite code is stored only as SHA-256. The row is deleted when the check ends. A check cannot live longer than 30 minutes (a check constraint).
- **Abuse limits.**
  - Wrong codes are counted per account. After 10 rejections in an hour, joining returns 429.
  - Unknown, used, expired and self-issued codes give the same error.
  - Changing a contact's encrypted channel resets that contact to *Not verified*.
- **What the other person learns.** Only that a MEDUSA account joined their check. Neither side sees the other's alias, email or channel. Audit events record the join, the rejection and the verification for each account, without codes.
- **Reminders.** **Check-in reminders (optional)** builds an `.ics` calendar file on the device:
  - The user picks a neutral title (*Check-in*, *Call a friend*, *Personal reminder* or their own), a time, and no repeat, daily or weekly repeat.
  - The file has a private class, a display alarm and no description, location, URL or MEDUSA name. It is always saved as `reminder.ics`.
  - MEDUSA stores and sends nothing.
  - In discreet mode the title is forced to *Reminder* and cannot be changed. If preferences cannot be loaded, the panel behaves as if discreet mode is on.

Verification on 2026-12-19:
- **API tests.** Four integration tests cover:
  - the complete start, join, compare and confirm flow
  - mismatch, cancel and reset
  - expiry, reuse, own-code and wrong-code rejection
  - the hourly limit
  - channel-change reset and forged `verification_status` updates
- **Security tests.** Two security tests cover:
  - outsiders reading, cancelling or confirming someone else's check
  - RLS visibility to non-participants
  - direct UPDATE and responder INSERT attempts by the app role
  - cross-account status updates
  - the 30-minute limit
- **Schema.** `alembic check` reported no drift. The downgrade to `0010_password_reset` and the upgrade back to head both succeeded.
- **Backend suite.** The `tests/` suite passed 131 tests with 1 skip. The merged launcher tests in `scripts/test_local_launcher.py` need Windows PowerShell; they passed 5 of 5 on the Windows host.
- **Browser tests.** Three Playwright tests cover:
  - the calendar file format, escaping, and the absence of MEDUSA, contact or location text
  - two browser contexts with two fictional accounts verifying each other, rejecting a wrong code, a mismatch clearing both, cancelling a check, and axe on the comparison step
  - the reminder download, the forced *Reminder* title in discreet mode, and the Tamil translation
  - They passed 12 of 12 on repeat.
- **Builds.** TypeScript and the production build passed.
- **Full browser run.** All 33 Playwright tests passed, including the emailed-link password reset through the file outbox.

Open limits:
- Both people need a MEDUSA account. There is no verification with someone outside MEDUSA.
- After a check ends, the server keeps no link between the two accounts. If one person later removes the contact, marks it not verified or changes its channel, the other person's badge does not change.
- The invite code is shown only once. If the page is reloaded before the other person joins, the check must be cancelled and started again.
- Progress updates by polling every three seconds while a check is open. There are no push notifications.
- Reminders exist only as a calendar file. There are no in-app or push notifications. Anyone who can see the user's calendar can still see the neutral title and time, and MEDUSA cannot remove a reminder that was already imported.
- Verification proves only that the two people compared codes. It does not prove identity, and it cannot detect a contact who is themselves unsafe.
- Sinhala and Tamil interface text for these panels is a draft pending native-speaker review.

### 10.6 Offline trilingual content

The Learning Hub and the legal and reporting directory can be saved in English, Sinhala and Tamil and read without a connection.

- **Translated directory.** The legal directory now has draft Sinhala and Tamil text for every entry's name, explanation, limitations and jurisdiction. `GET /resources` takes `language`.
  - Sources, URLs and "last checked" dates are the same in every language.
  - Organisation names in the source field stay as the organisations publish them, and the linked official pages are mostly in English.
- **One pack per language.** `GET /public-library?language=` returns a language's lessons (without answers) and directory in a single public pack, with:
  - a `content_updated` date
  - the directory check date
  - `translation_status` (`source` for English, `pending_native_review` for Sinhala and Tamil)
  - a `version` derived from the text
- **Saving.** On **Offline workspace**, **Save library for offline use** downloads all three languages and only then stores them. A failed download never leaves a mix of old and new packs.
  - The packs go into Cache Storage (`medusa-public-library-v2`) under the same-origin keys `/public-library/{en,si,ta}.json`. Each pack is validated field by field, and resources whose links are not HTTPS are dropped.
- **Service worker.** It answers those keys from the saved copy only. A missing copy is a 404, never a network request or the app shell.
  - The library cache is kept across app updates.
  - The old per-language cache (`medusa-public-reference-v1`) is deleted, so people who saved the old library need to save it again.
- **Last updated and refresh.** The panel shows when the content last changed, when it was saved on this device, and when the directory links were last checked.
  - **Check for updates** downloads again and reports whether anything changed.
  - Integrations shows the same dates per language and still removes one language or all of them.
- **Reading offline.** Learning Hub and Legal Resources fall back to the saved copy when the device is offline or the server returns a 5xx error. Both now stay available offline instead of showing "Connection required".
  - A notice says the copy is saved on the device and gives its content date.
  - Quiz answers cannot be checked offline.
  - A refused request (4xx) is still shown as an error.
- **Review marking.** Every Sinhala and Tamil view of this content shows a **Pending native-speaker review** badge with a note to check the official source. This covers the offline workspace, Learning Hub, Legal Resources and Integrations.
- **Language choice.** Legal Resources follows the interface language. Learning Hub opens in it and keeps its own lesson-language selector.

Verification on 2026-12-19:
- **API tests.** Three integration tests check that:
  - every language pack is complete and marked with the right status
  - translated directory text is in the right script while links, sources and dates are unchanged
  - versions are stable and distinct per language
  - the language filter works and unsupported languages return 400
  - packs are identical for anonymous and signed-in callers
- **Security tests.** Two security tests check that private case and contact text never enters a pack, and that the endpoint is read-only and rejects unexpected input without echoing it.
- **Browser tests.** Three Playwright tests cover:
  - validation of saved packs
  - all three languages saved through the service worker, the 404 before saving, "already up to date", reading English, Sinhala and Tamil offline with the review badge, and axe in Sinhala
  - Learning Hub and Legal Resources falling back to the saved copy offline, with quiz checking disabled, and the Tamil directory online
- **Updated tests.** The existing offline, Integrations and Learning Hub tests now use the new labels and cache keys.
- **Stability.** The new browser tests passed 12 of 12 on repeat.
- **Builds.** TypeScript and the production build passed.
- **Full suites.** The backend suite (`tests/`) passed 136 tests with 1 skip, and all 36 Playwright tests passed.

Open limits:
- Sinhala and Tamil lessons, directory entries and interface text are drafts. None has had native-speaker or legal review, and the official pages they link to are mostly in English.
- Saving is manual. A saved copy is not refreshed automatically, and nothing reminds the user when it becomes old beyond the dates shown.
- The library can be read offline only in a browser that already has the app and the saved copy. A fresh offline launch can show the offline workspace, but not signed-in pages.
- Quiz answers are checked by the server, so lessons are read-only offline and progress is not recorded.
- The `content_updated` date is set by hand when the text changes. The `version` hash detects changes even if someone forgets to update it.
- Cache Storage can be cleared by the browser under storage pressure. A saved library proves only that this text was saved, and it does not replace checking current official guidance.

### 10.7 Detection accuracy

The local rule engine (`ai-engine/medusa_ai/rules.py`) is now `harassment-rules-2.0`.
- **Quoted and fictional speech.**
  - A threat inside quotation marks is ignored when the sentence frames it as a film, teledrama, song, game, script or rehearsal line, in any of the supported languages.
  - Weaker cues such as "said" or "wrote" suppress only the quoted span, so "he said 'I will kill you'" followed by an unquoted threat still matches.
  - Apostrophes inside words are not treated as quotes.
- **Indirect threats.** Phrases such as "better watch your back", "you'll regret this" and "something might happen to your family", with Sinhala, Tamil and Romanized equivalents.
  - Negated forms ("I would never hurt you") are excluded.
  - Delivery, sports, game and joke contexts are excluded.
  - Warnings about a third party are excluded.
- **Multilingual and mixed text.**
  - Vocabulary for Sinhala, Tamil, Singlish, Tanglish and mixed-script text.
  - Invisible formatting characters are stripped.
  - Word-start checks stop Sinhala and Tamil verbs from matching inside longer words (for example ගහනවා inside කෑගහනවා, "shout") and stop ஆனால் ("but") from matching as a condition.
- **Category logic.**
  - A conditional threat to share private material is labelled blackmail and coercion.
  - Personal-information disclosure is a threat.
  - An insult needs a target in the same sentence.
  - Every finding still quotes an exact span of the minimized text.
- **Evaluation.**
  - `ai-engine/evaluation/evaluate.py` now reports label and message metrics per language group and checks them against the targets.
  - It verifies the frozen set's hash before running, and its `--summary` flag hides individual errors.
  - New sets: a 96-item dev set (for tuning) and a 144-item frozen set (6 groups × 12 harmful + 12 benign). Both are fictional.

Results (details in `ai-engine/evaluation/README.md`):

| Dataset | Precision | Recall | Benign flagged |
| --- | ---: | ---: | ---: |
| Rules 1.0 on frozen v2 | .429 | .032 | 4 of 72 |
| Dev v2 (tuning) | .985 | 1.000 | 0 of 48 |
| Frozen v2 (not independent) | 1.000 | 1.000 | 0 of 72 |
| Phase 9 challenge (not tuned on) | .857 | .706 | 0 of 12 |
| v1 regression | .857 | 1.000 | 0 of 13 |

Verification on 2026-12-19:
- **Integration tests.** `tests/integration/test_detection_rules_v2.py` checks:
  - 17 behaviour cases written as new sentences (not taken from any dataset)
  - the dev-set targets
  - the frozen set's balance and its separation from the dev set
  - that a modified frozen file is refused
- **Security tests.** `tests/security/test_detection_rules_robustness.py` checks:
  - seven hostile inputs (long, repetitive, nested-quote and mixed-script), each classified in under 1.5 s
  - that finding quotes are exact substrings and never contain the masked phone number or email
- **Browser test.** `frontend/e2e/detection-rules.spec.ts` checks that, on AI Detection:
  - an indirect threat is highlighted
  - a quoted teledrama line is not flagged
  - Romanized Sinhala blackmail is labelled blackmail and coercion
- **Full suites.** The backend suite (`tests/`) passed 163 tests with 1 skip, and all 37 Playwright tests passed.

Open limits:
- The recall target is not met on the only data the rules were not written alongside. On the Phase 9 challenge set recall is .706. English found 0 of 3 labels and Tanglish 1 of 3, because those threats use no cue words the rules know.
- The frozen v2 set is not independent. The same author wrote it, the dev set and the rules in one session, so its perfect score is an upper bound, not an estimate of real-world accuracy.
- No native speaker has written or checked any Sinhala, Tamil or Romanized item or rule. Romanized spelling varies far more than the sets cover.
- Labelling conventions differ between sets. Rules 2.0 add coercion to conditional threats, while v1 and part of the challenge set label only blackmail or threat; that difference causes every remaining false positive.
- The rules are lexical. A real threat phrased as a game, film or joke reference can be suppressed, and threats spread across several messages are not linked.
- A blind set written and labelled by people who have not seen the rules is needed before any accuracy claim.

### 10.8 Production hardening

- **Shared rate limiter.** `backend/app/core/rate_limit.py` replaces the per-process limit tables in authentication and the companion.
  - With `RATE_LIMIT_BACKEND=redis`, every worker shares one sliding window, run as an atomic Redis script on Redis's clock.
  - Keys are HMAC digests, never raw addresses or session ids.
  - If Redis is unreachable, workers fall back to their own memory limits and log one generic line.
  - The settings refuse more than one worker without Redis, an unauthenticated Redis outside development, or a missing key secret.
- **Audit events.** `backend/app/services/audit.py` writes `audit_events` in the same transaction as these actions:
  - sign-in success and failure, registration, logout and session revocation
  - account, case, incident, evidence and report deletion, and report export
  - consent grant and revoke
  - Trusted Circle add and remove
  - integration switches and external AI requests

  Metadata passes an allowlist and other fields are dropped and counted. No email, token, address, device label, title or user text is stored.
- **Log redaction.** A redacting filter covers the API's log handlers. Configuration errors no longer echo environment values.
- **JWT keys from files.** `JWT_PRIVATE_KEY_FILE` and `JWT_PUBLIC_KEY_FILE` let EdDSA keys come from Docker secrets.
- **HTTPS deployment.**
  - `deploy/Caddyfile` and `deploy/proxy.Dockerfile` serve the built PWA and proxy the API behind automatic HTTPS, with security headers and correct caching. Missing files return 404, never the app shell, and there is no access log.
  - `deploy/compose.production.yml` adds Redis and the proxy under the `production` profile. It runs the API with several workers that trust forwarding headers only from the proxy, and keeps the database and Redis on an internal network.
  - `deploy/production.env.example` lists every setting.
  - Everything is documented in `docs/deployment-plan.md`.

Verification on 2026-12-19:
- **Limiter tests.** `tests/security/test_rate_limit_shared.py` (11 tests) covers:
  - memory window and bounds
  - digest keys
  - unsafe settings refused, and errors that do not echo secrets
  - key files
  - Redis outage fallback with a clean log
  - against a real Redis: two workers sharing one budget with only digests stored, and 40 concurrent requests across 4 clients allowing exactly 10

  The two Redis tests run when `MEDUSA_TEST_REDIS_URL` is set and skip otherwise.
- **Audit tests.** `tests/security/test_audit_events.py` (6 tests) covers:
  - metadata allowlisting
  - unregistered events refused
  - log scrubbing
  - the full action flow writing the expected events with no personal values
  - anonymous rows for unknown-account sign-in and account deletion
  - RLS: a user sees only their own rows and cannot write rows naming another account
- **Updated tests.** Existing rate-limit tests in the phase-one, password-reset and companion suites now patch the shared limiter. The Trusted Circle audit test now ignores the new add and remove events.
- **Live production stack.** The overlay ran locally with a test certificate:
  - all services healthy, and only the proxy published
  - headers, redirect, host check and 404 behaviour confirmed
  - forged `X-Forwarded-For` headers did not bypass the shared login limit across two workers
  - Redis held only a digest, and logs held no addresses
  - limiting continued during a Redis outage
- **Browser test.** `frontend/e2e/production.spec.ts` (2 tests) passed 8 of 8 runs against that stack. It skips without `MEDUSA_E2E_PRODUCTION_URL`.
- **Full suites.** The backend suite (`tests/`) passed 180 tests with 1 skip. In the browser suite 37 tests passed and the 2 production tests skipped as designed.

Open limits:
- **Not on a public host.** The deployment has not run on a public host with a real certificate, and there is no CI, backup automation, monitoring or alerting.
- **Unpinned images.** Image tags are not pinned to digests.
- **Per-worker limits remain.**
  - AI analysis and image screening concurrency slots are still per worker.
  - During a Redis outage the authentication limits are per worker.
  - Restarting Redis clears all counters.
- **Request order.** Malformed requests are rejected by validation before the rate limiter runs. They are cheap, but are not counted.
- **Audit retention.** There is no retention period, export or review screen for audit events, and failed sign-ins are recorded without alerting.
- **Single host.** Several hosts need shared PostgreSQL and Redis and a load balancer, which this configuration does not include.
