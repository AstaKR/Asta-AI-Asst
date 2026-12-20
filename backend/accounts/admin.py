from django.contrib import admin

from .models import LanguagePreference, PhoneNumber, VerifiedEmail

admin.site.register(LanguagePreference)
admin.site.register(PhoneNumber)  # an administrator assigns the mobile number that routes phone calls to a user
admin.site.register(VerifiedEmail)
