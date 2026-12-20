# MEDUSA — Versioned REST API Contract

**Base Path:** `/api/v1`  
**Framework:** FastAPI + Pydantic v2 (OpenAPI 3.1 at `/api/v1/openapi.json` / Swagger UI at `/api/v1/docs` in development)

**Content-Type:** `application/json` (UTF-8)  
**Authorization:** Short-lived Bearer JWT Access Token (`Authorization: Bearer <token>`) + `HttpOnly; Secure; SameSite=Lax` Refresh Cookie

---

The implemented API covers health, authentication, user settings, cases, incidents, consent, evidence metadata and incident links, harassment analysis, and the attack-chain graph. Dossiers remain planned.

## 1. Cross-Cutting Standards

### 1.1 Standard Error Envelope
All `4xx`/`5xx` errors return a uniform Pydantic error envelope without stack traces, database errors, or sensitive inputs:

```json
{
  "error": {
    "code": "CONSENT_REQUIRED",
    "message": "Explicit opt-in consent is required before running AI analysis.",
    "details": [
      { "field": "consent_receipt_id", "issue": "missing_or_revoked" }
    ],
    "request_id": "req_01J...",
    "timestamp": "2026-12-04T14:30:00Z"
  }
}
```

### 1.2 Standard Error Codes
| HTTP | Code | Meaning |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` | Pydantic schema or domain constraint failure |
| `401` | `UNAUTHORIZED` | Missing, expired, or invalid JWT access token / refresh cookie |
| `403` | `FORBIDDEN` | Resource exists or action is disallowed for current owner/role |
| `403` | `CONSENT_REQUIRED` | Required `ConsentReceipt` missing or revoked |
| `404` | `NOT_FOUND` | Resource not found (also used for non-owned UUIDs to prevent enumeration) |
| `409` | `CONFLICT` | Duplicate email, duplicate case code, or invalid state transition |
| `413` | `PAYLOAD_TOO_LARGE` | Input excerpt or metadata payload exceeds strict size cap |
| `422` | `AI_VALIDATION_REJECTED` | LangGraph validator rejected unsafe/unsupported model output |
| `429` | `RATE_LIMITED` | Rate limit exceeded (`Retry-After` header set) |
| `503` | `AI_PROVIDER_UNAVAILABLE` | External LLM unavailable; client continues offline/local workflows |

### 1.3 Pagination Convention
Phase 1 lists use bounded limit/offset pagination (`limit` default `20`, max `100`). Send the decimal `next_cursor` as the next request's `cursor` parameter.

```json
{
  "items": [],
  "pagination": {
    "limit": 20,
    "next_cursor": "20",
    "has_more": false
  }
}
```

### 1.4 Ownership & Authorization Rule
Every `/cases/{case_id}/...`, `/evidence/...`, `/relationships/...`, `/ai-runs/...`, `/reports/...`, `/trusted-contacts/...`, and `/notifications/...` endpoint enforces:
1. Valid authenticated `current_user`.
2. Repository-level filter `owner_user_id == current_user.id`.
3. PostgreSQL session variable `app.current_user_id = current_user.id` enforcing RLS.

---

## 2. Endpoint Specifications

### 2.1 Health & System (`/health`)
| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Public | Readiness returns 200 for the expected schema under the restricted role, or 503 with `DATABASE_NOT_READY`. |

### 2.2 Authentication (`/auth`)
| Method | Endpoint | Auth | Rate Limit | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` | Public | 5/min/IP | Register pseudonymous user + default profile & preferences |
| `POST` | `/api/v1/auth/login` | Public | 10/min/IP | Verify Argon2id password, issue 15-min JWT + rotate `HttpOnly` refresh cookie |
| `POST` | `/api/v1/auth/refresh` | Refresh Cookie + CSRF Header | 20/min/IP | Rotate opaque refresh token; revokes entire token family on reuse |
| `POST` | `/api/v1/auth/logout` | Bearer + Refresh Cookie | 20/min | Revoke active `auth_sessions` row and clear cookie |
| `GET` | `/api/v1/auth/sessions` | Bearer | 30/min | List active sessions (`device_label`, `created_at`, `expires_at`) |
| `DELETE` | `/api/v1/auth/sessions/{session_id}` | Bearer | 20/min | Revoke a specific session |
| `POST` | `/api/v1/auth/password-reset/request` | Public + CSRF Header | 5/min/IP, 3/hour/account | Email a single-use reset link if the account exists; same 202 response either way |
| `POST` | `/api/v1/auth/password-reset/confirm` | Public + CSRF Header | 10/min/IP | Set a new password with a reset token; revokes every session |

