from django.conf import settings
from django.db import models
from django.utils import timezone


class LanguagePreference(models.Model):
    """A user's default languages for new calls. Copied onto CallParticipant when they join a call."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="language_preference")
    display_name = models.CharField(max_length=60, blank=True)
    spoken_language = models.CharField(max_length=10, default="ta-IN")
    listen_language = models.CharField(max_length=10, default="ta-IN")
    voice = models.CharField(max_length=40, blank=True)
    show_subtitles = models.BooleanField(default=True)
    # 0-100: how loudly the other person's ORIGINAL voice plays under the translation.
    original_voice_volume = models.PositiveSmallIntegerField(default=15)
    # The robot assistant: shown on the app's screens, and whether "call Ravi" dials without a tap on Call.
    assistant_robot = models.BooleanField(default=True)
    assistant_auto_call = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"{self.user} speaks {self.spoken_language}, hears {self.listen_language}"


class PhoneNumber(models.Model):
    """Only numbers verified by SMS may route calls. Legacy claims remain private hints."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="phone")
    number = models.CharField(max_length=16)
    claimed_at = models.DateTimeField(default=timezone.now)
    verified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["number"], condition=models.Q(verified_at__isnull=False), name="unique_verified_phone"),
        ]

    @classmethod
    def verified(cls):
        return cls.objects.filter(verified_at__isnull=False)

    def __str__(self) -> str:
        return self.number


class PhoneChallenge(models.Model):
    """One current provider challenge per account. The provider holds the code."""
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    number = models.CharField(max_length=16)
    sid = models.CharField(max_length=34)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)


class VerifiedEmail(models.Model):
    """An email address the user has proven they own by entering the code we mailed. Used for password reset."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="verified_email")
    email = models.EmailField(unique=True)  # always stored lowercase
    verified_at = models.DateTimeField()

    def __str__(self) -> str:
        return self.email


class OTPChallenge(models.Model):
    """One emailed code ("verify:<email>" or "reset:<email>"). Only an HMAC of the code is stored."""

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.CASCADE)
    target = models.CharField(max_length=300, db_index=True)
    code_hash = models.CharField(max_length=64)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    attempts = models.PositiveSmallIntegerField(default=0)
    consumed = models.BooleanField(default=False)

    class Meta:
        ordering = ["-created_at"]


def get_preference(user) -> LanguagePreference:
    pref, _ = LanguagePreference.objects.get_or_create(user=user, defaults={"display_name": user.username})
    return pref


class LoginAttempt(models.Model):
    """Recent FAILED sign-ins, one row per account name and one per network address.

    Kept in the database (not in a worker's memory) so every server worker and a restart see the same counts.
    Only failures are counted, so a whole office sharing one internet address is not locked out by normal use.
    """

    key = models.CharField(max_length=160, unique=True)  # "user:<name>" or "ip:<address>"
    failures = models.PositiveIntegerField(default=0)
    window_started = models.DateTimeField()

    def __str__(self) -> str:
        return f"{self.key}: {self.failures}"


class PushDevice(models.Model):
    """A phone that may be woken for incoming calls (an Expo push token)."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="push_devices")
    token = models.CharField(max_length=200, unique=True)
    platform = models.CharField(max_length=10, default="android")
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return f"{self.user_id}:{self.platform}"
