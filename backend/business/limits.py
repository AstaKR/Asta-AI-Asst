"""Business status (trial / active / grace / locked) and monthly minute caps for counter tablets."""

from __future__ import annotations

from datetime import datetime, timedelta

from django.db.models import Sum
from django.utils import timezone
from rest_framework import status as http
from rest_framework.exceptions import APIException

from quick.models import QuickUsage

from .models import Business

GRACE_DAYS = 5
HARD_CAP_FACTOR = 1.5


class BusinessLimit(APIException):
    """The tablet may not translate right now. `code` tells the screen what to show."""

    def __init__(self, code: str, message: str, status_code: int):
        self.code = code
        self.status_code = status_code
        super().__init__({"detail": message, "code": code})


def month_start(now: datetime | None = None) -> datetime:
    now = timezone.localtime(now or timezone.now())
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def minutes_used(business: Business, start: datetime, end: datetime) -> float:
    """Speech minutes the business's tablets used in [start, end). Counted from QuickUsage rows of its service user."""
    seconds = (
        QuickUsage.objects.filter(user=business.service_user, created_at__gte=start, created_at__lt=end).aggregate(s=Sum("stt_seconds"))["s"]
        or 0
    )
    return round(seconds / 60, 2)


def minutes_this_month(business: Business, now: datetime | None = None) -> float:
    now = now or timezone.now()
    return minutes_used(business, month_start(now), now + timedelta(seconds=1))


def refresh_status(business: Business, now: datetime | None = None) -> str:
    """Move the business to the state its dates imply, save it, and return it."""
    now = now or timezone.now()
    before = (business.status, business.grace_until)
    if business.status == Business.Status.TRIAL and now > business.trial_ends_at:
        business.status = Business.Status.LOCKED
    elif business.status in (Business.Status.ACTIVE, Business.Status.GRACE) and business.period_end and now > business.period_end:
        if business.grace_until is None:
            business.grace_until = business.period_end + timedelta(days=GRACE_DAYS)
        business.status = Business.Status.LOCKED if now > business.grace_until else Business.Status.GRACE
    if business.status == Business.Status.GRACE and business.grace_until and now > business.grace_until:
        business.status = Business.Status.LOCKED
    if (business.status, business.grace_until) != before:
        business.save(update_fields=["status", "grace_until"])
    return business.status


def check_business(business: Business, now: datetime | None = None) -> dict:
    """Raise BusinessLimit when the tablet must stop; otherwise return {"status", "soft_cap_reached"}."""
    now = now or timezone.now()
    current = refresh_status(business, now)
    if current == Business.Status.LOCKED:
        raise BusinessLimit("business_locked", "This counter is paused. Please ask the owner to renew the plan.", http.HTTP_402_PAYMENT_REQUIRED)
    cap = business.plan.counter_monthly_minutes if business.plan else 0
    used = minutes_this_month(business, now)
    if cap and used >= cap * HARD_CAP_FACTOR:
        raise BusinessLimit("business_cap", "This month's translation minutes are used up. Please ask the owner to upgrade.", http.HTTP_429_TOO_MANY_REQUESTS)
    return {"status": current, "soft_cap_reached": bool(cap) and used >= cap}
