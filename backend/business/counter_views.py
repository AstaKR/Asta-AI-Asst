"""API used by the counter tablet itself (device token, no personal login)."""

import hashlib
import json

from django.conf import settings
from django.contrib.auth.hashers import check_password
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import BaseThrottle, ScopedRateThrottle
from rest_framework.views import APIView

from .auth import DeviceAuthentication, IsCounterDevice, generate_token, hash_secret
from meetings.errors import BudgetExceeded, ProviderError, ProviderRequestError
from integrations import secrets
from quick.views import QuickSpeakView, QuickSpeechView, QuickTextView

from . import razorpay
from .limits import check_business, refresh_status, minutes_this_month
from .models import CounterDevice, PairingCode

MAX_WRONG_CODES = 5
WRONG_CODE_WINDOW_SECONDS = 3600
BUSY = "The translator is busy. Please try again."
MAX_WRONG_PINS = 5
WRONG_PIN_WINDOW_SECONDS = 600


def _client_ip(request) -> str:
    """The caller's address. X-Forwarded-For is only believed when proxies are declared (TRUSTED_PROXIES);
    otherwise anyone could dodge the wrong-code limit by changing that header."""
    return BaseThrottle().get_ident(request) if settings.TRUSTED_PROXIES else request.META.get("REMOTE_ADDR", "")


def _count_failure(key: str, window: int) -> None:
    """Atomic increment (so parallel guesses are all counted)."""
    if not cache.add(key, 1, window):
        try:
            cache.incr(key)
        except ValueError:  # expired between add and incr
            cache.set(key, 1, window)


def _claim_code(record: PairingCode) -> bool:
    """Atomically mark the code used; False if someone else redeemed it first (one code, one tablet)."""
    return PairingCode.objects.filter(pk=record.pk, used_at__isnull=True).update(used_at=timezone.now()) == 1


