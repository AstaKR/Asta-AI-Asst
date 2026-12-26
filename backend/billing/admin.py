from django.contrib import admin

from .models import Payment, Plan, Subscription


@admin.register(Plan)
class PlanAdmin(admin.ModelAdmin):
    list_display = ["name", "code", "price_inr_month", "daily_call_minutes", "daily_assistant_requests", "monthly_meeting_minutes", "phone_calls", "is_default", "active"]


@admin.register(Subscription)
class SubscriptionAdmin(admin.ModelAdmin):
    list_display = ["user", "plan", "started_at", "expires_at", "assigned_by"]
    autocomplete_fields = ["user"]


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    """A record of money: look, don't edit."""

    list_display = ["created_at", "user", "plan", "amount_inr", "status", "test", "payment_id", "access_until"]
    list_filter = ["status", "test"]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
