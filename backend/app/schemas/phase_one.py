"""Validated Phase 1 API inputs."""

from typing import Annotated, ClassVar, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, EmailStr, Field, HttpUrl, StringConstraints, field_validator, model_validator

Alias = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
CaseTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
IncidentTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
Language = Literal["en", "si", "ta"]
StorageMode = Literal["device_only", "metadata_sync", "ciphertext_sync"]
CaseStatus = Literal["active", "archived", "pending_deletion"]
TimestampSource = Literal["user_reported", "device_clock", "platform_ui"]
ReviewStatus = Literal["open", "reviewed", "included_in_report"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Input):
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)
    device_label: str | None = Field(default=None, max_length=120)


def passphrase_policy(value: str) -> str:
    normalized = value.casefold().strip()
    common = {"password1234", "password12345", "123456789012", "qwertyuiop123", "letmein12345"}
    if normalized in common or len(set(normalized)) < 4:
        raise ValueError("Choose a less predictable passphrase")
    return value


class Register(Login):
    password: str = Field(min_length=12, max_length=128)
    display_alias: Alias
    language: Language = "en"

    @field_validator("password")
    @classmethod
    def reject_common_passphrases(cls, value: str) -> str:
        return passphrase_policy(value)


class PasswordResetRequest(Input):
    email: EmailStr = Field(max_length=254)
    language: Language = "en"


class PasswordResetConfirm(Input):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{32,128}$")
    password: str = Field(min_length=12, max_length=128)

    @field_validator("password")
    @classmethod
    def reject_common_passphrases(cls, value: str) -> str:
        return passphrase_policy(value)


class DeleteAccount(Input):
    password: str = Field(min_length=1, max_length=128)


class ConfirmCaseDelete(Input):
    confirmation: Literal["delete"]


class Patch(Input):
    nullable_fields: ClassVar[set[str]] = set()

    @model_validator(mode="after")
    def validate_patch(self):
        if not self.model_fields_set or any(
            getattr(self, key) is None for key in self.model_fields_set - self.nullable_fields
        ):
            raise ValueError("Provide at least one valid field")
        return self


class ProfilePatch(Patch):
    nullable_fields = {"district_code"}
    display_alias: Alias | None = None
    avatar_initials: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4)] | None = None
    district_code: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9-]{1,32}$")] | None = None


class PreferencesPatch(Patch):
    language: Language | None = None
    theme: Literal["light", "dark"] | None = None
    discreet_mode: bool | None = None
    sensitive_notifications_enabled: bool | None = None
    quick_exit_url: HttpUrl | None = None

    @model_validator(mode="after")
    def validate_destination(self):
        url = self.quick_exit_url
        if url and (url.scheme != "https" or url.username or url.password or len(str(url)) > 255):
            raise ValueError("Use an HTTPS destination without credentials")
        return self


class CaseCreate(Input):
    title: CaseTitle
    storage_mode: StorageMode = "device_only"


class CasePatch(Patch):
    title: CaseTitle | None = None
    storage_mode: StorageMode | None = None
    status: CaseStatus | None = None
    safety_plan_progress: dict[Annotated[str, StringConstraints(min_length=1, max_length=64)], bool] | None = Field(
        default=None, max_length=30,
    )


class IncidentCreate(Input):
    title: IncidentTitle
    incident_type: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_-]{0,47}$")]
    platform: str | None = Field(default=None, max_length=64)
    user_notes_ciphertext: str | None = Field(default=None, max_length=8192)
    occurred_at: AwareDatetime | None = None
    timestamp_source: TimestampSource = "user_reported"


class QuickIncidentCreate(IncidentCreate):
    title: CaseTitle
    incident_type: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_-]{0,47}$")] = "other"
    case_id: UUID | None = None


class IncidentPatch(Patch):
    nullable_fields = {"platform", "user_notes_ciphertext", "occurred_at"}
    title: IncidentTitle | None = None
    incident_type: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_-]{0,47}$")] | None = None
    platform: str | None = Field(default=None, max_length=64)
    user_notes_ciphertext: str | None = Field(default=None, max_length=8192)
    occurred_at: AwareDatetime | None = None
    timestamp_source: TimestampSource | None = None
    review_status: ReviewStatus | None = None


class ConsentCreate(Input):
    case_id: UUID | None = None
    scope: Literal[
        "local_storage", "metadata_sync", "ai_text_analysis", "ai_image_screening",
        "trusted_circle_share", "emergency_sms_location",
    ]
    purpose: str = Field(min_length=1, max_length=500)
    provider_disclosed: str | None = Field(default=None, min_length=1, max_length=64)
    granted: bool
    policy_version: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,23}$")

    @model_validator(mode="after")
    def validate_provider(self):
        if self.granted and self.scope in {"ai_text_analysis", "ai_image_screening"} and not self.provider_disclosed:
            raise ValueError("Disclose the provider")
        return self