class PairView(APIView):
    """Exchange a one-time pairing code for a device token (shown once)."""

    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "counter_pair"

    def post(self, request):
        key = f"counter-pair-fail:{_client_ip(request)}"
        if cache.get(key, 0) >= MAX_WRONG_CODES:
            return Response({"detail": "Too many wrong codes. Try again in an hour."}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        code = str(request.data.get("code", "")).strip().upper()
        record = PairingCode.objects.select_related("business__plan").filter(code_hash=hash_secret(code), used_at__isnull=True).first() if code else None
        if record is None or record.expires_at <= timezone.now():
            _count_failure(key, WRONG_CODE_WINDOW_SECONDS)
            return Response({"detail": "That code is not valid or has expired. Ask the owner for a new one."}, status=status.HTTP_400_BAD_REQUEST)
        biz = record.business
        cap = biz.plan.counter_devices if biz.plan else 1
        if biz.devices.filter(revoked_at__isnull=True).count() >= cap:
            return Response({"detail": f"Your plan allows {cap} tablet(s). Remove one first."}, status=status.HTTP_409_CONFLICT)
        with transaction.atomic():
            if not _claim_code(record):
                return Response({"detail": "That code is not valid or has expired. Ask the owner for a new one."}, status=status.HTTP_400_BAD_REQUEST)
            token = generate_token()
            device = CounterDevice.objects.create(business=biz, name=record.device_name, staff_language=record.staff_language, token_hash=hash_secret(token))
        return Response({"token": token, "device": {"id": device.id, "name": device.name}})


def _state(biz) -> dict:
    """Status the tablet shows; unlike translate calls this never raises, so a locked tablet can say why."""
    current = refresh_status(biz)
    cap = biz.plan.counter_monthly_minutes if biz.plan else 0
    return {"status": current, "soft_cap_reached": bool(cap) and minutes_this_month(biz) >= cap}


class ConfigView(APIView):
    authentication_classes = [DeviceAuthentication]
    permission_classes = [IsCounterDevice]

    def get(self, request):
        device = request.auth
        biz = device.business
        return Response(
            {
                "business": {"name": biz.name, "logo_url": biz.logo_url},
                "device": {"id": device.id, "name": device.name},
                "staff_language": device.staff_language,
                "plan": {"voice": True},
                **_state(biz),
            }
        )


def _check_pin(request) -> Response | None:
    """None when the staff PIN is right, otherwise the refusal. Every PIN question shares one count per tablet."""
    device = request.auth
    key = f"counter-pin-fail:{device.id}"
    if cache.get(key, 0) >= MAX_WRONG_PINS:
        return Response({"detail": "Too many wrong PINs. Try again in ten minutes."}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    if not check_password(str(request.data.get("pin", "")), device.business.counter_pin_hash):
        _count_failure(key, WRONG_PIN_WINDOW_SECONDS)
        return Response({"detail": "That PIN is not correct."}, status=status.HTTP_400_BAD_REQUEST)
    cache.delete(key)
    return None


class VerifyPinView(APIView):
    """Unlocks the tablet's settings screen. Five wrong tries lock it for ten minutes."""

    authentication_classes = [DeviceAuthentication]
    permission_classes = [IsCounterDevice]

    def post(self, request):
        device = request.auth
        if not device.business.counter_pin_hash:
            return Response({"detail": "No staff PIN is set. Ask the owner to set one in the Business page."}, status=status.HTTP_400_BAD_REQUEST)
        return _check_pin(request) or Response({"ok": True})


class HeartbeatView(APIView):
    authentication_classes = [DeviceAuthentication]
    permission_classes = [IsCounterDevice]

    def post(self, request):
        device = request.auth
        device.last_seen_at = timezone.now()
        device.save(update_fields=["last_seen_at"])
        return Response({"ok": True, **_state(device.business)})


class _CounterMixin:
    """Runs the quick-translate code as the business's service user; usage is tagged with the tablet."""

    authentication_classes = [DeviceAuthentication]
    permission_classes = [IsCounterDevice]
    throttle_scope = "counter"

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        check_business(request.auth.business)

    def usage_extra(self, request) -> dict:
        return {"device": request.auth}

    def _run(self, fn):
        """Same as the quick views, but every failure is a plain sentence a customer at the counter can read."""
        try:
            response = fn()
        except ProviderRequestError:
            return Response({"detail": "That could not be understood. Please check the chosen language and try again.", "code": "unsupported_text"}, status=422)
        except BudgetExceeded:
            return Response({"detail": BUSY, "code": "provider"}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        except ProviderError:
            return Response({"detail": BUSY, "code": "provider"}, status=status.HTTP_502_BAD_GATEWAY)
        if getattr(response, "data", None) and response.data.get("code") == "no_speech":
            response.data["detail"] = "I did not hear anything. Please speak again."
        return response


class CounterTextView(_CounterMixin, QuickTextView):
    pass


class CounterSpeechView(_CounterMixin, QuickSpeechView):
    pass


class CounterSpeakView(_CounterMixin, QuickSpeakView):
    pass


class RazorpayWebhookView(APIView):
    """Razorpay calls this. No login: the HMAC signature of the raw body is the authentication."""

    authentication_classes: list = []
    permission_classes = [AllowAny]

    def post(self, request):
        raw = request.body
        if not razorpay.verify_signature(raw, request.headers.get("X-Razorpay-Signature", ""), secrets.get("razorpay_webhook_secret")):
            return Response({"detail": "Bad signature."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            event = json.loads(raw)
        except ValueError:
            event = None
        if not isinstance(event, dict):
            return Response({"detail": "Bad body."}, status=status.HTTP_400_BAD_REQUEST)
        event_id = request.headers.get("X-Razorpay-Event-Id") or hashlib.sha256(raw).hexdigest()
        razorpay.apply_event(event, event_id)
        return Response({"ok": True})


class UnpairView(APIView):
    """The tablet gives up its own slot. Needs the staff PIN when one is set."""

    authentication_classes = [DeviceAuthentication]
    permission_classes = [IsCounterDevice]

    def post(self, request):
        device = request.auth
        if device.business.counter_pin_hash and (refused := _check_pin(request)):
            return refused
        device.revoked_at = timezone.now()
        device.save(update_fields=["revoked_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)
