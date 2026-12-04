"""Phase 0 security checks executed with the restricted runtime role."""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from test_rls_and_ownership import AMARA_CASE_ID, AMARA_ID, NIMALI_ID

NIMALI_CASE_ID = "33333333-3333-4333-8333-333333333302"
AMARA_INCIDENT = "44444444-4444-4444-8444-444444444401"
NIMALI_INCIDENT = "44444444-4444-4444-8444-444444444409"
NIMALI_EVIDENCE = "66666666-6666-4666-8666-666666666609"
AMARA_RUN = "88888888-8888-4888-8888-888888888801"


@pytest.fixture
def scoped_connection(app_engine):
    with app_engine.connect() as conn:
        conn.execute(
            text("SELECT set_config('app.current_user_id', :owner, true)"),
            {"owner": AMARA_ID},
        )
        yield conn
        conn.rollback()


@pytest.mark.parametrize(
    "statement,sqlstate",
    [
        (
            "INSERT INTO incidents (case_id, owner_user_id, incident_type, title) "
            "VALUES (:other_case, :owner, 'harassment', 'Phase 0 test')",
            "23503",
        ),
        (
            "INSERT INTO incident_evidence_links (case_id, owner_user_id, incident_id, evidence_id) "
            "VALUES (:case, :owner, :incident, :other_evidence)",
            "23503",
        ),
        (
            "INSERT INTO incident_relationships "
            "(case_id, owner_user_id, source_incident_id, target_incident_id, "
            "relationship_type, provenance_source, explanation) "
            "VALUES (:case, :owner, :incident, :other_incident, 'related', 'user_created', 'Test')",
            "23503",
        ),
        (
            "UPDATE incident_relationships SET target_incident_id = :other_incident",
            "23503",
        ),
        (
            "INSERT INTO reports (case_id, owner_user_id, destination_type, selected_evidence_ids) "
            "VALUES (:case, :owner, 'platform', ARRAY[CAST(:other_evidence AS uuid)])",
            "23514",
        ),
        (
            "INSERT INTO consent_receipts "
            "(case_id, user_id, scope, purpose, granted, policy_version) "
            "VALUES (:other_case, :owner, 'metadata_sync', 'Test', true, 'test')",
            "23503",
        ),
    ],
)
def test_cross_account_references_are_rejected(scoped_connection, statement, sqlstate):
    with pytest.raises(IntegrityError) as error, scoped_connection.begin_nested():
        scoped_connection.execute(
            text(statement),
            {
                "case": AMARA_CASE_ID,
                "owner": AMARA_ID,
                "other_case": NIMALI_CASE_ID,
                "incident": AMARA_INCIDENT,
                "other_incident": NIMALI_INCIDENT,
                "other_evidence": NIMALI_EVIDENCE,
            },
        )
    assert error.value.orig.sqlstate == sqlstate


def test_same_owner_cannot_link_incidents_from_different_cases(scoped_connection):
    other_case = scoped_connection.scalar(
        text("INSERT INTO cases (owner_user_id, case_code, title) "
             "VALUES (:owner, 'PHASE0-OTHER-CASE', 'Test') RETURNING id"),
        {"owner": AMARA_ID},
    )
    incident = scoped_connection.scalar(
        text("INSERT INTO incidents (case_id, owner_user_id, incident_type, title) "
             "VALUES (:case, :owner, 'harassment', 'Test') RETURNING id"),
        {"case": other_case, "owner": AMARA_ID},
    )
    with pytest.raises(IntegrityError) as error, scoped_connection.begin_nested():
        scoped_connection.execute(
            text("UPDATE incident_relationships SET target_incident_id = :incident"),
            {"incident": incident},
        )
    assert error.value.orig.sqlstate == "23503"


def create_receipt(conn, *, scope="ai_text_analysis", granted=True, provider="local_rules",
                   owner=AMARA_ID, case=AMARA_CASE_ID, future=False):
    return conn.scalar(
        text(
            "INSERT INTO consent_receipts "
            "(case_id, user_id, scope, purpose, provider_disclosed, granted, policy_version, granted_at) "
            "VALUES (:case, :owner, :scope, 'Test', :provider, :granted, 'test', "
            "CASE WHEN :future THEN now() + interval '1 day' ELSE now() END) RETURNING id"
        ),
        {"case": case, "owner": owner, "scope": scope,
         "provider": provider, "granted": granted, "future": future},
    )


def create_run(conn, receipt, *, workflow="harassment_detection"):
    return conn.scalar(
        text(
            "INSERT INTO ai_analysis_runs "
            "(case_id, owner_user_id, consent_receipt_id, workflow_name, input_language, model_provider, model_version) "
            "VALUES (:case, :owner, :receipt, :workflow, 'en', 'local_rules', 'test') RETURNING id"
        ),
        {"case": AMARA_CASE_ID, "owner": AMARA_ID, "receipt": receipt, "workflow": workflow},
    )


@pytest.mark.parametrize(
    "options",
    [{"scope": "metadata_sync"}, {"granted": False}, {"provider": "different"}, {"future": True}],
)
def test_ai_run_rejects_mismatched_consent(scoped_connection, options):
    receipt = create_receipt(scoped_connection, **options)
    with pytest.raises(IntegrityError) as error, scoped_connection.begin_nested():
        create_run(scoped_connection, receipt)
    assert error.value.orig.sqlstate == "23514"


