"""Outbound account email behind a small provider interface.

Only account messages that the user requested are sent (currently password reset). Wording is
neutral because a shared or monitored inbox may be read by someone else.
"""

import asyncio
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import make_msgid
import json
import logging
from pathlib import Path
import smtplib
import ssl
import time
from typing import Protocol
from uuid import uuid4

from app.core.config import Settings

log = logging.getLogger("medusa.mail")


@dataclass(frozen=True)
class Message:
    to: str
    subject: str
    body: str


class MailProvider(Protocol):
    name: str

    async def send(self, message: Message) -> None: ...


class ConsoleMailProvider:
    """Development only: prints the message to the server console instead of sending it."""

    name = "console"

    async def send(self, message: Message) -> None:
        print(f"\n--- MEDUSA development mail (not sent) ---\nSubject: {message.subject}\n\n{message.body}\n---\n", flush=True)


class FileMailProvider:
    """Development and browser tests only: writes each message to a local outbox directory."""

    name = "file"

    def __init__(self, directory: str):
        self.directory = Path(directory)

    def _write(self, message: Message) -> None:
        self.directory.mkdir(parents=True, exist_ok=True)
        stamp = f"{time.time_ns()}-{uuid4().hex[:8]}"
        target = self.directory / f"{stamp}.json"
        target.write_text(json.dumps({"to": message.to, "subject": message.subject, "body": message.body}), encoding="utf-8")

    async def send(self, message: Message) -> None:
        await asyncio.to_thread(self._write, message)


class DisabledMailProvider:
    name = "disabled"

    async def send(self, message: Message) -> None:
        log.warning("Account email is disabled; a requested message was not sent")


class SMTPMailProvider:
    name = "smtp"

    def __init__(self, settings: Settings):
        self.host = settings.smtp_host
        self.port = settings.smtp_port
        self.username = settings.smtp_username
        self.password = settings.smtp_password.get_secret_value()
        self.sender = settings.smtp_from
        self.security = settings.smtp_security
        self.timeout = settings.smtp_timeout_seconds

    def _deliver(self, message: Message) -> None:
        email = EmailMessage()
        email["From"] = self.sender
        email["To"] = message.to
        email["Subject"] = message.subject
        email["Message-ID"] = make_msgid()
        email.set_content(message.body)
        context = ssl.create_default_context()
        if self.security == "ssl":
            client = smtplib.SMTP_SSL(self.host, self.port, timeout=self.timeout, context=context)
        else:
            client = smtplib.SMTP(self.host, self.port, timeout=self.timeout)
        with client:
            if self.security == "starttls":
                client.starttls(context=context)
            if self.username:
                client.login(self.username, self.password)
            client.send_message(email)

    async def send(self, message: Message) -> None:
        try:
            await asyncio.to_thread(self._deliver, message)
        except (OSError, smtplib.SMTPException):
            # Never log the address, link or server reply.
            log.error("Account email delivery failed")


def provider_from_settings(settings: Settings) -> MailProvider:
    if settings.mail_provider == "smtp":
        return SMTPMailProvider(settings)
    if settings.mail_provider == "disabled":
        return DisabledMailProvider()
    if settings.mail_provider == "file":
        return FileMailProvider(settings.mail_outbox_dir)
    return ConsoleMailProvider()


# Draft Sinhala and Tamil wording, pending native-speaker review.
RESET_TEMPLATES = {
    "en": (
        "Password change request",
        "A request was made to choose a new password for your {product} account.\n\n"
        "Open this link within {minutes} minutes to continue. It works once:\n{link}\n\n"
        "If you did not ask for this, you can ignore this message. Your password will not change.\n",
    ),
    "si": (
        "මුරපදය වෙනස් කිරීමේ ඉල්ලීම",
        "ඔබේ {product} ගිණුම සඳහා නව මුරපදයක් තෝරා ගැනීමට ඉල්ලීමක් කරන ලදී.\n\n"
        "ඉදිරියට යාමට මිනිත්තු {minutes}ක් ඇතුළත මෙම සබැඳිය විවෘත කරන්න. එය එක් වරක් පමණක් ක්‍රියා කරයි:\n{link}\n\n"
        "ඔබ මෙය ඉල්ලුවේ නැත්නම් මෙම පණිවිඩය නොසලකා හරින්න. ඔබේ මුරපදය වෙනස් නොවේ.\n",
    ),
    "ta": (
        "கடவுச்சொல் மாற்றக் கோரிக்கை",
        "உங்கள் {product} கணக்கிற்குப் புதிய கடவுச்சொல்லைத் தேர்ந்தெடுக்க ஒரு கோரிக்கை செய்யப்பட்டது.\n\n"
        "தொடர {minutes} நிமிடங்களுக்குள் இந்த இணைப்பைத் திறக்கவும். இது ஒருமுறை மட்டுமே செயல்படும்:\n{link}\n\n"
        "நீங்கள் இதைக் கோரவில்லை என்றால் இந்தச் செய்தியைப் புறக்கணிக்கலாம். உங்கள் கடவுச்சொல் மாறாது.\n",
    ),
}


def reset_message(to: str, link: str, language: str, settings: Settings) -> Message:
    subject, body = RESET_TEMPLATES.get(language, RESET_TEMPLATES["en"])
    return Message(to=to, subject=subject, body=body.format(
        product=settings.mail_product_name, minutes=settings.password_reset_ttl_minutes, link=link,
    ))
