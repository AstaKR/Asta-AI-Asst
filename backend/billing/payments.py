"""Plan purchases: 30 days for one payment on Razorpay's hosted page (Payment Links, plain REST).

The browser's word is never taken for a payment. A plan changes only after Razorpay itself says the link is
paid, either in a signed webhook or when we fetch the link (so it also works before a webhook is set up).
"""

from __future__ import annotations

import logging
import uuid
from datetime import timedelta

import httpx
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from integrations import secrets

from .models import Payment, Plan, Subscription

log = logging.getLogger(__name__)

API = "https://api.razorpay.com"
PLAN_DAYS = 30
LINK_MINUTES = 60
REUSE_MINUTES = 30
CHECK_DAYS = 3
JUST_PAID_MINUTES = 10


class PaymentError(Exception):
    """Razorpay did not accept the request or could not be reached."""


def configured() -> bool:
    return bool(secrets.get("razorpay_key_id") and secrets.get("razorpay_key_secret"))


def test_mode() -> bool:
    return secrets.get("razorpay_key_id").startswith("rzp_test_")


def available_to(user) -> bool:
    """Razorpay's test cards are public, so with a test key only administrators may buy on a live server."""
    return configured() and (not test_mode() or settings.DEBUG or user.is_staff)


def buyable_plans():
    return Plan.objects.filter(active=True, is_default=False, counter_monthly_minutes=0, price_inr_month__gt=0)


def given_by_admin(user) -> bool:
    """A paid tier without an end date. Buying would replace it with one that ends."""
    sub = Subscription.objects.select_related("plan").filter(user=user, expires_at__isnull=True).first()
    return bool(sub and sub.plan.active and not sub.plan.is_default)


def _call(method: str, path: str, **kwargs) -> dict:
    auth = (secrets.get("razorpay_key_id"), secrets.get("razorpay_key_secret"))
    try:
        with httpx.Client(base_url=API, timeout=settings.PROVIDER_TIMEOUT_SECONDS, auth=auth) as client:
            res = client.request(method, path, **kwargs)
    except httpx.HTTPError as exc:
        raise PaymentError("Could not reach the payment provider. Try again in a minute.") from exc
    if res.status_code >= 300:
        log.warning("razorpay %s %s answered %s", method, path, res.status_code)
        raise PaymentError("The payment provider did not accept the request.")
    try:
        data = res.json()
    except ValueError as exc:
        raise PaymentError("The payment provider sent an unexpected reply.") from exc
    if not isinstance(data, dict):
        raise PaymentError("The payment provider sent an unexpected reply.")
    return data


def checkout(user, plan: Plan, return_url: str) -> Payment:
    """A payment page for this plan. A recent unpaid one is reused, so a double click makes one link."""
    now = timezone.now()
    recent = Payment.objects.filter(
        user=user, plan=plan, amount_inr=plan.price_inr_month, status=Payment.Status.CREATED, test=test_mode(), created_at__gt=now - timedelta(minutes=REUSE_MINUTES)
    ).first()
    if recent:
        return recent
    reference = uuid.uuid4().hex
    data = _call(
        "POST",
        "/v1/payment_links",
        json={
            "amount": plan.price_inr_month * 100,
            "currency": "INR",
            "accept_partial": False,
            "expire_by": int((now + timedelta(minutes=LINK_MINUTES)).timestamp()),
            "reference_id": reference,
            "description": f"Asta Talk {plan.name}, {PLAN_DAYS} days",
            "notify": {"sms": False, "email": False},
            "reminder_enable": False,
            "callback_url": return_url,
            "callback_method": "get",
        },
    )
    link_id, url = data.get("id"), data.get("short_url")
    if not isinstance(link_id, str) or not isinstance(url, str) or not url.startswith("https://"):
        raise PaymentError("The payment provider sent an unexpected reply.")
    return Payment.objects.create(user=user, plan=plan, amount_inr=plan.price_inr_month, days=PLAN_DAYS, reference=reference, link_id=link_id, url=url, test=test_mode())


def _payment_id(link: dict) -> str:
    items = link.get("payments")
    items = items if isinstance(items, list) else [items]
    return next((str(p.get("payment_id") or p.get("id") or "") for p in items if isinstance(p, dict)), "")


def settle(link: dict, payment_id: str = "") -> bool:
    """Bring our record in line with Razorpay's link. True only the one time it turns into a paid plan."""
    status = link.get("status")
    with transaction.atomic():
        pay = Payment.objects.select_for_update().filter(link_id=str(link.get("id") or "-")).first()
        if pay is None or pay.status == Payment.Status.PAID:
            return False
        if status in ("expired", "cancelled"):
            pay.status = Payment.Status.CLOSED
            pay.save(update_fields=["status"])
            return False
        if status != "paid":
            return False
        if link.get("currency") != "INR" or int(link.get("amount_paid") or 0) < pay.amount_inr * 100:
            log.error("razorpay link %s is paid with an unexpected amount", pay.link_id)
            return False
        pay.status = Payment.Status.PAID
        pay.payment_id = (payment_id or _payment_id(link))[:40]
        pay.paid_at = timezone.now()
        if pay.user_id:
            pay.access_until = _extend(pay)
        pay.save(update_fields=["status", "payment_id", "paid_at", "access_until"])
    return True


def _extend(pay: Payment):
    """Give the paid days, on top of what is left. Days left on another plan are carried over by their value."""
    get_user_model().objects.select_for_update().get(pk=pay.user_id)  # two payments at once wait for each other
    now = timezone.now()
    sub = Subscription.objects.select_related("plan").filter(user_id=pay.user_id).first()
    left = timedelta()
    if sub and sub.plan.active and not sub.plan.is_default:
        if sub.expires_at is None and sub.plan_id == pay.plan_id:
            return None  # an administrator gave this plan without an end in the meantime
        if sub.expires_at and sub.expires_at > now:
            left = sub.expires_at - now
            if sub.plan_id != pay.plan_id:
                left = left * sub.plan.price_inr_month / pay.amount_inr
    until = now + timedelta(days=pay.days) + left
    Subscription.objects.update_or_create(user_id=pay.user_id, defaults={"plan": pay.plan, "expires_at": until, "assigned_by": None, "note": ""})
    return until


def check(user) -> bool:
    """Ask Razorpay about this user's open payments. True when the newest one was paid in the last minutes,
    whether we learned it now or the webhook was first."""
    open_ = Payment.objects.filter(user=user, status=Payment.Status.CREATED, test=test_mode(), created_at__gt=timezone.now() - timedelta(days=CHECK_DAYS))
    for pay in open_[:3]:
        settle(_call("GET", f"/v1/payment_links/{pay.link_id}"))
    newest = Payment.objects.filter(user=user).first()
    return bool(newest and newest.status == Payment.Status.PAID and newest.paid_at > timezone.now() - timedelta(minutes=JUST_PAID_MINUTES))


def apply_webhook(event: dict) -> None:
    """`payment_link.*` events; the signature has already been checked."""
    payload = event.get("payload") or {}
    link = (payload.get("payment_link") or {}).get("entity") or {}
    settle(link, str(((payload.get("payment") or {}).get("entity") or {}).get("id") or ""))
