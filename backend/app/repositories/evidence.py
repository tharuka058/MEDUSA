"""Repository queries scoped to the authenticated case owner."""

from sqlalchemy import select

from app.models import EvidenceMetadata, IncidentEvidenceLink


def owned_evidence(owner, case_id):
    return select(EvidenceMetadata).where(
        EvidenceMetadata.owner_user_id == owner, EvidenceMetadata.case_id == case_id,
    )


def owned_links(owner, case_id):
    return select(IncidentEvidenceLink).where(
        IncidentEvidenceLink.owner_user_id == owner, IncidentEvidenceLink.case_id == case_id,
    )
