"""Bounded operational counters. Never store request data or exception text."""
import logging
import time

from django.core.cache import cache
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

log = logging.getLogger("asta.monitoring")
EVENTS = ("login_rejected", "login_error", "translation_error", "api_error", "web_crash", "mobile_crash")
WINDOW = 300
BUCKETS = 12
TTL = WINDOW * BUCKETS


def key(event, slot):
    return f"ops:v1:{event}:{slot}"


def record(event):
    now = int(time.time())
    bucket = key(event, now // WINDOW)
    try:
        if not cache.add(bucket, 1, timeout=TTL):
            cache.incr(bucket)
        cache.set(key(event, "last"), now, timeout=TTL)
    except Exception:
        # Monitoring must never replace the application's original response.
        log.warning("monitoring_write_failed event=%s", event)


class FailureMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        status = response.status_code
        if status < 400 or not request.path_info.startswith("/api/"):
            return response
        login = request.path_info == "/api/auth/login/" and request.method == "POST"
        if status >= 500:
            match = getattr(request, "resolver_match", None)
            if login:
                event = "login_error"
            elif match and match.url_name in {"quick-text", "quick-speech", "quick-speak"}:
                event = "translation_error"
            else:
                event = "api_error"
            log.warning("api_failure event=%s status=%d", event, status)
            record(event)
        elif login and status in (400, 401, 403, 429):
            record("login_rejected")
        return response


class ClientCrashView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "client_crash"

    def post(self, request):
        if request.data == {"platform": "web"}:
            record("web_crash")
        elif request.data == {"platform": "mobile"}:
            record("mobile_crash")
        else:
            return Response(status=400)
        return Response(status=204)


class MonitoringView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        now = int(time.time())
        latest = now // WINDOW
        slots = range(latest - BUCKETS + 1, latest + 1)
        try:
            values = cache.get_many([key(event, slot) for event in EVENTS for slot in (*slots, "last")])
        except Exception:
            return Response({"detail": "Monitoring data unavailable."}, status=503)
        events = {}
        for event in EVENTS:
            counts = [values.get(key(event, slot), 0) for slot in slots]
            events[event] = {"count": sum(counts), "last": values.get(key(event, "last")) if any(counts) else None}
        return Response({"since": slots.start * WINDOW, "checked": now, "events": events},
                        headers={"Cache-Control": "no-store"})
