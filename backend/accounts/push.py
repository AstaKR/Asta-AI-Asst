"""Wakes a phone for an incoming call through Expo's push service (which relays to Google's FCM on Android).

Best effort: a failed push never blocks or fails the call; the app still sees the call by polling when it is open.
Notification text carries only the caller's display name, never call content.
"""

from __future__ import annotations

import logging

import httpx
from django.conf import settings

from .models import PushDevice

log = logging.getLogger(__name__)
EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


def valid_token(token: str) -> bool:
    return token.startswith(("ExponentPushToken[", "ExpoPushToken[")) and token.endswith("]") and len(token) < 200


def send_push(user, title: str, body: str, data: dict | None = None) -> None:
    if not settings.PUSH_ENABLED:
        return
    tokens = list(PushDevice.objects.filter(user=user).values_list("token", flat=True))
    if not tokens:
        return
    messages = [
        {
            "to": t,
            "title": title,
            "body": body,
            "data": data or {},
            "sound": "default",
            "priority": "high",
            "channelId": "calls",
            "ttl": 30,  # an unanswered call is stale after about half a minute
        }
        for t in tokens
    ]
    try:
        resp = httpx.post(EXPO_PUSH_URL, json=messages, headers={"accept": "application/json"}, timeout=5)
        if resp.status_code >= 400:
            log.warning("Expo push refused: HTTP %s", resp.status_code)
            return
        # Drop tokens the phone no longer accepts (app uninstalled).
        for token, ticket in zip(tokens, resp.json().get("data", [])):
            if ticket.get("status") == "error" and (ticket.get("details") or {}).get("error") == "DeviceNotRegistered":
                PushDevice.objects.filter(token=token).delete()
    except Exception as exc:  # network trouble, bad JSON: never break the call
        log.warning("Push failed: %s", type(exc).__name__)
