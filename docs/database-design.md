# MEDUSA — PostgreSQL Database Design & Data Dictionary

**Database Engine:** PostgreSQL 16 (Direct self-hosted / Dockerized PostgreSQL — no BaaS)  
**ORM & Migrations:** SQLAlchemy 2.0 (async `psycopg` / `asyncpg`) + Alembic  
**Security Model:** Server-side owner scoping + PostgreSQL Row-Level Security (RLS) defense in depth

---

## 1. Design Principles

1. **Pseudonymous & Metadata-Only Server Storage:** PostgreSQL stores case metadata, incident timelines, SHA-256 integrity hashes, relationship edges, consent receipts, and report manifests. **Unencrypted sensitive evidence (raw screenshots, voice clips, full raw chat dumps) MUST NOT be stored in PostgreSQL.**
2. **UUID Primary Keys & Timezone-Aware Timestamps:** Every entity uses `UUID` primary keys (`gen_random_uuid()` / UUIDv4) to avoid enumerable IDs (preventing IDOR enumeration) and `TIMESTAMPTZ` for all timestamps (`UTC` stored, timezone preserved).
3. **Strict Ownership & Isolation:** All user-owned tables carry `owner_user_id` (or derive ownership cleanly through `cases.owner_user_id`) with foreign-key cascades and PostgreSQL RLS policies keyed to `current_setting('app.current_user_id', true)::uuid`.
4. **Hard Deletion & Crypto-Shredding Support:** Deleting a case or user account cascades deterministically across metadata tables while leaving no orphaned PII, and records a non-identifying tombstoned audit record only where strictly required for security metrics.

---

## 2. Database Entities Overview

| # | Table Name | Purpose | Owner Scoped |
| :- | :--- | :--- | :--- |
| 1 | `users` | Core account identity, Argon2id hash, account status | Self (`id`) |
| 2 | `user_profiles` | Pseudonymous display name, region/district (optional), discreet mode settings | `user_id` |
| 3 | `auth_sessions` | Refresh-token family rotation, device metadata, revocation state | `user_id` |
| 4 | `user_preferences` | Synced theme (`light`/`dark`), language (`en`/`si`/`ta`), quick-exit & alert preferences | `user_id` |
| 5 | `cases` | Logical protection case container grouping incidents, evidence, and reports | `owner_user_id` |
| 6 | `incidents` | User-submitted incident events (timestamp, platform, summary, severity tag) | `owner_user_id` |
| 7 | `digital_entities` | Observed handles, URLs, phone/account identifiers (user-supplied or extracted) | `owner_user_id` |
| 8 | `evidence_metadata` | SHA-256 hashes, MIME type, size, EXIF-strip status, client vault reference (no raw files) | `owner_user_id` |
| 9 | `incident_evidence_links` | Many-to-many join linking `incidents` and `evidence_metadata` | Via `case_id` / `owner_user_id` |
| 10 | `incident_relationships` | Attack-chain edges connecting incidents/entities with `source`, `explanation`, `confirmation_state` | `owner_user_id` |
| 11 | `ai_analysis_runs` | Bounded LangGraph job execution state, consent link, model version, validated findings & uncertainty | `owner_user_id` |
| 12 | `consent_receipts` | Granular, versioned, revocable opt-in consent records per purpose (`ai_analysis`, `sync`, `sharing`) | `user_id` |
| 13 | `reports` | User-reviewed report dossier metadata, destination target (CERT/Platform), manifest hash | `owner_user_id` |
| 14 | `trusted_contacts` | Mutually verified support circle contacts and selective sharing permissions | `owner_user_id` |
| 15 | `notifications` | User-facing job completion / safety alerts (sensitive alerts off by default) | `user_id` |
| 16 | `audit_events` | Privacy-preserving security/action events (never stores raw evidence, messages, or PII) | `actor_user_id` (nullable on delete) |
| 17 | `educational_resources` | Public trilingual (`en`/`si`/`ta`) lessons, helplines, and official Sri Lankan legal directories | Public read-only |

---

## 3. Detailed Data Dictionary

### 3.1 `users`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Unique pseudonymous user identifier |
| `email` | `CITEXT` | `UNIQUE, NOT NULL` | Login identifier (case-insensitive) |
| `password_hash` | `TEXT` | `NOT NULL` | Argon2id encoded password hash |
| `role` | `VARCHAR(20)` | `NOT NULL, DEFAULT 'survivor', CHECK (role IN ('survivor','admin'))` | Role for RBAC |
| `is_active` | `BOOLEAN` | `NOT NULL, DEFAULT TRUE` | Account enabled flag |
| `email_verified_at` | `TIMESTAMPTZ` | `NULL` | Verification timestamp |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Creation timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Last update timestamp |