def test_ai_run_rejects_global_receipt_from_other_owner(scoped_connection):
    scoped_connection.execute(
        text("SELECT set_config('app.current_user_id', :owner, true)"), {"owner": NIMALI_ID}
    )
    receipt = create_receipt(scoped_connection, owner=NIMALI_ID, case=None)
    scoped_connection.execute(
        text("SELECT set_config('app.current_user_id', :owner, true)"), {"owner": AMARA_ID}
    )
    with pytest.raises(IntegrityError) as error, scoped_connection.begin_nested():
        create_run(scoped_connection, receipt)
    assert error.value.orig.sqlstate == "23514"


def test_ai_run_rejects_receipt_from_different_case_for_same_owner(scoped_connection):
    other_case = scoped_connection.scalar(
        text("INSERT INTO cases (owner_user_id, case_code, title) "
             "VALUES (:owner, 'PHASE0-CONSENT-CASE', 'Test') RETURNING id"),
        {"owner": AMARA_ID},
    )
    receipt = create_receipt(scoped_connection, case=other_case)
    with pytest.raises(IntegrityError) as error, scoped_connection.begin_nested():
        create_run(scoped_connection, receipt)
    assert error.value.orig.sqlstate == "23514"


def test_revoked_consent_stops_execution_and_cannot_be_reactivated(scoped_connection):
    receipt = create_receipt(scoped_connection, case=None)
    run = create_run(scoped_connection, receipt)
    scoped_connection.execute(
        text("UPDATE consent_receipts SET revoked_at = now() WHERE id = :id"), {"id": receipt}
    )
    with pytest.raises(IntegrityError), scoped_connection.begin_nested():
        create_run(scoped_connection, receipt)
    with pytest.raises(IntegrityError), scoped_connection.begin_nested():
        scoped_connection.execute(
            text("UPDATE ai_analysis_runs SET status = 'running' WHERE id = :id"), {"id": run}
        )
    with pytest.raises(IntegrityError), scoped_connection.begin_nested():
        scoped_connection.execute(
            text("UPDATE consent_receipts SET revoked_at = NULL WHERE id = :id"), {"id": receipt}
        )
    assert scoped_connection.execute(
        text("UPDATE ai_analysis_runs SET status = 'cancelled' WHERE id = :id"), {"id": run}
    ).rowcount == 1


def test_case_delete_cascades_through_receipts_and_runs(scoped_connection):
    assert scoped_connection.execute(
        text("DELETE FROM cases WHERE id = :case"), {"case": AMARA_CASE_ID}
    ).rowcount == 1
    assert scoped_connection.scalar(
        text("SELECT count(*) FROM ai_analysis_runs WHERE id = :run"), {"run": AMARA_RUN}
    ) == 0
    assert scoped_connection.scalar(
        text("SELECT count(*) FROM consent_receipts WHERE case_id = :case"), {"case": AMARA_CASE_ID}
    ) == 0


def test_deleting_a_run_keeps_the_incident_relationship(scoped_connection):
    relationships = scoped_connection.execute(
        text("SELECT id FROM incident_relationships WHERE ai_run_id = :run"),
        {"run": AMARA_RUN},
    ).scalars().all()
    assert relationships
    scoped_connection.execute(
        text("DELETE FROM ai_analysis_runs WHERE id = :run"), {"run": AMARA_RUN}
    )
    for relationship in relationships:
        assert scoped_connection.execute(
            text("SELECT ai_run_id FROM incident_relationships WHERE id = :id"),
            {"id": relationship},
        ).one() == (None,)


def test_legacy_auth_settings_do_not_grant_access(app_engine, migrator_engine):
    with migrator_engine.connect() as conn:
        email = conn.scalar(text("SELECT email FROM users WHERE id = :owner"), {"owner": AMARA_ID})
        refresh_hash = conn.scalar(
            text("SELECT refresh_token_hash FROM auth_sessions WHERE user_id = :owner"),
            {"owner": AMARA_ID},
        )
    assert email and refresh_hash
    with app_engine.connect() as conn:
        conn.execute(
            text("SELECT set_config('app.auth_lookup_email', :email, true), "
                 "set_config('app.auth_refresh_hash', :hash, true), "
                 "set_config('app.auth_register_flow', 'true', true)"),
            {"email": email, "hash": refresh_hash},
        )
        assert conn.scalar(text("SELECT count(*) FROM users")) == 0
        assert conn.scalar(text("SELECT count(*) FROM auth_sessions")) == 0
        with pytest.raises(ProgrammingError), conn.begin_nested():
            conn.execute(text("INSERT INTO users (email, password_hash) VALUES ('test@local', 'test')"))


def test_runtime_cannot_change_migration_version(scoped_connection):
    with pytest.raises(ProgrammingError), scoped_connection.begin_nested():
        scoped_connection.execute(text("UPDATE alembic_version SET version_num = 'test'"))


def test_rls_context_does_not_survive_transaction(app_engine):
    with app_engine.connect() as conn:
        conn.execute(
            text("SELECT set_config('app.current_user_id', :owner, true)"), {"owner": AMARA_ID}
        )
        assert conn.scalar(text("SELECT count(*) FROM cases")) >= 1
        conn.commit()
        assert conn.scalar(text("SELECT count(*) FROM cases")) == 0
