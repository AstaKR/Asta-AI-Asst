"""Razorpay subscriptions over plain REST (no SDK): create a subscription, verify and apply webhooks."""

from __future__ import annotations

import hashlib
import hmac
from datetime import datetime, timedelta, timezone as dt_tz

import httpx
from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from billing.models import Plan

from .limits import GRACE_DAYS
from .models import Business, WebhookEvent

API = "https://api.razorpay.com"


class ProviderError(Exception):
    """Razorpay did not accept the request or could not be reached."""


def create_subscription(plan: Plan, business: Business) -> dict:
    """Start a monthly subscription; returns {"subscription_id", "short_url"} (the owner pays on short_url)."""
    body = {"plan_id": plan.razorpay_plan_id, "total_count": 120, "customer_notify": 1, "notes": {"business_id": str(business.id), "business": business.name[:60]}}
    try:
        with httpx.Client(base_url=API, timeout=settings.PROVIDER_TIMEOUT_SECONDS, auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET)) as client:
            res = client.post("/v1/subscriptions", json=body)
    except httpx.HTTPError as exc:
        raise ProviderError("Could not reach the payment provider.") from exc
    if res.status_code >= 300:
        raise ProviderError("The payment provider did not accept the request.")
    data = res.json()
    return {"subscription_id": data["id"], "short_url": data["short_url"]}


def verify_signature(body: bytes, signature: str, secret: str) -> bool:
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


def _entity(event: dict) -> dict:
    return event.get("payload", {}).get("subscription", {}).get("entity", {}) or {}


def apply_event(event: dict, event_id: str) -> bool:
    """Apply one webhook event once. False when this event id was already seen."""
    try:
        with transaction.atomic():
            WebhookEvent.objects.create(event_id=event_id)
    except IntegrityError:
        return False
    entity = _entity(event)
    biz = Business.objects.select_related("plan").filter(razorpay_subscription_id=entity.get("id", "")).first() if entity.get("id") else None
    if biz is None:
        return True
    name = event.get("event", "")
    now = timezone.now()
    if name in ("subscription.activated", "subscription.charged"):
        end = entity.get("current_end")
        if end:
            new_end = datetime.fromtimestamp(end, dt_tz.utc)
            if biz.period_end is None or new_end > biz.period_end:
                biz.period_end = new_end
        plan = Plan.objects.filter(razorpay_plan_id=entity.get("plan_id", "")).exclude(razorpay_plan_id="").first()
        if plan:
            biz.plan = plan
        biz.status = Business.Status.ACTIVE
        biz.grace_until = None
        biz.save()
    elif name in ("subscription.halted", "subscription.pending"):
        if biz.status == Business.Status.ACTIVE:
            biz.status = Business.Status.GRACE
            biz.grace_until = now + timedelta(days=GRACE_DAYS)
            biz.save(update_fields=["status", "grace_until"])
    # cancelled / completed: access simply runs to period_end; unknown events are ignored.
    return True