Registration signs in the account on success. Login errors for an unknown user and an incorrect password use the same 401 response. Duplicate registration uses a generic 409 as specified here, which can still reveal registration status through the HTTP status.

Registration, login, refresh, and logout require an exact allowed browser `Origin` and `X-MEDUSA-CSRF: 1`. The refresh cookie is host-only, `HttpOnly`, `SameSite=Lax`, scoped to `/api/v1/auth`, and marked `Secure` outside loopback HTTP development. Use same-site deployment origins. Access tokens are bound to an active session, and rotation invalidates the previous access token. Session revocation invalidates the refresh family.

**Password reset.** Both endpoints require the allowed `Origin` and `X-MEDUSA-CSRF: 1`.

- **Request.** `request` takes `{"email", "language": "en"|"si"|"ta"}`. With email delivery configured, it returns `202` with status `accepted` and a neutral message asking the user to check their inbox and spam folder, regardless of account existence or the per-account hourly cap. Console and file providers return the same neutral development-mode message for every account and explain that no email is sent. A disabled provider returns `503 RESET_UNAVAILABLE` before looking up the account.
- **Token.** The token is 256 bits from `secrets.token_urlsafe(32)` and is sent only in the email link `{PUBLIC_APP_URL}/reset-password#token=…`. It sits in the fragment, so it never reaches server logs or `Referer`. The page removes it from the address bar as soon as it is read. Only its SHA-256 digest is stored, in `password_reset_tokens`.
- **Lifetime.** A token expires after `PASSWORD_RESET_TTL_MINUTES` (default 30). The database constraint caps this at 60. A newer request supersedes older unused tokens.
- **Confirm.** `confirm` takes `{"token", "password"}`. The password follows the registration policy of 12–128 characters, not a common phrase. On success it returns 204, clears the refresh cookie, marks the token used and revokes every session of the account.
- **Failure.** An unknown, used, superseded or expired token returns `400 RESET_LINK_INVALID`.
- **Database access.** `medusa_app` can only `SELECT` its own token rows under RLS. Issuing and consuming happen in the SECURITY DEFINER functions `medusa_password_reset_issue` and `medusa_password_reset_consume` (migration `0010`), which also write `auth.password_reset_requested` and `auth.password_reset_completed` audit events.
- **Delivery.** The email is sent after the response through the configured mail provider, so delivery time is not visible to the caller.
- **Vault.** A password reset does not touch the Evidence Vault. Its passphrase never leaves the device.

**`POST /api/v1/auth/register` Request & Response:**
```json
// Request
{
  "email": "amara.demo@example.org",
  "password": "StrongPassphrase!2026",
  "display_alias": "Amara",
  "language": "en"
}

// 201 Created
{
  "user": {
    "id": "b6d9f1a0-7f4e-4b3a-9c52-2e819a21f104",
    "display_alias": "Amara",
    "avatar_initials": "AM"
  },
  "access_token": "eyJhbGciOiJSUzI1NiIs...",
  "token_type": "bearer",
  "expires_in": 900
}
```

