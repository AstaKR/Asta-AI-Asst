"""API used by the counter tablet itself (device token, no personal login)."""

from django.core.cache import cache
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import BaseThrottle, ScopedRateThrottle
from rest_framework.views import APIView

from .auth import DeviceAuthentication, IsCounterDevice, generate_token, hash_secret
from quick.views import QuickSpeakView, QuickSpeechView, QuickTextView

from .models import CounterDevice, PairingCode

MAX_WRONG_CODES = 5
WRONG_CODE_WINDOW_SECONDS = 3600


class PairView(APIView):
    """Exchange a one-time pairing code for a device token (shown once)."""

    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "counter_pair"

    def post(self, request):
        key = f"counter-pair-fail:{BaseThrottle().get_ident(request)}"
        if cache.get(key, 0) >= MAX_WRONG_CODES:
            return Response({"detail": "Too many wrong codes. Try again in an hour."}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        code = str(request.data.get("code", "")).strip().upper()
        record = PairingCode.objects.select_related("business__plan").filter(code_hash=hash_secret(code), used_at__isnull=True).first() if code else None
        if record is None or record.expires_at <= timezone.now():
            cache.set(key, cache.get(key, 0) + 1, WRONG_CODE_WINDOW_SECONDS)
            return Response({"detail": "That code is not valid or has expired. Ask the owner for a new one."}, status=status.HTTP_400_BAD_REQUEST)
        biz = record.business
        cap = biz.plan.counter_devices if biz.plan else 1
        if biz.devices.filter(revoked_at__isnull=True).count() >= cap:
            return Response({"detail": f"Your plan allows {cap} tablet(s). Remove one first."}, status=status.HTTP_409_CONFLICT)
        token = generate_token()
        device = CounterDevice.objects.create(business=biz, name=record.device_name, staff_language=record.staff_language, token_hash=hash_secret(token))
        record.used_at = timezone.now()
        record.save(update_fields=["used_at"])
        return Response({"token": token, "device": {"id": device.id, "name": device.name}})


class HeartbeatView(APIView):
    authentication_classes = [DeviceAuthentication]
    permission_classes = [IsCounterDevice]

    def post(self, request):
        device = request.auth
        device.last_seen_at = timezone.now()
        device.save(update_fields=["last_seen_at"])
        return Response({"ok": True})


class _CounterMixin:
    """Runs the quick-translate code as the business's service user; usage is tagged with the tablet."""

    authentication_classes = [DeviceAuthentication]
    permission_classes = [IsCounterDevice]
    throttle_scope = "counter"

    def usage_extra(self, request) -> dict:
        return {"device": request.auth}


class CounterTextView(_CounterMixin, QuickTextView):
    pass


class CounterSpeechView(_CounterMixin, QuickSpeechView):
    pass


class CounterSpeakView(_CounterMixin, QuickSpeakView):
    pass
