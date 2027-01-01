"""The /admin/ sign-in page gets the same lock against password guessing as the app's own sign-in."""

from django.contrib.admin.forms import AdminAuthenticationForm
from django.core.exceptions import ValidationError

from . import throttle


class ThrottledAdminLoginForm(AdminAuthenticationForm):
    def clean(self):
        username = self.cleaned_data.get("username") or ""
        if wait := throttle.seconds_blocked(self.request, username):
            minutes = max(1, (wait + 59) // 60)
            raise ValidationError(f"Too many failed sign-in attempts. Try again in {minutes} minute{'s' if minutes != 1 else ''}.", code="locked")
        try:
            data = super().clean()
        except ValidationError:
            throttle.record_failure(self.request, username)
            raise
        if self.get_user() is not None:
            throttle.record_success(self.request, username)
        return data