### 2.3 Users & Preferences (`/users/me`)
| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/users/me` | Bearer | Get pseudonymous profile + preferences |
| `PATCH` | `/api/v1/users/me/profile` | Bearer | Update `display_alias`, `avatar_initials`, optional `district_code` |
| `GET` | `/api/v1/users/me/preferences` | Bearer | Fetch synced `language`, `theme`, `discreet_mode`, `sensitive_notifications_enabled`, `quick_exit_url` |
| `PATCH` | `/api/v1/users/me/preferences` | Bearer | Persist theme/language/discreet settings |
| `DELETE` | `/api/v1/users/me` | Bearer + Password Re-verify | Hard delete user account and cascade all server metadata |

Account deletion takes `{"password":"…"}` as JSON and returns 204 on success.

The dashboard also supports `POST /api/v1/incidents/quick-record` for an authenticated account. Send a short `title` (1–160 characters), optional owned `case_id`, and optional `incident_type` (defaults to `other`), platform and incident fields. Without a case ID, the endpoint creates a device-only case with the same title and the incident in one transaction. It returns `201` with the case and incident records. Other users' cases return `404`.

### 2.4 Consent Management (`/consent`)
| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/consent` | Bearer | List user's consent receipts across scopes |
| `POST` | `/api/v1/consent` | Bearer | Record explicit opt-in consent receipt for a specific `scope` and optional `case_id` |
| `POST` | `/api/v1/consent/{receipt_id}/revoke` | Bearer | Immediately revoke consent (`revoked_at = now()`) |

**`POST /api/v1/consent` Request:**
```json
{
  "case_id": "3c7b4a21-...",
  "scope": "ai_text_analysis",
  "purpose": "Analyze pasted message excerpt in Sinhala/English to identify harassment spans.",
  "provider_disclosed": "gemini",
  "granted": true,
  "policy_version": "2026-12-v1"
}
```

### 2.5 Cases (`/cases`)
| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/cases` | Bearer | List user's cases (`status` filter, paginated) |
| `POST` | `/api/v1/cases` | Bearer | Create a new case (`title`, `storage_mode`) |
| `GET` | `/api/v1/cases/{case_id}` | Bearer (Owner) | Get case details and summary counts (for Dashboard cards) |
| `PATCH` | `/api/v1/cases/{case_id}` | Bearer (Owner) | Update `title`, `status`, `storage_mode`, or `safety_plan_progress` |
| `DELETE` | `/api/v1/cases/{case_id}` | Bearer (Owner) + Confirm | Permanently delete case and all cascaded metadata |

Case deletion takes `{"confirmation":"delete"}` as JSON. Phase 1 persists case and incident metadata on the server. The storage mode represents the evidence storage choice.

### 2.6 Incidents (`/cases/{case_id}/incidents` and `/incidents`)
| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/cases/{case_id}/incidents` | Bearer (Owner) | Paginated incident timeline ordered by `occurred_at` |
| `POST` | `/api/v1/cases/{case_id}/incidents` | Bearer (Owner) | Create incident (`incident_type`, `platform`, `title`, optional `user_notes_ciphertext`, `occurred_at`, `timestamp_source`) |
| `GET` | `/api/v1/cases/{case_id}/incidents/{incident_id}` | Bearer (Owner) | Read an individual incident |
| `PATCH` | `/api/v1/cases/{case_id}/incidents/{incident_id}` | Bearer (Owner) | Edit incident metadata or `review_status` |
| `DELETE` | `/api/v1/cases/{case_id}/incidents/{incident_id}` | Bearer (Owner) | Delete incident and linked edges |
| `POST` | `/api/v1/cases/{case_id}/incidents/{incident_id}/evidence/{evidence_id}` | Bearer (Owner) | Attach an `evidence_metadata` item to an incident (`incident_evidence_links`) |
| `DELETE` | `/api/v1/cases/{case_id}/incidents/{incident_id}/evidence/{evidence_id}` | Bearer (Owner) | Detach evidence metadata from an incident without deleting the item |
| `GET` | `/api/v1/cases/{case_id}/incidents/{incident_id}/evidence` | Bearer (Owner) | List linked evidence metadata |
| `GET` | `/api/v1/incidents` | Bearer (Owner) | Cross-case Incident Log (see below) |

