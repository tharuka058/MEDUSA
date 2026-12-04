# MEDUSA — Entity-Relationship Diagram

This Entity-Relationship (ER) diagram captures the normalized PostgreSQL schema for **MEDUSA**, highlighting ownership boundaries (`users` -> `cases` -> domain entities), client-side encrypted evidence metadata, editable attack-chain links, and mandatory consent receipts for AI analysis.

```mermaid
erDiagram
    users ||--|| user_profiles : "has profile"
    users ||--|| user_preferences : "has preferences"
    users ||--o{ auth_sessions : "owns sessions"
    users ||--o{ cases : "owns cases"
    users ||--o{ consent_receipts : "grants or revokes"
    users ||--o{ trusted_contacts : "manages"
    users ||--o{ notifications : "receives"
    users ||--o{ audit_events : "triggers (nullable on delete)"

    cases ||--o{ incidents : "contains"
    cases ||--o{ digital_entities : "tracks"
    cases ||--o{ evidence_metadata : "records hashes for"
    cases ||--o{ incident_relationships : "models graph in"
    cases ||--o{ ai_analysis_runs : "runs bounded AI on"
    cases ||--o{ reports : "exports dossiers for"
    cases ||--o{ consent_receipts : "scopes optional"

    incidents ||--o{ incident_evidence_links : "references"
    evidence_metadata ||--o{ incident_evidence_links : "attached to"

    incidents ||--o{ incident_relationships : "source_incident_id"
    incidents ||--o{ incident_relationships : "target_incident_id"
    digital_entities ||--o{ incident_relationships : "supporting_entity_id"
    ai_analysis_runs ||--o{ incident_relationships : "proposed_by"

    consent_receipts ||--o{ ai_analysis_runs : "authorizes"
    ai_analysis_runs ||--o{ notifications : "notifies status"

    users {
        uuid id PK
        citext email UK
        text password_hash
        varchar role
        boolean is_active
        timestamptz created_at
    }

    user_profiles {
        uuid user_id PK, FK
        varchar display_alias
        varchar avatar_initials
        varchar district_code
    }

    user_preferences {
        uuid user_id PK, FK
        varchar language
        varchar theme
        boolean discreet_mode
        boolean sensitive_notifications_enabled
        varchar quick_exit_url
    }

    auth_sessions {
        uuid id PK
        uuid user_id FK
        uuid token_family_id
        varchar refresh_token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
    }

    cases {
        uuid id PK
        uuid owner_user_id FK
        varchar case_code UK
        varchar title
        varchar status
        varchar storage_mode
        jsonb safety_plan_progress
    }

    incidents {
        uuid id PK
        uuid case_id FK
        uuid owner_user_id FK
        varchar incident_type
        varchar platform
        varchar title
        text user_notes_ciphertext
        timestamptz occurred_at
        varchar review_status
    }

    digital_entities {
        uuid id PK
        uuid case_id FK
        uuid owner_user_id FK
        varchar entity_type
        varchar identifier_hash
        varchar display_label
        varchar source_type
    }

    evidence_metadata {
        uuid id PK
        uuid case_id FK
        uuid owner_user_id FK
        varchar evidence_code
        varchar modality
        varchar mime_type
        bigint byte_size
        char sha256_hash
        varchar encryption_alg
        varchar encryption_iv_b64
        varchar local_vault_key_ref
        boolean exif_stripped
    }

    incident_evidence_links {
        uuid incident_id PK, FK
        uuid evidence_id PK, FK
        uuid case_id FK
        uuid owner_user_id FK
    }

    incident_relationships {
        uuid id PK
        uuid case_id FK
        uuid owner_user_id FK
        uuid source_incident_id FK
        uuid target_incident_id FK
        uuid supporting_entity_id FK
        uuid ai_run_id FK
        varchar relationship_type
        varchar provenance_source
        text explanation
        varchar confirmation_state
    }

    ai_analysis_runs {
        uuid id PK
        uuid case_id FK
        uuid owner_user_id FK
        uuid consent_receipt_id FK
        varchar workflow_name
        varchar input_language
        varchar status
        varchar model_provider
        varchar model_version
        jsonb findings_json
    }

    consent_receipts {
        uuid id PK
        uuid user_id FK
        uuid case_id FK
        varchar scope
        text purpose
        boolean granted
        varchar policy_version
        timestamptz granted_at
        timestamptz revoked_at
    }

    reports {
        uuid id PK
        uuid case_id FK
        uuid owner_user_id FK
        varchar destination_type
        varchar status
        char manifest_sha256
        boolean limitations_acknowledged
        timestamptz exported_at
    }

    trusted_contacts {
        uuid id PK
        uuid owner_user_id FK
        varchar alias
        text contact_channel_ciphertext
        varchar verification_status
        jsonb share_scope
    }

    notifications {
        uuid id PK
        uuid user_id FK
        uuid related_run_id FK
        varchar category
        varchar neutral_title
        varchar detail_key
        boolean is_read
    }

    audit_events {
        uuid id PK
        uuid actor_user_id FK
        varchar event_type
        varchar resource_type
        uuid resource_id
        varchar outcome
        jsonb metadata_json
    }

    educational_resources {
        uuid id PK
        varchar slug UK
        varchar category
        varchar language
        varchar title
        text body_markdown
        varchar source_url
        timestamptz verified_at
    }
```

---

## Key Relationship Notes

- **No Unencrypted Evidence Storage:** `evidence_metadata` records only cryptographic digests (`sha256_hash`), encryption metadata (`encryption_alg`, `encryption_iv_b64`), and local IndexedDB references (`local_vault_key_ref`). Plaintext binary media never resides in PostgreSQL.
- **User Authority on Relationships:** Every `incident_relationships` edge links two `incidents` in the same `case_id` and records `provenance_source` (`user_created`, `rule_engine`, `ai_suggested`) and `confirmation_state` (`suggested`, `confirmed`, `rejected`). Rejecting a link never deletes the underlying incidents or evidence.
- **Consent Gate on AI:** `ai_analysis_runs` enforces a same-owner foreign key and a trigger that checks case, scope, provider, and active consent on writes. Revocation preserves run history and blocks subsequent start and completion writes.
