"""Plan usage for a business counter (status rules and caps are added with the counter endpoints)."""

from __future__ import annotations

from datetime import datetime

from django.db.models import Sum

from quick.models import QuickUsage

from .models import Business


def minutes_used(business: Business, start: datetime, end: datetime) -> float:
    """Speech minutes the business's tablets used in [start, end). Counted from QuickUsage rows of its service user."""
    seconds = (
        QuickUsage.objects.filter(user=business.service_user, created_at__gte=start, created_at__lt=end).aggregate(s=Sum("stt_seconds"))["s"]
        or 0
    )
    return round(seconds / 60, 2)