`GET /api/v1/incidents` returns the caller's incidents across all of their cases in chronological order. The timeline time is `occurred_at`, or `created_at` when no date was recorded (`dated: false`). Optional filters: `search` (up to 120 characters, literal case-insensitive title, case title or platform), `case_id`, `incident_type`, `review_status` (`open`, `reviewed`, `included_in_report`), `occurred_from` and `occurred_to` (timezone-aware ISO 8601, inclusive, applied to the timeline time), and `order` (`newest` default, or `oldest`). Standard `limit`/`cursor` pagination applies. Each item adds `case_title`, `case_code`, `timeline_at`, `linked_evidence` (count of synced `incident_evidence_links`) and `relationships.{confirmed,suggested}` (active attack-chain edges touching the incident). The response also lists the caller's distinct `incident_types` for filter menus. A `case_id` the caller does not own returns 404, not an empty list. An inverted date range or an invalid filter returns 400 without echoing the value. Local vault links are never sent to the server, so the count only covers synced metadata.

### 2.7 Evidence Metadata (`/cases/{case_id}/evidence`)
> **Strict Rule:** This API accepts **cryptographic hashes and encrypted vault metadata only** — never unencrypted raw evidence files.

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/cases/{case_id}/evidence` | Bearer (Owner) | Filterable (`modality`, search) list of `evidence_metadata` records |
| `GET` | `/api/v1/cases/{case_id}/evidence/{evidence_id}` | Bearer (Owner) | Get metadata and linked incident IDs |
| `POST` | `/api/v1/cases/{case_id}/evidence` | Bearer (Owner) + Consent (`metadata_sync`) | Register client-encrypted evidence metadata (`sha256_hash`, `mime_type`, `byte_size`, `encryption_iv_b64`, `local_vault_key_ref`, `exif_stripped`) |
| `POST` | `/api/v1/cases/{case_id}/evidence/{evidence_id}/verify` | Bearer (Owner) | Compare device-recomputed SHA-256 against stored digest to detect tampering |
| `DELETE` | `/api/v1/cases/{case_id}/evidence/{evidence_id}` | Bearer (Owner) | Remove metadata record |

The JSON create request accepts an optional client-generated `id` for safe retries, a UUID `local_vault_key_ref` that identifies the local item, and a 12-byte base64 nonce. The reference cannot decrypt evidence. New records accept PNG, JPEG, UTF-8 text, and PDF metadata up to 20 MiB. The original hash describes the original bytes. Raw files, plaintext titles and descriptions, and decryption keys are outside this API. Server search matches the evidence code or digest.

Creating metadata and attaching it to an incident require active `metadata_sync` consent and a case with sync enabled. Both sides of an incident link must have the same owner and case. Verification takes `{"sha256_hash":"…"}` and returns `{"matches":true}` or `{"matches":false}`. Deletion removes server metadata and its incident links. The encrypted local original remains until the vault removes it.

### 2.8 Attack Chain, Graph, and In-App Safety Alerts

All endpoints below are under `/api/v1/cases/{case_id}` and require a bearer token and ownership.

| Method | Suffix | Purpose |
| --- | --- | --- |
| GET | `/graph` | Get ordered-source incident records, identifier observations, evidence references, reviewed findings, edges and concerns |
| POST | `/attack-chain` | Run the deterministic graph workflow and save new suggestions and the latest snapshot |
| GET | `/attack-chain` | Read the latest run metadata and current concerns |
| GET, POST | `/entities` | List pseudonymous observations or attach a user-supplied identifier to a case incident |
| DELETE | `/entities/{entity_id}` | Remove an observation |
| GET, POST | `/relationships` | List active edges or create an explicit manual relationship |
| PATCH, DELETE | `/relationships/{id}` | Confirm, reject, edit the description, or remove an edge |
| GET | `/concerns` | List recorded concerns and supporting references |
| PATCH | `/concerns/{id}` | Confirm, correct or dismiss a concern |
| GET | `/safety-alerts` | List neutral in-app alert titles and review states |
| PATCH | `/safety-alerts/{id}` | Mark reviewed, acknowledge or dismiss |

Add an identifier with `incident_id`, `entity_type`, `identifier`, and optional `platform`. Handle and account ID matching requires a platform. The API stores a case-scoped digest and a neutral observation label. It omits raw values and digests from graph responses.

Create a manual edge with `source_incident_id`, `target_incident_id`, and `explanation`. Use `confirmation_state` and/or `explanation` for editing. The engine deduplicates unordered incident pairs and preserves manual, confirmed, rejected and removed edges when rerun. A deliberate manual action can restore a removed pair. Case analysis is synchronous and bounded. At most 200 incidents are considered; each execution adds at most 400 suggestions. Oversized case queries return 413.

Concern review accepts `status` and an optional `correction` for the corrected state. Alert review accepts `{"status":"acknowledged"}` or the reviewed and dismissed states. Alerts stay in the case workspace. These endpoints do not deliver notifications outside the app.

### 2.9 Harassment Analysis Runs

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/v1/analysis/providers` | Discover the optional configured provider and whether the account has opted in (`external_enabled`) |
| POST | `/api/v1/analysis/quick-check` | Check an approved excerpt with local rules without saving a case or analysis result |
| GET | `/api/v1/cases/{case_id}/ai-runs` | List the owner's harassment analysis runs with pagination |
| POST | `/api/v1/cases/{case_id}/ai-runs/preview` | Return the exact minimized text, provider, model, purpose and digest without sending externally |
| POST | `/api/v1/cases/{case_id}/ai-runs` | Start bounded analysis for an approved excerpt |
| GET | `/api/v1/cases/{case_id}/ai-runs/{run_id}` | Retrieve status and stored findings |
| POST | `/api/v1/cases/{case_id}/ai-runs/{run_id}/cancel` | Cancel a pending or running result |
| PATCH | `/api/v1/cases/{case_id}/ai-runs/{run_id}/review` | Save one accept, edit or reject decision per suggestion |

