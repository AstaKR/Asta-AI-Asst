from django.contrib import admin

from .models import Business, BusinessMember, CounterDevice


@admin.register(Business)
class BusinessAdmin(admin.ModelAdmin):
    list_display = ["name", "plan", "status", "trial_ends_at", "period_end"]
    list_filter = ["status"]


@admin.register(BusinessMember)
class BusinessMemberAdmin(admin.ModelAdmin):
    list_display = ["business", "user", "role"]


@admin.register(CounterDevice)
class CounterDeviceAdmin(admin.ModelAdmin):
    list_display = ["business", "name", "paired_at", "last_seen_at", "revoked_at"]