### 3.2 `user_profiles`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `user_id` | `UUID` | `PK, FK -> users(id) ON DELETE CASCADE` | 1:1 link to user |
| `display_alias` | `VARCHAR(80)` | `NOT NULL` | Preferred pseudonym / alias (never requires legal name) |
| `avatar_initials` | `VARCHAR(4)` | `NOT NULL, DEFAULT 'ME'` | UI avatar initials (e.g., `AM`) |
| `district_code` | `VARCHAR(32)` | `NULL` | Optional Sri Lankan district for local resource routing |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Last update timestamp |

### 3.3 `auth_sessions`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Session ID |
| `user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Session owner |
| `token_family_id` | `UUID` | `NOT NULL` | Refresh-token family ID for reuse detection |
| `refresh_token_hash` | `VARCHAR(128)` | `UNIQUE, NOT NULL` | SHA-256 hash of opaque refresh token (never store raw token) |
| `device_label` | `VARCHAR(120)` | `NULL` | Sanitized browser/device label |
| `ip_prefix` | `VARCHAR(45)` | `NULL` | Truncated / anonymized IP prefix (`/24` or `/48`) for anomaly check |
| `expires_at` | `TIMESTAMPTZ` | `NOT NULL` | Refresh token expiry |
| `revoked_at` | `TIMESTAMPTZ` | `NULL` | Revocation timestamp (null = active) |
| `revocation_reason` | `VARCHAR(64)` | `NULL` | `logout`, `rotated`, `reuse_detected`, `password_change` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Session created time |

### 3.4 `user_preferences`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `user_id` | `UUID` | `PK, FK -> users(id) ON DELETE CASCADE` | 1:1 link to user |
| `language` | `VARCHAR(5)` | `NOT NULL, DEFAULT 'en', CHECK (language IN ('en','si','ta'))` | Active UI language |
| `theme` | `VARCHAR(10)` | `NOT NULL, DEFAULT 'light', CHECK (theme IN ('light','dark'))` | Active color theme |
| `discreet_mode` | `BOOLEAN` | `NOT NULL, DEFAULT FALSE` | Enables neutral notifications & quick-exit prominence |
| `sensitive_notifications_enabled` | `BOOLEAN` | `NOT NULL, DEFAULT FALSE` | Must default `FALSE` (never leak sensitive context in push alerts) |
| `quick_exit_url` | `VARCHAR(255)` | `NOT NULL, DEFAULT 'https://www.google.com'` | Neutral redirect target for quick-exit button |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Last updated time |

### 3.5 `cases`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Case ID |
| `owner_user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Owner user ID |
| `case_code` | `VARCHAR(32)` | `UNIQUE, NOT NULL` | Human-readable case reference (e.g., `MD-2026-0419`) |
| `title` | `VARCHAR(160)` | `NOT NULL` | User-chosen case title |
| `status` | `VARCHAR(24)` | `NOT NULL, DEFAULT 'active', CHECK (status IN ('active','archived','pending_deletion'))` | Lifecycle status |
| `storage_mode` | `VARCHAR(24)` | `NOT NULL, DEFAULT 'device_only', CHECK (storage_mode IN ('device_only','metadata_sync','ciphertext_sync'))` | User-chosen sync boundary |
| `safety_plan_progress` | `JSONB` | `NOT NULL, DEFAULT '{}'::jsonb` | Checklist progress (non-sensitive steps) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Case created timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Last modified timestamp |

