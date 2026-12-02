"""Sending email. Two implementations behind one interface, chosen by MAIL_PROVIDER:

- ConsoleMailer: writes the email to the log (development, tests, or before you pick a provider)
- SmtpMailer: any provider that offers SMTP (Brevo, Resend, Zoho, Amazon SES, Gmail with an app password)

Emails are sent after the response (FastAPI BackgroundTasks), so a slow mail server never slows the page and
response times don't reveal whether an account exists.
"""
import asyncio
import logging
import smtplib
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import make_msgid
from html import escape
from typing import Protocol

from app.core.config import Settings

log = logging.getLogger(__name__)


@dataclass
class Email:
    to: str
    subject: str
    text: str
    html: str


class Mailer(Protocol):
    async def send(self, email: Email) -> None: ...


class ConsoleMailer:
    def __init__(self) -> None:
        self.outbox: list[Email] = []  # tests read this

    async def send(self, email: Email) -> None:
        self.outbox.append(email)
        log.info("email (console mode, not delivered)",
                 extra={"extra_fields": {"to": email.to, "subject": email.subject, "body": email.text}})


class SmtpMailer:
    def __init__(self, s: Settings):
        self.s = s

    def _send_sync(self, email: Email) -> None:
        msg = EmailMessage()
        msg["From"], msg["To"], msg["Subject"] = self.s.mail_from, email.to, email.subject
        msg["Message-ID"] = make_msgid(domain=self.s.mail_from.rsplit("@", 1)[-1].rstrip(">") or None)
        msg.set_content(email.text)
        msg.add_alternative(email.html, subtype="html")
        ctx = ssl.create_default_context()
        smtp_cls = smtplib.SMTP_SSL if self.s.smtp_security == "ssl" else smtplib.SMTP
        kwargs = {"context": ctx} if self.s.smtp_security == "ssl" else {}
        with smtp_cls(self.s.smtp_host, self.s.smtp_port, timeout=15, **kwargs) as smtp:
            if self.s.smtp_security == "starttls":
                smtp.starttls(context=ctx)
            if self.s.smtp_username:
                smtp.login(self.s.smtp_username, self.s.smtp_password)
            smtp.send_message(msg)

    async def send(self, email: Email) -> None:
        try:
            await asyncio.to_thread(self._send_sync, email)
            log.info("email sent", extra={"extra_fields": {"subject": email.subject}})
        except Exception:  # never crash a request because the mail server is down; it's logged for the operator
            log.exception("email failed", extra={"extra_fields": {"subject": email.subject}})


def build_mailer(s: Settings) -> Mailer:
    if s.mail_provider == "smtp" and not s.smtp_host:
        log.warning("MAIL_PROVIDER=smtp but SMTP_HOST is empty: emails will only be logged until it's set")
    return SmtpMailer(s) if s.smtp_ready else ConsoleMailer()


# --- Messages ---------------------------------------------------------------------------------
_SAFETY = "ScamShield will never ask for your OTP, PIN or password by phone, SMS or email."


def _html(title: str, paragraphs: list[str], button: tuple[str, str] | None = None) -> str:
    body = "".join(f'<p style="margin:0 0 14px">{p}</p>' for p in paragraphs)
    if button:
        label, url = button
        body += (f'<p style="margin:22px 0"><a href="{escape(url)}" style="background:#1A4FD6;color:#fff;'
                 f'padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">{escape(label)}</a></p>'
                 f'<p style="margin:0 0 14px;font-size:13px;color:#555">Or copy this link: {escape(url)}</p>')
    return (f'<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1b1f2a;max-width:520px">'
            f'<h2 style="font-size:20px;margin:0 0 16px">{escape(title)}</h2>{body}'
            f'<p style="margin:24px 0 0;font-size:13px;color:#555">{_SAFETY}</p></div>')


def reset_email(to: str, name: str | None, link: str, minutes: int) -> Email:
    hello = f"Hi {name.split()[0]}," if name else "Hi,"
    lines = [hello, "We got a request to reset the password for your ScamShield account.",
             f"This link works once and expires in {minutes} minutes.",
             "If you didn't ask for this, you can ignore this email. Your password won't change."]
    text = "\n\n".join([*lines[:2], f"Reset your password: {link}", *lines[2:], _SAFETY])
    return Email(to=to, subject="Reset your ScamShield password", text=text,
                 html=_html("Reset your password", [escape(x) for x in lines], ("Choose a new password", link)))


def password_changed_email(to: str, name: str | None, support: str) -> Email:
    hello = f"Hi {name.split()[0]}," if name else "Hi,"
    lines = [hello, "The password for your ScamShield account was just changed, and you were signed out on other devices.",
             f"If this wasn't you, reset your password straight away and contact us{f' at {support}' if support else ''}."]
    return Email(to=to, subject="Your ScamShield password was changed", text="\n\n".join([*lines, _SAFETY]),
                 html=_html("Your password was changed", [escape(x) for x in lines]))
