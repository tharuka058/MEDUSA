"""Account email providers and their configuration guards, with a stub SMTP server and fictional addresses."""

import asyncio
import json
import logging
import smtplib

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.services import mail

ADDRESS = "fictional.person@example.org"
LINK = "https://medusa.example.org/reset-password#token=" + "f" * 43


def dev(**overrides):
    values = {"app_env": "development", "cors_origins": "http://localhost:5173"} | overrides
    return Settings(**values)


class FakeSMTP:
    instances: list["FakeSMTP"] = []
    fail = False

    def __init__(self, host, port, timeout=None, context=None):
        self.host, self.port, self.timeout, self.context = host, port, timeout, context
        self.calls: list[tuple] = []
        FakeSMTP.instances.append(self)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.calls.append(("quit",))

    def starttls(self, context=None):
        self.calls.append(("starttls", context))

    def login(self, user, password):
        self.calls.append(("login", user, password))

    def send_message(self, message):
        if FakeSMTP.fail:
            raise smtplib.SMTPRecipientsRefused({ADDRESS: (550, b"rejected " + ADDRESS.encode())})
        self.calls.append(("send", message))


@pytest.fixture
def fake_smtp(monkeypatch):
    FakeSMTP.instances.clear()
    FakeSMTP.fail = False
    monkeypatch.setattr(mail.smtplib, "SMTP", FakeSMTP)
    monkeypatch.setattr(mail.smtplib, "SMTP_SSL", FakeSMTP)
    return FakeSMTP


def smtp_settings(**overrides):
    return dev(mail_provider="smtp", smtp_host="smtp.example.org", smtp_from="MEDUSA <no-reply@example.org>",
               smtp_username="fictional-relay", smtp_password="fictional-secret", **overrides)


def test_smtp_provider_uses_starttls_with_verified_context_and_login(fake_smtp):
    settings = smtp_settings()
    provider = mail.provider_from_settings(settings)
    assert provider.name == "smtp"
    asyncio.run(provider.send(mail.reset_message(ADDRESS, LINK, "en", settings)))
    [client] = fake_smtp.instances
    assert (client.host, client.port) == ("smtp.example.org", 587)
    names = [call[0] for call in client.calls]
    assert names == ["starttls", "login", "send", "quit"]
    context = client.calls[0][1]
    assert context.check_hostname and context.verify_mode.name == "CERT_REQUIRED"
    assert client.calls[1][1:] == ("fictional-relay", "fictional-secret")
    sent = client.calls[2][1]
    assert sent["To"] == ADDRESS and sent["From"] == "MEDUSA <no-reply@example.org>"
    assert sent["Subject"] == "Password change request"
    assert LINK in sent.get_content() and "30 minutes" in sent.get_content()


def test_smtp_ssl_mode_connects_with_tls_and_skips_starttls(fake_smtp):
    settings = smtp_settings(smtp_security="ssl", smtp_port=465)
    asyncio.run(mail.provider_from_settings(settings).send(mail.reset_message(ADDRESS, LINK, "ta", settings)))
    [client] = fake_smtp.instances
    assert client.port == 465 and client.context is not None
    assert [call[0] for call in client.calls] == ["login", "send", "quit"]


def test_smtp_failure_is_logged_without_address_link_or_server_reply(fake_smtp, caplog):
    fake_smtp.fail = True
    settings = smtp_settings()
    with caplog.at_level(logging.DEBUG, logger="medusa.mail"):
        asyncio.run(mail.provider_from_settings(settings).send(mail.reset_message(ADDRESS, LINK, "en", settings)))
    assert "Account email delivery failed" in caplog.text
    assert ADDRESS not in caplog.text and "token" not in caplog.text and "rejected" not in caplog.text


def test_file_provider_writes_json_message(tmp_path):
    settings = dev(mail_provider="file", mail_outbox_dir=str(tmp_path))
    asyncio.run(mail.provider_from_settings(settings).send(mail.reset_message(ADDRESS, LINK, "si", settings)))
    [written] = list(tmp_path.glob("*.json"))
    message = json.loads(written.read_text(encoding="utf-8"))
    assert message["to"] == ADDRESS and LINK in message["body"]
    assert message["subject"] == mail.RESET_TEMPLATES["si"][0]


@pytest.mark.parametrize("language", ["en", "si", "ta"])
def test_reset_wording_is_neutral_and_complete(language):
    message = mail.reset_message(ADDRESS, LINK, language, dev(password_reset_ttl_minutes=15))
    assert LINK in message.body and "15" in message.body and "MEDUSA" in message.body
    for word in ("abuse", "harass", "evidence", "police", "safety", "victim"):
        assert word not in (message.subject + message.body).lower()


def test_unknown_language_falls_back_to_english():
    assert mail.reset_message(ADDRESS, LINK, "xx", dev()).subject == "Password change request"


@pytest.mark.parametrize(("overrides", "error"), [
    ({"app_env": "production", "cors_origins": "https://medusa.example.org"}, "restricted to development"),
    ({"app_env": "production", "cors_origins": "https://medusa.example.org", "mail_provider": "file"},
     "restricted to development"),
    ({"mail_provider": "smtp"}, "Set SMTP_HOST and SMTP_FROM"),
    ({"mail_provider": "smtp", "smtp_host": "smtp.example.org"}, "Set SMTP_HOST and SMTP_FROM"),
    ({"public_app_url": "localhost:5173"}, "absolute origin"),
    ({"public_app_url": "http://localhost:5173/app"}, "absolute origin"),
    ({"public_app_url": "https://user:pw@medusa.example.org"}, "absolute origin"),
    ({"app_env": "production", "cors_origins": "https://medusa.example.org", "mail_provider": "disabled",
      "public_app_url": "http://medusa.example.org"}, "HTTPS outside development"),
])
def test_settings_refuse_unsafe_mail_configuration(overrides, error):
    with pytest.raises(ValidationError, match=error):
        dev(**overrides)


def test_reset_links_default_to_first_allowed_origin():
    assert dev(cors_origins="http://localhost:5173,http://127.0.0.1:5173").app_url == "http://localhost:5173"
    assert dev(public_app_url="https://medusa.example.org/").app_url == "https://medusa.example.org"