### 3.6 `incidents`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Incident ID |
| `case_id` | `UUID` | `NOT NULL, FK -> cases(id) ON DELETE CASCADE` | Parent case |
| `owner_user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Denormalized owner for direct RLS |
| `incident_type` | `VARCHAR(48)` | `NOT NULL` | `impersonation`, `harassment`, `coercion`, `doxxing`, `image_abuse`, `other` |
| `platform` | `VARCHAR(64)` | `NULL` | e.g., `Instagram`, `WhatsApp`, `TikTok`, `Facebook` |
| `title` | `VARCHAR(180)` | `NOT NULL` | Brief incident summary |
| `user_notes_ciphertext` | `TEXT` | `NULL` | Client-encrypted incident notes (AES-256-GCM base64 payload + IV) if synced |
| `occurred_at` | `TIMESTAMPTZ` | `NULL` | User-supplied occurrence time |
| `timestamp_source` | `VARCHAR(24)` | `NOT NULL, DEFAULT 'user_reported', CHECK (timestamp_source IN ('user_reported','device_clock','platform_ui'))` | Provenance caveat |
| `review_status` | `VARCHAR(24)` | `NOT NULL, DEFAULT 'open', CHECK (review_status IN ('open','reviewed','included_in_report'))` | Triage status |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Record creation time |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Last update time |

### 3.7 `digital_entities`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Entity ID |
| `case_id` | `UUID` | `NOT NULL, FK -> cases(id) ON DELETE CASCADE` | Parent case |
| `owner_user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Owner user ID |
| `entity_type` | `VARCHAR(32)` | `NOT NULL, CHECK (entity_type IN ('handle','url','phone','email','account_id'))` | Identifier category |
| `identifier_hash` | `VARCHAR(128)` | `NOT NULL` | HMAC/SHA-256 normalized identifier for matching without storing raw sensitive strings where avoided |
| `display_label` | `VARCHAR(180)` | `NOT NULL` | User-approved display label (masked or ciphertext-wrapped if sensitive) |
| `platform` | `VARCHAR(64)` | `NULL` | Associated platform |
| `source_type` | `VARCHAR(24)` | `NOT NULL, DEFAULT 'user_confirmed', CHECK (source_type IN ('user_confirmed','ai_extracted'))` | Provenance |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Creation timestamp |

### 3.8 `evidence_metadata`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Evidence item ID |
| `case_id` | `UUID` | `NOT NULL, FK -> cases(id) ON DELETE CASCADE` | Parent case |
| `owner_user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Owner user ID |
| `evidence_code` | `VARCHAR(24)` | `NOT NULL` | Case-local display code (e.g., `EV-0028`) |
| `modality` | `VARCHAR(24)` | `NOT NULL, CHECK (modality IN ('image','message','audio','web_capture','document'))` | Media modality |
| `mime_type` | `VARCHAR(120)` | `NOT NULL` | Validated MIME type |
| `byte_size` | `BIGINT` | `NOT NULL, CHECK (byte_size > 0)` | Original file size in bytes |
| `sha256_hash` | `CHAR(64)` | `NOT NULL` | SHA-256 hex digest of unencrypted original computed on device |
| `encryption_alg` | `VARCHAR(32)` | `NOT NULL, DEFAULT 'AES-256-GCM'` | Client encryption algorithm |
| `encryption_iv_b64` | `VARCHAR(64)` | `NOT NULL` | Unique 96-bit nonce/IV used on device |
| `local_vault_key_ref` | `VARCHAR(128)` | `NOT NULL` | Opaque IndexedDB item reference. The API accepts a UUID for new items. This field contains no encryption key. |
| `exif_stripped` | `BOOLEAN` | `NOT NULL, DEFAULT FALSE` | Indicates SafeShare metadata removal performed on export derivative |
| `redacted_copy_exists` | `BOOLEAN` | `NOT NULL, DEFAULT FALSE` | Tracks whether redacted share copy exists locally |
| `captured_at` | `TIMESTAMPTZ` | `NULL` | User/device capture timestamp (with caveat) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Sync timestamp |
| *(Constraint)* | `UNIQUE(case_id, evidence_code)` | | Unique human code per case |

### 3.9 `incident_evidence_links`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `incident_id` | `UUID` | `PK (composite), FK -> incidents(id) ON DELETE CASCADE` | Linked incident |
| `evidence_id` | `UUID` | `PK (composite), FK -> evidence_metadata(id) ON DELETE CASCADE` | Linked evidence metadata |
| `case_id` | `UUID` | `NOT NULL`, included in both scoped foreign keys | Case shared by the incident and evidence |
| `owner_user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Owner user ID for RLS |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Link timestamp |

### 3.10 `incident_relationships`

