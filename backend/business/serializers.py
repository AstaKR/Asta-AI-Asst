import re

from rest_framework import serializers

from meetings.languages import VOICE_LANGUAGES

from .models import Business, CounterDevice


class BusinessCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120, trim_whitespace=True)


class PairingCodeSerializer(serializers.Serializer):
    device_name = serializers.CharField(max_length=80, trim_whitespace=True)
    staff_language = serializers.ChoiceField(choices=list(VOICE_LANGUAGES), default="en")


class PinSerializer(serializers.Serializer):
    pin = serializers.CharField()

    def validate_pin(self, value: str) -> str:
        if not re.fullmatch(r"\d{4,6}", value):
            raise serializers.ValidationError("The PIN must be 4 to 6 digits.")
        return value


def device_dict(d: CounterDevice) -> dict:
    return {
        "id": d.id,
        "name": d.name,
        "staff_language": d.staff_language,
        "paired_at": d.paired_at,
        "last_seen_at": d.last_seen_at,
        "revoked": d.revoked_at is not None,
    }


def business_dict(biz: Business, role: str, *, minutes: float) -> dict:
    plan = biz.plan
    return {
        "id": biz.id,
        "name": biz.name,
        "logo_url": biz.logo_url,
        "status": biz.status,
        "role": role,
        "trial_ends_at": biz.trial_ends_at,
        "period_end": biz.period_end,
        "grace_until": biz.grace_until,
        "plan": {
            "code": plan.code,
            "name": plan.name,
            "price_inr_month": plan.price_inr_month,
            "counter_monthly_minutes": plan.counter_monthly_minutes,
            "counter_devices": plan.counter_devices,
        }
        if plan
        else None,
        "minutes_used": minutes,
        "minutes_cap": plan.counter_monthly_minutes if plan else 0,
        "devices": [device_dict(d) for d in biz.devices.filter(revoked_at__isnull=True)],
    }
