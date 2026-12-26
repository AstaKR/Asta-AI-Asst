"""Server-side Twilio Verify integration. No SMS codes are stored or logged."""
import re
from datetime import timedelta

import httpx
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone
from rest_framework.exceptions import APIException, Throttled, ValidationError

from telephony.numbers import InvalidNumber, normalize
from .models import PhoneChallenge, PhoneNumber


class SMSUnavailable(APIException):
    status_code = 503
    default_detail = "SMS verification is unavailable. You can still call by username."


class AlreadyLinked(APIException):
    status_code = 409
    default_detail = "This number is already linked to another account. Contact support."


def configured():
    return bool(settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN
                and settings.TWILIO_VERIFY_SERVICE_SID and settings.SMS_DAILY_LIMIT > 0
                and settings.SMS_ALLOWED_PREFIXES)


def _number(data):
    try:
        number = normalize(str(data.get("number", "")) if isinstance(data, dict) else "")
    except InvalidNumber as exc:
        raise ValidationError({"detail": str(exc)}) from exc
    if not configured():
        raise SMSUnavailable()
    if not any(number.startswith(prefix) for prefix in settings.SMS_ALLOWED_PREFIXES):
        raise ValidationError({"detail": "SMS verification is not available in this region."})
    return number


def _post(action, fields):
    url = f"https://verify.twilio.com/v2/Services/{settings.TWILIO_VERIFY_SERVICE_SID}/{action}"
    try:
        response = httpx.post(url, data=fields, timeout=10,
                              auth=(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN))
        if response.status_code == 429:
            raise Throttled(wait=60)
        if action == "VerificationCheck" and response.status_code in (400, 404):
            raise ValidationError({"detail": "Invalid or expired code. Request a new one."})
        response.raise_for_status()
        result = response.json()
        if not isinstance(result, dict):
            raise SMSUnavailable()
        return result
    except (httpx.HTTPError, ValueError):
        raise SMSUnavailable() from None


def _limit(key, maximum, seconds):
    if cache.add(key, 1, timeout=seconds):
        return
    try:
        count = cache.incr(key)
    except ValueError:
        raise Throttled(wait=60) from None
    if count > maximum:
        raise Throttled(detail="SMS request limit reached. Try again later.")


def start(user, data):
    number = _number(data)
    if not cache.add("sms:cooldown:" + number, 1, timeout=60):
        raise Throttled(wait=60)
    _limit("sms:hour:" + number, 5, 3600)
    _limit("sms:day", settings.SMS_DAILY_LIMIT, 86400)
    # Reserve first. A late response cannot replace a newer request or undo removal.
    with transaction.atomic():
        get_user_model().objects.select_for_update().get(pk=user.pk)
        PhoneChallenge.objects.filter(user=user).delete()
        challenge = PhoneChallenge.objects.create(user=user, number=number, sid="",
                                                   expires_at=timezone.now() + timedelta(minutes=10))
    result = _post("Verifications", {"To": number, "Channel": "sms"})
    sid = result.get("sid")
    if (result.get("status") != "pending" or result.get("to") != number
            or not isinstance(sid, str) or not re.fullmatch(r"VE[0-9a-fA-F]{32}", sid)):
        raise SMSUnavailable()
    if not PhoneChallenge.objects.filter(pk=challenge.pk).update(sid=sid):
        raise ValidationError({"detail": "This request was cancelled. Use the latest code."})
    return number


def confirm(user, data):
    number = _number(data)
    code = data.get("code")
    if not isinstance(code, str) or not re.fullmatch(r"[0-9]{4,10}", code):
        raise ValidationError({"detail": "Enter the code sent by SMS."})
    pending = PhoneChallenge.objects.filter(user=user, number=number, expires_at__gt=timezone.now()).exclude(sid="")
    challenge = pending.first()
    if not challenge or not pending.filter(pk=challenge.pk, attempts__lt=5).update(attempts=F("attempts") + 1):
        raise ValidationError({"detail": "Request a new code for this number."})
    result = _post("VerificationCheck", {"VerificationSid": challenge.sid, "Code": code})
    if result.get("status") != "approved" or result.get("sid") != challenge.sid or result.get("to") != number:
        raise ValidationError({"detail": "The code was not accepted. Try again."})
    try:
        with transaction.atomic():
            deleted, _ = PhoneChallenge.objects.filter(pk=challenge.pk, user=user, expires_at__gt=timezone.now()).delete()
            if not deleted:
                raise ValidationError({"detail": "Request a new code."})
            now = timezone.now()
            PhoneNumber.objects.update_or_create(user=user, defaults={"number": number, "verified_at": now, "claimed_at": now})
    except IntegrityError:
        raise AlreadyLinked() from None


def remove(user):
    PhoneChallenge.objects.filter(user=user).delete()
    PhoneNumber.objects.filter(user=user).delete()
