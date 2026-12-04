from datetime import datetime, timedelta, timezone

import pytest

from medusa_ai.attack_chain import Incident, Snapshot, attack_chain

STAMP = datetime(2026, 1, 20, tzinfo=timezone.utc)


def incident(key, kind, age, channel="", **kwargs):
    return Incident(key, "case", "owner", kind, STAMP - timedelta(days=age), channel, **kwargs)


async def run(rows, excluded=frozenset()):
    async def loader():
        return Snapshot("case", "owner", tuple(rows), excluded)

    return await attack_chain(loader, owner="owner", case_id="case")


@pytest.mark.asyncio
async def test_workflow_links_reported_identifiers_and_ignores_unrelated_records():
    result = await run([
        incident("a", "unwanted_contact", 0, "chat", identifiers={"digest": "observation-a"}, evidence_ids=("file",)),
        incident("b", "identity_misuse", 5, "chat", identifiers={"digest": "observation-b"},
                 reviewed={"blackmail": "review"}),
        incident("c", "other", 0, "chat"),
        incident("d", "threat", 0, "unrelated channel"),
    ])
    assert len(result["relationships"]) == 1
    edge = result["relationships"][0]
    assert edge["relationship_type"] == "shared_identifier"
    assert edge["supporting_records"]["entity_ids"] == ["observation-a", "observation-b"]
    assert edge["supporting_records"]["analysis_ids"] == ["review"]
    assert "does not establish identity" in edge["limitations"]
    assert {item["type"] for item in result["concerns"]} == {"recorded_pressure", "recorded_threats"}


@pytest.mark.asyncio
async def test_temporal_proximity_is_weak_and_existing_pairs_are_excluded():
    rows = [incident("a", "threat", 0, "chat"), incident("b", "identity_misuse", 0, "chat")]
    result = await run(rows)
    assert result["relationships"][0]["relationship_type"] == "temporal_proximity"
    assert "weak context" in result["relationships"][0]["explanation"]
    assert not (await run(rows, {("a", "b")}))["relationships"]


@pytest.mark.asyncio
async def test_workflow_rejects_mixed_ownership_and_handles_single_incident():
    with pytest.raises(PermissionError):
        await run([Incident("a", "case", "someone else", "threat", STAMP)])
    result = await run([incident("a", "doxxing", 0)])
    assert not result["relationships"]
    assert result["concerns"][0]["type"] == "reported_exposure"


@pytest.mark.asyncio
async def test_frequency_and_cross_channel_concerns_report_counts_and_support():
    result = await run([
        incident("p", "unwanted_contact", 10, "chat"),
        incident("q", "unwanted_contact", 3, "chat"),
        incident("r", "unwanted_contact", 0, "forum"),
    ])
    findings = {item["type"]: item for item in result["concerns"]}
    assert findings["increasing_recorded_contact"]["incident_ids"] == ["p", "q", "r"]
    assert "2 recorded incidents" in findings["increasing_recorded_contact"]["description"]
    assert "does not establish a shared sender" in findings["cross_channel_contact"]["description"]