Phase 4 adds `dedupe_key`, `supporting_records`, `rule_version`, `workflow_version`, `reviewed_at`, and `removed_at`. New edges have a unique unordered pair per case. Legacy rows remain readable even when they lack a pair key. Removal leaves a tombstone for rerun suppression. Incidents cascade to their relationship edges, digital observations, and explicitly linked harassment runs. `cases.chain_snapshot` stores the latest analysis and concern and alert reviews. Existing RLS policies apply.
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Graph edge ID |
| `case_id` | `UUID` | `NOT NULL, FK -> cases(id) ON DELETE CASCADE` | Parent case |
| `owner_user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Owner user ID |
| `source_incident_id` | `UUID` | `NOT NULL, FK -> incidents(id) ON DELETE CASCADE` | Source node |
| `target_incident_id` | `UUID` | `NOT NULL, FK -> incidents(id) ON DELETE CASCADE` | Target node |
| `relationship_type` | `VARCHAR(48)` | `NOT NULL` | `shared_handle`, `escalation_sequence`, `cross_platform_followup`, `linked_artifact` |
| `provenance_source` | `VARCHAR(24)` | `NOT NULL, CHECK (provenance_source IN ('user_created','rule_engine','ai_suggested'))` | Origin of edge |
| `explanation` | `TEXT` | `NOT NULL` | Human-readable rationale + missing-context caveats |
| `supporting_entity_id` | `UUID` | `NULL, FK -> digital_entities(id) ON DELETE SET NULL` | Optional shared entity |
| `confirmation_state` | `VARCHAR(24)` | `NOT NULL, DEFAULT 'suggested', CHECK (confirmation_state IN ('suggested','confirmed','rejected'))` | User review state (user can reject without deleting incidents) |
| `ai_run_id` | `UUID` | `NULL, FK -> ai_analysis_runs(id) ON DELETE SET NULL` | Originating AI analysis run |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Edge created time |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Edge reviewed time |
| *(Constraint)* | `CHECK (source_incident_id <> target_incident_id)` | | Prevent self-loops |

### 3.11 `ai_analysis_runs`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Run ID |
| `case_id` | `UUID` | `NOT NULL, FK -> cases(id) ON DELETE CASCADE` | Parent case |
| `owner_user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Owner user ID |
| `consent_receipt_id` | `UUID` | `NOT NULL`, same-owner foreign key with `NO ACTION` | Active consent is required for creation and execution writes |
| `workflow_name` | `VARCHAR(64)` | `NOT NULL` | `harassment_detection`, `attack_chain_suggest`, `evidence_ocr_triage`, `report_draft` |
| `input_language` | `VARCHAR(8)` | `NOT NULL, CHECK (input_language IN ('en','si','ta','mixed'))` | Requested language mode |
| `status` | `VARCHAR(20)` | `NOT NULL, DEFAULT 'queued', CHECK (status IN ('queued','running','completed','failed','cancelled'))` | Explicit job state for Safety Alerts |
| `model_provider` | `VARCHAR(48)` | `NOT NULL` | e.g., `local_rules`, `openai`, `gemini` |
| `model_version` | `VARCHAR(64)` | `NOT NULL` | Exact model identifier / rule version |
| `findings_json` | `JSONB` | `NOT NULL, DEFAULT '{}'::jsonb` | Structured schema output (labels, quoted spans, uncertainty notes, validator status) |
| `error_code` | `VARCHAR(64)` | `NULL` | Sanitized error code if failed (no raw text) |
| `duration_ms` | `INTEGER` | `NULL` | Execution duration |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Job queued time |
| `completed_at` | `TIMESTAMPTZ` | `NULL` | Job completion time |

### 3.12 `consent_receipts`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Receipt ID |
| `user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Granting user |
| `case_id` | `UUID` | `NULL, FK -> cases(id) ON DELETE CASCADE` | Optional case scope |
| `scope` | `VARCHAR(48)` | `NOT NULL, CHECK (scope IN ('local_storage','metadata_sync','ai_text_analysis','ai_image_screening','trusted_circle_share','emergency_sms_location'))` | Granular consent category |
| `purpose` | `TEXT` | `NOT NULL` | Exact plain-language purpose shown to user |
| `provider_disclosed` | `VARCHAR(64)` | `NULL` | Disclosed processor/provider name |
| `granted` | `BOOLEAN` | `NOT NULL` | `TRUE` = opted-in, `FALSE` = declined/revoked |
| `policy_version` | `VARCHAR(24)` | `NOT NULL` | Consent notice version |
| `granted_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Grant timestamp |
| `revoked_at` | `TIMESTAMPTZ` | `NULL` | Revocation timestamp |