All routes require bearer authentication. Case routes also require ownership. A run takes `approved_excerpt` (1 to 4,000 characters), `consent_receipt_id`, optional `incident_id`, `input_language` (auto, en, si, ta, singlish, tanglish, mixed, unknown), `workflow_name` (harassment_detection), and `provider` (local_rules by default, optional openai). External requests require the account-level opt-in (see Integrations), the returned `preview_digest` and a matching, active, case-specific consent receipt. Without the opt-in, preview and run return 403 `EXTERNAL_AI_DISABLED`. The server rechecks consent and the opt-in immediately before dispatch. An already transmitted request cannot be recalled by cancellation or revocation.

Quick checks use the same bounded local workflow and accept `approved_excerpt`, optional `input_language`, and an active account-owned, case-less `ai_text_analysis` consent receipt for `local_rules` under `quick-check-v1`. That receipt cannot authorize a case-saving run. They return the immediate result without creating an analysis run. Only the consent receipt persists. They require authentication, reject external providers, and limit each account to 15 requests per minute.

POST runs synchronously within a bounded window and returns `run_id`, status, requested provider and version, findings with actual source, review state, and timestamps. Supporting excerpts appear in the immediate response only, after minimization. Stored findings preserve categories, explanations and offsets without storing the message or quoted spans. Use `{"decisions":[{"category":"threats","status":"edited","replacement_category":"coercion"}]}` for a correction. The optional classifier can fail safely back to local rules. No numerical threat scores are returned.

Set `incident_id` to associate a reviewed run with an incident for graph analysis. Report drafting remains planned.

