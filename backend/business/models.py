from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import models, transaction
from django.utils import timezone

PILOT_PLAN_CODE = "counter-pilot"


class Business(models.Model):
    """A business that runs shared counter tablets. Its plan, status and billing live here, not on a user."""

    class Status(models.TextChoices):
        TRIAL = "trial", "Trial"
        ACTIVE = "active", "Active"
        GRACE = "grace", "Grace period"
        LOCKED = "locked", "Locked"

    name = models.CharField(max_length=120)
    logo_url = models.URLField(blank=True)
    plan = models.ForeignKey("billing.Plan", null=True, blank=True, on_delete=models.PROTECT, related_name="businesses")
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.TRIAL)
    trial_ends_at = models.DateTimeField()
    period_end = models.DateTimeField(null=True, blank=True)
    grace_until = models.DateTimeField(null=True, blank=True)
    counter_pin_hash = models.CharField(max_length=128, blank=True)
    razorpay_subscription_id = models.CharField(max_length=64, blank=True)
    # Counter tablets act as this hidden user, so the existing quick-translate code and QuickUsage are reused.
    service_user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="service_for")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return self.name

    @classmethod
    def create_for(cls, owner, name: str) -> "Business":
        from billing.models import Plan

        with transaction.atomic():
            user_model = get_user_model()
            service_user = user_model.objects.create(username=f"biz-pending-{timezone.now().timestamp()}")
            service_user.set_unusable_password()
            biz = cls.objects.create(
                name=name,
                plan=Plan.objects.filter(code=PILOT_PLAN_CODE).first(),
                trial_ends_at=timezone.now() + timedelta(days=settings.BUSINESS_TRIAL_DAYS),
                service_user=service_user,
            )
            service_user.username = f"biz-{biz.id}"
            service_user.save(update_fields=["username", "password"])
            BusinessMember.objects.create(business=biz, user=owner, role=BusinessMember.Role.OWNER)
        return biz


class BusinessMember(models.Model):
    class Role(models.TextChoices):
        OWNER = "owner", "Owner"
        STAFF = "staff", "Staff"

    business = models.ForeignKey(Business, on_delete=models.CASCADE, related_name="members")
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="business_membership")
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.STAFF)


class CounterDevice(models.Model):
    """A shared tablet. It holds a device token (stored hashed) and no personal login."""

    business = models.ForeignKey(Business, on_delete=models.CASCADE, related_name="devices")
    name = models.CharField(max_length=80)
    staff_language = models.CharField(max_length=8, default="en")
    token_hash = models.CharField(max_length=64, unique=True)
    paired_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    def __str__(self) -> str:
        return f"{self.business_id}:{self.name}"


class PairingCode(models.Model):
    """A one-time code the owner types on a new tablet. Only a hash is stored."""

    business = models.ForeignKey(Business, on_delete=models.CASCADE, related_name="pairing_codes")
    device_name = models.CharField(max_length=80)
    staff_language = models.CharField(max_length=8, default="en")
    code_hash = models.CharField(max_length=64, db_index=True)
    expires_at = models.DateTimeField()
    used_at = models.DateTimeField(null=True, blank=True)


class WebhookEvent(models.Model):
    """Razorpay event ids already applied (replays are ignored)."""

    event_id = models.CharField(max_length=80, unique=True)
    received_at = models.DateTimeField(auto_now_add=True)