### 3.13 `reports`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Report ID |
| `case_id` | `UUID` | `NOT NULL, FK -> cases(id) ON DELETE CASCADE` | Parent case |
| `owner_user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Owner user ID |
| `destination_type` | `VARCHAR(48)` | `NOT NULL` | `sri_lanka_cert`, `platform_abuse`, `police_prep`, `personal_archive` |
| `status` | `VARCHAR(24)` | `NOT NULL, DEFAULT 'draft', CHECK (status IN ('draft','user_reviewed','exported'))` | User must review before export; never auto-submitted |
| `selected_incident_ids` | `UUID[]` | `NOT NULL, DEFAULT '{}'` | User-selected incident IDs |
| `selected_evidence_ids` | `UUID[]` | `NOT NULL, DEFAULT '{}'` | User-selected evidence metadata IDs |
| `manifest_sha256` | `CHAR(64)` | `NULL` | Hash of exported manifest JSON/PDF |
| `limitations_acknowledged` | `BOOLEAN` | `NOT NULL, DEFAULT FALSE` | Confirms user reviewed device-clock & non-forensic disclaimers |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Draft created time |
| `exported_at` | `TIMESTAMPTZ` | `NULL` | Export timestamp |

### 3.14 `trusted_contacts`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Contact ID |
| `owner_user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Owner user ID |
| `alias` | `VARCHAR(80)` | `NOT NULL` | Contact display alias / initials |
| `contact_channel_ciphertext` | `TEXT` | `NOT NULL` | Client-encrypted phone/email for SMS composer |
| `verification_status` | `VARCHAR(24)` | `NOT NULL, DEFAULT 'pending', CHECK (verification_status IN ('pending','mutually_verified','revoked'))` | Mutual verification gate |
| `share_scope` | `JSONB` | `NOT NULL, DEFAULT '{"emergency_sms":false,"case_summary":false}'::jsonb` | Selective, revocable sharing flags |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Added timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Updated timestamp |

### 3.15 `notifications`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Notification ID |
| `user_id` | `UUID` | `NOT NULL, FK -> users(id) ON DELETE CASCADE` | Recipient user |
| `category` | `VARCHAR(32)` | `NOT NULL` | `ai_job_status`, `vault_integrity`, `system_notice` |
| `neutral_title` | `VARCHAR(120)` | `NOT NULL` | Discreet-safe title (e.g., `"Update ready"`) |
| `detail_key` | `VARCHAR(64)` | `NOT NULL` | Localized i18n key (never embeds raw abusive text) |
| `related_run_id` | `UUID` | `NULL, FK -> ai_analysis_runs(id) ON DELETE CASCADE` | Optional AI run link |
| `is_read` | `BOOLEAN` | `NOT NULL, DEFAULT FALSE` | Read state |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Created timestamp |

