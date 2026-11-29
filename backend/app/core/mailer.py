"""Sends email. Development prints it; production uses SMTP; tests read the outbox."""

import asyncio
import logging
import smtplib
from email.message import EmailMessage

log = logging.getLogger("interval.mail")


class ConsoleMailer:
    async def send(self, to: str, subject: str, text: str) -> None:
        print(f"\n--- email to {to}: {subject}\n{text}\n---", flush=True)


class MemoryMailer:
    def __init__(self):
        self.outbox: list[dict] = []

    async def send(self, to: str, subject: str, text: str) -> None:
        self.outbox.append({"to": to, "subject": subject, "text": text})


class SmtpMailer:
    def __init__(self, settings):
        self._s = settings
        self._tasks: set[asyncio.Task] = set()

    async def send(self, to: str, subject: str, text: str) -> None:
        # In the background: waiting for SMTP would make "account exists" answers slower
        # than "no such account" ones, and that timing would leak who has an account.
        task = asyncio.create_task(self._deliver(to, subject, text))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    async def _deliver(self, to: str, subject: str, text: str) -> None:
        try:
            await asyncio.to_thread(self._send, to, subject, text)
        except (OSError, smtplib.SMTPException):
            log.exception("email could not be sent")  # no address or link in the log

    def _send(self, to, subject, text):
        msg = EmailMessage()
        msg["From"], msg["To"], msg["Subject"] = self._s.mail_from, to, subject
        msg.set_content(text)
        with smtplib.SMTP(self._s.smtp_host, self._s.smtp_port, timeout=10) as smtp:
            smtp.starttls()
            if self._s.smtp_user:
                smtp.login(self._s.smtp_user, self._s.smtp_password)
            smtp.send_message(msg)