### 2.9a Integrations (`/integrations`)

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/v1/integrations` | Owner-scoped status of optional integrations |
| PUT | `/api/v1/integrations/external-ai` | `{"enabled": true\|false}` — opt in to or out of external text analysis |
| POST | `/api/v1/integrations/metadata-sync/disable` | `{"case_id": "…"}` for one case, or `{}` for every case |

The status response has two parts. `external_ai` holds `available`, which is true when the server has a provider configured, plus `provider`, `model`, `enabled` and the active OpenAI consent receipts. `metadata_sync.cases` lists every owned case with `storage_mode`, `enabled`, `consent_granted_at` and `synced_references`. Case-specific and account-wide receipts both count, matching the evidence API.

The opt-in is an active account-level consent receipt (`scope=ai_text_analysis`, `provider_disclosed=openai`, `case_id=null`, `policy_version=external-ai-v1`). It appears in `GET /consent` and can be withdrawn there. Turning it on returns 409 `INTEGRATION_UNAVAILABLE` when no provider is configured, and does not send anything. Turning it off revokes the opt-in and every OpenAI case consent in one transaction, which also fails any pending dispatch check. Local-rules and image consents are unaffected.

Disabling metadata sync sets the selected cases to `device_only` and revokes the matching metadata sync receipts in one transaction. Disabling a single case revokes only that case's receipts. Disabling all cases also revokes account-wide receipts. Existing synced references stay until removed from the vault or the case is deleted. A case the caller does not own returns 404. Turning sync on reuses the existing consent and case endpoints.

The offline public library is device-only Cache Storage (`medusa-public-library-v2`, keys `/public-library/{en,si,ta}.json`) and has no server state. There are no integrations that contact platforms, police or emergency services.

### 2.10 Reports & Dossier Preparation (`/cases/{case_id}/reports`)
| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/cases/{case_id}/reports` | Bearer (Owner) | List drafted/exported report manifests |
| `POST` | `/api/v1/cases/{case_id}/reports` | Bearer (Owner) | Create draft report with user-selected incidents & evidence IDs |
| `PATCH` | `/api/v1/cases/{case_id}/reports/{report_id}` | Bearer (Owner) | Update selections, mark `limitations_acknowledged: true`, set `status: user_reviewed` |
| `POST` | `/api/v1/cases/{case_id}/reports/{report_id}/export` | Bearer (Owner) | Generate exportable dossier + SHA-256 manifest (user downloads and submits manually; never auto-sent) |