### 3.16 `audit_events`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Audit event ID |
| `actor_user_id` | `UUID` | `NULL, FK -> users(id) ON DELETE SET NULL` | Pseudonymous user ID (nulled on user deletion) |
| `event_type` | `VARCHAR(64)` | `NOT NULL` | e.g., `auth.login_success`, `auth.token_reuse_revoked`, `consent.revoked`, `case.deleted` |
| `resource_type` | `VARCHAR(32)` | `NULL` | `case`, `evidence_metadata`, `ai_run`, `report` |
| `resource_id` | `UUID` | `NULL` | Resource UUID (never contains content/PII) |
| `outcome` | `VARCHAR(16)` | `NOT NULL, CHECK (outcome IN ('success','denied','error'))` | Action outcome |
| `metadata_json` | `JSONB` | `NOT NULL, DEFAULT '{}'::jsonb` | Strictly allowlisted non-PII diagnostic keys |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL, DEFAULT now()` | Event timestamp |

### 3.17 `educational_resources`
| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | `PK, DEFAULT gen_random_uuid()` | Resource ID |
| `slug` | `VARCHAR(80)` | `UNIQUE, NOT NULL` | Stable URL/cache key |
| `category` | `VARCHAR(32)` | `NOT NULL, CHECK (category IN ('academy_lesson','helpline','legal_directory','recovery_guide'))` | Resource category |
| `language` | `VARCHAR(5)` | `NOT NULL, CHECK (language IN ('en','si','ta'))` | Content language |
| `title` | `VARCHAR(180)` | `NOT NULL` | Localized title |
| `body_markdown` | `TEXT` | `NOT NULL` | Plain-language content |
| `source_url` | `VARCHAR(512)` | `NULL` | Official external source URL (e.g., Sri Lanka CERT) |
| `verified_at` | `TIMESTAMPTZ` | `NOT NULL` | Date source was last verified |
| `is_offline_cached` | `BOOLEAN` | `NOT NULL, DEFAULT TRUE` | Bundled/cached for offline access |

---

## 4. Indexing, Constraints & Deletion Policies

Phase 0 enforces owner and case consistency for child records, evidence links, and graph edges using composite foreign keys. `incident_evidence_links.case_id` is required and is backfilled during migration. Report selection arrays are checked when written. Deleting an individual incident or evidence item can leave an old ID in a saved report. Future report reads and exports must resolve current records and handle missing items.

AI run writes require a granted, unrevoked receipt matching the user, case (or an account-wide receipt), workflow scope, and disclosed provider. Consent fields are immutable aside from initial revocation. Existing history is preserved on revocation. The future worker must also check consent at dispatch before sending data externally.

### Key Performance & Security Indexes
- `idx_auth_sessions_user_active` on `auth_sessions (user_id, expires_at) WHERE revoked_at IS NULL`
- `idx_cases_owner_status` on `cases (owner_user_id, status, updated_at DESC)`
- `idx_incidents_case_occurred` on `incidents (case_id, occurred_at DESC)`
- `idx_evidence_case_hash` on `evidence_metadata (case_id, sha256_hash)`
- `idx_relationships_case_state` on `incident_relationships (case_id, confirmation_state)`
- `idx_ai_runs_case_status` on `ai_analysis_runs (case_id, status, created_at DESC)`
- `idx_consent_user_scope` on `consent_receipts (user_id, scope, granted, revoked_at)`
- `idx_notifications_user_unread` on `notifications (user_id, is_read, created_at DESC)`
- `idx_edu_cat_lang` on `educational_resources (category, language)`

### Row-Level Security (RLS) Policy Pattern
Every user-owned table enables and enforces RLS (`ALTER TABLE <table> ENABLE ROW LEVEL SECURITY; ALTER TABLE <table> FORCE ROW LEVEL SECURITY;`) with runtime queries executed under the restricted non-superuser `medusa_app` role:

| Isolation Rule | Tables Covered |
| :--- | :--- |
| `id = NULLIF(current_setting('app.current_user_id', true), '')::uuid` | `users` |
| `user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid` | `user_profiles`, `auth_sessions`, `user_preferences`, `consent_receipts`, `notifications` |
| `owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid` | `cases`, `incidents`, `digital_entities`, `evidence_metadata`, `incident_evidence_links`, `incident_relationships`, `ai_analysis_runs`, `reports`, `trusted_contacts` |
| `actor_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid` (read/insert own) | `audit_events` |
| Public `SELECT` only (writes restricted to `medusa_migrator` / admin) | `educational_resources` |

```sql
CREATE POLICY owner_isolation_policy ON cases
  USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
```

### Deletion Policies
- **Quick Exit (`frontend` only):** Clears ephemeral UI state and redirects to `quick_exit_url`; does **not** destroy preserved encrypted vault evidence.
- **Case Deletion (`DELETE /api/v1/cases/{case_id}`):** Requires explicit confirmation token; cascades deletes to `incidents`, `digital_entities`, `evidence_metadata`, `incident_evidence_links`, `incident_relationships`, `ai_analysis_runs`, `reports`; emits a single non-identifying `audit_events` record (`case.deleted`).
- **Account Deletion (`DELETE /api/v1/users/me`):** Revokes all `auth_sessions`, deletes `users` (cascading all owned records), sets `audit_events.actor_user_id = NULL`, and advises user on local IndexedDB/browser cache wipe.

## Phase 5 reporting additions

Migration 0007 adds cases.recovery_plan (JSONB), reports.draft_options (JSONB), and reports.reviewed_digest (SHA-256). These columns inherit existing owner policies. The dossier API resolves saved references again for each preview, review and export. A missing reference requires editing the selection. The report stores browser manifest hashes without receiving files or personal statements.

## Phase 7 prevention storage

Migration 0009 adds private JSONB fields user_preferences.privacy_audit, user_preferences.academy_progress and cases.exposure_records, with empty objects for existing users. The fields inherit existing PostgreSQL RLS, owner-scoped access and deletion behavior. Academy content and its scoring keys are versioned in source. Only progress is persisted, separately from the existing public educational resource catalog. Updates to progress and assessment counts lock the preferences row; changes to exposure entries lock the case row. Evidence IDs are checked under the same case and owner before saving. If evidence is later deleted, the exposure link is returned as unavailable.
