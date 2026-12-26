from django.contrib import admin

from .models import LanguagePreference, PhoneNumber, VerifiedEmail

admin.site.register(LanguagePreference)
# Ownership is established through the verification endpoint. Staff may revoke it.
@admin.register(PhoneNumber)
class PhoneAdmin(admin.ModelAdmin):
    readonly_fields = ("user", "number", "claimed_at", "verified_at")
    list_display = ("user", "number", "verified_at")

    def has_add_permission(self, request):
        return False


admin.site.register(VerifiedEmail)