### 2.11 Trusted Circle, Notifications & Educational Resources
| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET/POST/PATCH/DELETE` | `/api/v1/trusted-contacts` | Bearer (Owner) | Manage encrypted contact aliases & mutual verification status |
| `GET` | `/api/v1/notifications` | Bearer (Owner) | List neutral job/vault alerts |
| `PATCH` | `/api/v1/notifications/{id}/read` | Bearer (Owner) | Mark notification read |
| `GET` | `/api/v1/resources` | Public | Fetch trilingual (`en`/`si`/`ta`) Cyber Safety Academy lessons, Sri Lanka helplines, and verified legal directory |

## Phase 5 reporting and recovery endpoints

All private endpoints use the authenticated owner and existing PostgreSQL RLS. Case endpoints below are relative to /api/v1/cases/{case_id}. Report and contact lists use the standard pagination contract.

| Method and path | Contract |
| --- | --- |
| GET, POST /reports | List or create a report selection. POST accepts template, incident_ids, evidence_ids, include_titles, include_findings and include_relationships. |
| GET, PATCH, DELETE /reports/{report_id} | Read, replace the selection, or delete. Replacing a selection clears the previous review and export digest. |
| GET /reports/{report_id}/draft | Returns draft and snapshot_digest calculated over the factual draft excluding its generation time. |
| POST /reports/{report_id}/review | Accepts snapshot_digest and limitations_acknowledged=true. Case records are recalculated before accepting. |
| POST /reports/{report_id}/export | Also accepts manifest_sha256 for the exact browser-generated JSON manifest. Requires review of the current snapshot. The manifest and exported file are never sent. |
| GET, PATCH /recovery | Read or replace checklist, next_step and optional timezone-aware reminder_at. |
| GET, POST /api/v1/trusted-contacts | List or create an owner contact with alias, optional v1 encrypted channel and share_scope.case_summary. |
| PATCH, DELETE /api/v1/trusted-contacts/{contact_id} | Replace or remove a contact. MEDUSA sends nothing to the contact. Changing the encrypted channel resets `verification_status` to `pending`. `verification_status` cannot be set directly. |
| POST /api/v1/trusted-contacts/{contact_id}/verification | Phase 10. Starts a mutual check for an owned contact and replaces any open check for it. Returns 201 with the view below plus `invite_code` (`XXXXX-XXXXX`, 10 characters from an alphabet without look-alike characters). The code is returned only in this response, is stored only as SHA-256, works once and expires after 15 minutes. |
| GET /api/v1/trusted-contacts/{contact_id}/verification | Returns `state` (`none`, `waiting_for_join`, `compare`, `waiting_for_other`), `role` (`initiator` or `responder`), `expires_at`, `comparison_code` (six digits shown as `123 456`, only in `compare`) and `verification_status`. |
| DELETE /api/v1/trusted-contacts/{contact_id}/verification | Cancels the caller's open check for that contact. 204. |
| POST /api/v1/trusted-contacts/{contact_id}/verification/join | Body `{code}`. Case, spaces and dashes are ignored. Links the caller's own contact to the other person's open check. 400 `VERIFICATION_CODE_INVALID` for unknown, used, expired or own codes, with no difference between them. 429 `RATE_LIMITED` after 10 rejected codes per account per hour. |
| POST /api/v1/trusted-contacts/{contact_id}/verification/confirm | Body `{matches}`. Returns `{result}`: `waiting`, `verified` or `mismatch`. When both people confirm a match, both contacts become `mutually_verified`. A mismatch sets both to `pending`. Either way the check is deleted. 409 `VERIFICATION_NOT_READY` when there is nothing to confirm. |
| POST /api/v1/trusted-contacts/{contact_id}/verification/reset | Sets the caller's own contact back to `pending`. The other person's record is not changed. |
| GET /api/v1/resources | Public curated registry. Optional kind filter is support, reporting, law or platform. Optional `language` is `en` (default), `si` or `ta`. Each entry has source, URL, jurisdiction, verification status and date, explanation, limitations, `language` and `translation_status` (`source` or `pending_native_review`). Translation changes only name, explanation, limitations and jurisdiction. Sources, URLs and check dates are the same in every language. |
| GET /api/v1/public-library?language=en\|si\|ta | Phase 10.6. Public, unauthenticated pack for the opt-in offline library. Returns `format` (`medusa-public-library/1`), `language`, `version` (16 hex characters derived from the text, so it changes only when the text does), `academy_version`, `content_updated` (date the library text last changed), `directory_verified`, `translation_status`, `lessons` (public fields and questions without answers) and `resources` (as above). Sent `no-store` like every API response. Other methods return 405 and other languages return 400. |

Reports accept 1–50 incidents and up to 50 unique synced evidence references from the same case. Missing or foreign selections are rejected. Deleted or changed data in a previously generated snapshot returns 409 during review or export. The export timestamp records the browser's manifest receipt, independently of whether the user saves a PDF in the print dialog. It does not represent external submission. The hash is over the manifest rather than the resulting PDF bytes.

## Phase 6 advanced detection

All routes require authentication. The case routes are relative to /api/v1/cases/{case_id}/advanced-detection.

| Method and path | Contract |
| --- | --- |
| GET /api/v1/advanced-detection/image-model | Returns configured file availability and model version. Checksum and runtime verification happen before inference. |
| POST /profile | Supply consent_receipt_id, approved=true and optional profile/reference text, HTTPS or HTTP reference URL, and user-reported indicators. The optional similar_image flag is a browser-computed or caller-supplied observation; the server does not receive or verify the comparison images. |
| POST /conversation | Supply consent_receipt_id, approved=true, language and 2–32 ordered messages with speaker A or B and up to 500 characters per message. Language can be en, si, ta, singlish, tanglish or mixed. |
| POST /image?consent_receipt_id=UUID&approved=yes | Send raw still PNG or JPEG, up to 5 MiB and 12 megapixels, as the request body. Requires the case's ai_image_screening receipt for medusa_cpu_image. |
| POST /reviews | Supply preview review_token, incident_id and one decision per returned category. Decisions accept, reject, or correct a category from the workflow catalog. The token expires after 15 minutes and binds the original categories to the owner, case, consent receipt and model version. |
| DELETE /reviews/{review_id} | Delete an owner-scoped saved review. |

Profile and conversation previews require ai_text_analysis consent for medusa_pattern_rules. Preview responses include workflow, provider, model_version, findings and a short-lived review token. Findings include a category, explanation and optional one-based message positions. Only reviewed category metadata is saved. Missing or mismatched consent fails before processing. Missing or invalid model weights return an unavailable response. No content is fetched from profile URLs.

## Phase 7 prevention APIs

All routes below are relative to /api/v1, authenticated, owner scoped and returned with no-store.

| Route | Contract |
| --- | --- |
| GET /prevention/audit | Return checklist, saved action states and official source guides with check dates. |
| PATCH /prevention/audit | Replace actions with supported identifiers mapped to reviewed, concern or done. Omit an action to reset it. |
| GET, PATCH /prevention/assessment | Read or replace approved category counts. PATCH accepts counts and approved=true. Detected values and images are rejected by the request schema. |
| GET /academy/lessons?language=en | List the versioned curriculum in en, si or ta, with questions and translation-review status. |
| GET /academy/progress | Return current user's progress by lesson slug. |
| POST /academy/lessons/{slug}/quiz?language=en | Submit two zero-based choice indices. Returns score, explanations and progress. Two correct answers mark the lesson complete. Later retries preserve the best score for the same curriculum version. |
| GET, POST /cases/{case_id}/exposure | List or add manually known exposure records. POST accepts url, location_label, optional evidence_id, reporting_status, removal_status and approved=true. |
| PATCH, DELETE /cases/{case_id}/exposure/{record_id} | Replace or remove a saved record. PATCH requires the same fields as POST. Missing evidence remains identifiable as unavailable on read and can be cleared. |
| GET /dashboard | Read owner-specific case, incident, synced reference, accepted or corrected finding, pending relationship, saved concern and completion counts. |

Exposure URLs accept HTTP and HTTPS. Login credentials and common credential query parameters are rejected. The URL is rendered as text and never fetched or automatically sent to the report workspace.

## Phase 8 public downloads and offline draft synchronization

- GET /api/v1/academy/public-lessons?language=en exposes only public reading material and answer-free questions. Quiz scoring remains authenticated. Since Phase 10.6 the offline library downloads GET /api/v1/public-library for all three languages instead. The frontend validates and stores selected public fields only.
- GET /api/v1/cases/{case_id}/recovery-draft returns baseline and plan using the current authenticated case owner.
- PATCH /api/v1/cases/{case_id}/recovery-draft accepts baseline, checklist and next_step. It applies the change under a case row lock and leaves reminder_at unchanged. An already-applied change returns the current snapshot without reapplying it. An outdated baseline with different content returns 409 RECOVERY_CONFLICT.
- Every other private API keeps its existing authentication and connectivity requirements. There is no background sync queue or automatic original-evidence upload.

## Platform companion

The authenticated companion endpoints explain platform usage without accessing case, incident or evidence records. They inherit the API's no-store response headers. Chat content is not persisted by MEDUSA.

- `GET /api/v1/companion/status`: returns whether optional external AI is configured, the disclosed provider/model and whether history is stored (`false`). Guide mode is available without an external key.
- `POST /api/v1/companion/preview`: accepts `message` (1-1,000 characters, nonblank), `history` (up to six `user`/`assistant` turns of up to 2,000 characters), `page` (up to 100 characters) and `language` (`en`, `si`, `ta`). Returns minimized text, a known page path, provider/model and a five-minute signed preview token. No provider call occurs at preview time. Unknown paths and case query parameters are omitted.
- `POST /api/v1/companion/chat`: accepts the same fields plus `mode` (`guide` or `ai`). Guide mode returns curated instructions and allowlisted navigation. AI mode additionally requires `approved: true` and `preview_token`, bound to the minimized payload, current user/session and configured model. Invalid or changed approval returns 403; disabled provider configuration returns 503. The provider receives the approved payload and static platform instructions, without tool access. Failed inference or invalid output returns a labeled guide fallback.

Each session is limited to 24 preview/chat requests per minute per server process. AI calls have an 18-second overall deadline, at most two concurrent provider calls and bounded response sizes. No automatic action follows an answer. The UI requires approval before each AI send, clears transient chat on close, clear, tab hiding, evidence lock or sign-out, and never caches chat in the service worker. Canceling a browser request cannot retract a provider request already sent. Guide instructions are currently English; requested AI answer language does not constitute reviewed localization.
