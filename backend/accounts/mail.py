"""Emailed one-time codes: confirm an address is yours, and reset a forgotten password.

Only an HMAC of each code is stored. Codes are short-lived, single-use and limited per address.
"""

from __future__ import annotations

import hashlib
import hmac
import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.utils import timezone

log = logging.getLogger(__name__)

VERIFY = "verify"
RESET = "reset"


class InvalidEmail(ValueError):
    pass


def normalize_email(raw: str) -> str:
    email = (raw or "").strip().lower()
    try:
        validate_email(email)
    except ValidationError as exc:
        raise InvalidEmail("Enter a valid email address.") from exc
    return email


def mask_email(email: str) -> str:
    name, _, domain = email.partition("@")
    return f"{name[:1]}{'*' * max(len(name) - 1, 2)}@{domain}"


def email_configured() -> bool:
    """True when this server can send mail: an SMTP host is set, or another backend (console in development) is chosen."""
    return bool(settings.EMAIL_HOST) or settings.EMAIL_BACKEND != "django.core.mail.backends.smtp.EmailBackend"


def key(purpose: str, email: str) -> str:
    return f"{purpose}:{email}"


def pending_verification(user):
    from .models import OTPChallenge

    now = timezone.now()
    row = OTPChallenge.objects.filter(owner=user, target__startswith=VERIFY + ":", consumed=False,
                                      expires_at__gt=now).first()
    if not row:
        return None
    email = row.target.split(":", 1)[1]
    return {
        "email": email, "sent_to": mask_email(email),
        "expires_in": max(0, int((row.expires_at - now).total_seconds())),
        "resend_in": max(0, settings.OTP_RESEND_SECONDS - int((now - row.created_at).total_seconds())),
    }


def generate_code() -> str:
    return f"{secrets.randbelow(10**settings.OTP_LENGTH):0{settings.OTP_LENGTH}d}"


def hash_code(target: str, code: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), f"{target}:{code}".encode(), hashlib.sha256).hexdigest()


def expiry():
    return timezone.now() + timedelta(seconds=settings.OTP_TTL_SECONDS)


def send_code(email: str, code: str, purpose: str) -> None:
    minutes = settings.OTP_TTL_SECONDS // 60
    if purpose == VERIFY:
        subject, lead = "Confirm your email for Asta Talk", "Use this code to confirm your email address"
    else:
        subject, lead = "Reset your Asta Talk password", "Use this code to reset your password"
    body = (
        f"{lead}:\n\n    {code}\n\nIt expires in {minutes} minutes. "
        "If you did not ask for it, ignore this email: nothing changes unless the code is used."
    )
    send_mail(subject, body, settings.DEFAULT_FROM_EMAIL, [email], fail_silently=False)
