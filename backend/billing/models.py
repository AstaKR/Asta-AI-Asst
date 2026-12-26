from django.conf import settings
from django.db import models


class Plan(models.Model):
    """A subscription tier with per-user limits. Users buy 30 days at a time (payments.py) or an admin assigns one."""

    code = models.SlugField(max_length=30, unique=True)
    name = models.CharField(max_length=60)
    description = models.CharField(max_length=200, blank=True)
    price_inr_month = models.PositiveIntegerField(default=0)
    daily_call_minutes = models.PositiveIntegerField(help_text="App calls (voice/video/phone) per day")
    daily_assistant_requests = models.PositiveIntegerField()
    monthly_meeting_minutes = models.PositiveIntegerField()
    video_calls = models.BooleanField(default=True)
    phone_calls = models.BooleanField(default=False, help_text="Dial normal numbers / receive forwarded calls")
    daily_phone_calls = models.PositiveIntegerField(default=0)
    counter_monthly_minutes = models.PositiveIntegerField(default=0, help_text="Speech minutes per month for a business counter (0 = not a counter plan)")
    counter_devices = models.PositiveSmallIntegerField(default=1, help_text="Counter tablets a business may pair")
    razorpay_plan_id = models.CharField(max_length=40, blank=True)
    is_default = models.BooleanField(default=False, help_text="Plan for users without a subscription")
    active = models.BooleanField(default=True)
    sort = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["sort", "price_inr_month"]

    def __str__(self) -> str:
        return self.name


class Subscription(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="subscription")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="subscriptions")
    started_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(null=True, blank=True)
    note = models.CharField(max_length=200, blank=True)
    assigned_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")


class Payment(models.Model):
    """One purchase of a plan through a Razorpay payment link. Rows are kept as the payment record."""

    class Status(models.TextChoices):
        CREATED = "created", "Not paid"
        PAID = "paid", "Paid"
        CLOSED = "closed", "Expired or cancelled"

    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="plan_payments")
    plan = models.ForeignKey(Plan, on_delete=models.PROTECT, related_name="payments")
    amount_inr = models.PositiveIntegerField(help_text="Price at the time of purchase")
    days = models.PositiveSmallIntegerField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.CREATED)
    test = models.BooleanField(default=False, help_text="Razorpay test mode: no real money")
    reference = models.CharField(max_length=40, unique=True)
    link_id = models.CharField(max_length=40, unique=True)
    url = models.URLField()
    payment_id = models.CharField(max_length=40, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    access_until = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["user", "status"])]
