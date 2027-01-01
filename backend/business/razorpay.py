"""Razorpay subscriptions over plain REST (no SDK): create a subscription, verify and apply webhooks."""

from __future__ import annotations

import hashlib
import hmac
from datetime import datetime, timedelta, timezone as dt_tz

import httpx
from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from billing import payments
from billing.models import Plan
from integrations import secrets

from .limits import GRACE_DAYS
from .models import Business, WebhookEvent

API = "https://api.razorpay.com"


class ProviderError(Exception):
    """Razorpay did not accept the request or could not be reached."""


def create_subscription(plan: Plan, business: Business) -> dict:
    """Start a monthly subscription; returns {"subscription_id", "short_url"} (the owner pays on short_url)."""
    body = {"plan_id": plan.razorpay_plan_id, "total_count": 120, "customer_notify": 1, "notes": {"business_id": str(business.id), "business": business.name[:60]}}
    try:
        with httpx.Client(base_url=API, timeout=settings.PROVIDER_TIMEOUT_SECONDS, auth=(secrets.get("razorpay_key_id"), secrets.get("razorpay_key_secret"))) as client:
            res = client.post("/v1/subscriptions", json=body)
    except httpx.HTTPError as exc:
        raise ProviderError("Could not reach the payment provider.") from exc
    if res.status_code >= 300:
        raise ProviderError("The payment provider did not accept the request.")
    try:
        data = res.json()
        return {"subscription_id": data["id"], "short_url": data["short_url"]}
    except (ValueError, KeyError, TypeError) as exc:
        raise ProviderError("The payment provider sent an unexpected reply.") from exc


def verify_signature(body: bytes, signature: str, secret: str) -> bool:
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), signature.encode())


def _entity(event: dict) -> dict:
    return event.get("payload", {}).get("subscription", {}).get("entity", {}) or {}


def apply_event(event: dict, event_id: str) -> bool:
    """Apply one webhook event once. False when this event id was already applied.

    The "seen" marker and the change commit together: if applying fails, the marker is rolled back so
    Razorpay's retry of the same event is applied rather than dropped."""
    try:
        with transaction.atomic():
            WebhookEvent.objects.create(event_id=event_id)
            _apply(event)
    except IntegrityError:
        return False
    return True


def _find_business(entity: dict) -> Business | None:
    """By subscription id, else by the business id we put in the subscription's notes (an old subscription
    keeps renewing even after the owner started a new checkout)."""
    qs = Business.objects.select_for_update().select_related("plan")
    if entity.get("id"):
        biz = qs.filter(razorpay_subscription_id=entity["id"]).first()
        if biz:
            return biz
    notes = entity.get("notes") or {}
    bid = notes.get("business_id") if isinstance(notes, dict) else None
    return qs.filter(id=int(bid)).first() if str(bid or "").isdigit() else None


def _apply(event: dict) -> None:
    if str(event.get("event", "")).startswith("payment_link."):
        return payments.apply_webhook(event)
    entity = _entity(event)
    biz = _find_business(entity)
    if biz is None:
        return
    name = event.get("event", "")
    now = timezone.now()
    if name in ("subscription.activated", "subscription.charged"):
        end = entity.get("current_end")
        # No end date from Razorpay: allow a month rather than an access that never expires.
        new_end = datetime.fromtimestamp(end, dt_tz.utc) if end else now + timedelta(days=31)
        if biz.period_end is None or new_end > biz.period_end:
            biz.period_end = new_end
        plan = Plan.objects.filter(razorpay_plan_id=entity.get("plan_id", "")).exclude(razorpay_plan_id="").first()
        if plan:
            biz.plan = plan
        biz.status = Business.Status.ACTIVE
        biz.grace_until = None
        biz.razorpay_subscription_id = entity.get("id") or biz.razorpay_subscription_id
        biz.save(update_fields=["period_end", "plan", "status", "grace_until", "razorpay_subscription_id"])
    elif name in ("subscription.halted", "subscription.pending"):
        if biz.status == Business.Status.ACTIVE:
            biz.status = Business.Status.GRACE
            biz.grace_until = now + timedelta(days=GRACE_DAYS)
            biz.save(update_fields=["status", "grace_until"])
    elif name in ("subscription.cancelled", "subscription.completed"):
        # Paid access runs to period_end and then stops: no grace period for a deliberate cancel.
        if biz.period_end:
            biz.grace_until = biz.period_end
            biz.save(update_fields=["grace_until"])
    # unknown events are ignored.
