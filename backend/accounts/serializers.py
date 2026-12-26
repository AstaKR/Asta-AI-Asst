import re

from django.contrib.auth import get_user_model, password_validation
from django.db import transaction
from rest_framework import serializers

from . import mail
from .models import LanguagePreference, PhoneNumber, get_preference
from .validators import validate_language, validate_voice

User = get_user_model()
USERNAME_RE = re.compile(r"^[A-Za-z0-9_.-]{3,30}$")


class RegisterSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=30)
    password = serializers.CharField(write_only=True, max_length=128)
    email = serializers.EmailField(max_length=254)
    display_name = serializers.CharField(max_length=60, required=False, allow_blank=True)
    phone = serializers.CharField(max_length=20, required=False, allow_blank=True)

    def validate_email(self, value):
        return mail.normalize_email(value)

    def validate_phone(self, value):
        from telephony import numbers

        if not value:
            return ""
        try:
            number = numbers.normalize(value)
        except numbers.InvalidNumber as exc:
            raise serializers.ValidationError(str(exc)) from exc
        return number

    def validate_username(self, value):
        if not USERNAME_RE.match(value):
            raise serializers.ValidationError("Use 3-30 letters, digits, dot, underscore or hyphen.")
        if User.objects.filter(username__iexact=value).exists():
            raise serializers.ValidationError("That username is taken.")
        return value

    def validate(self, attrs):
        try:
            password_validation.validate_password(attrs["password"], User(username=attrs["username"]))
        except Exception as exc:  # django ValidationError -> DRF error on the password field
            raise serializers.ValidationError({"password": list(getattr(exc, "messages", [str(exc)]))})
        return attrs

    @transaction.atomic
    def create(self, validated):
        user = User.objects.create_user(username=validated["username"], password=validated["password"], email=validated["email"])
        if validated.get("phone"):  # Older clients may still send an unverified hint.
            PhoneNumber.objects.create(user=user, number=validated["phone"])
        pref = get_preference(user)
        pref.display_name = validated.get("display_name") or user.username
        pref.save()
        return user


def check_new_password(raw: str, user=None) -> str:
    try:
        password_validation.validate_password(raw, user)
    except Exception as exc:  # django ValidationError -> DRF error on the password field
        raise serializers.ValidationError(list(getattr(exc, "messages", [str(exc)])))
    return raw


class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(write_only=True, max_length=128)
    new_password = serializers.CharField(write_only=True, max_length=128)


class NormalizedEmailField(serializers.EmailField):
    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        try:
            return mail.normalize_email(value)
        except mail.InvalidEmail as exc:
            raise serializers.ValidationError(str(exc)) from exc


class EmailSerializer(serializers.Serializer):
    email = NormalizedEmailField(max_length=254)


class CodeSerializer(serializers.Serializer):
    code = serializers.RegexField(r"^\d{4,8}$", error_messages={"invalid": "Enter the code from the email."})


class PasswordResetSerializer(serializers.Serializer):
    email = NormalizedEmailField(max_length=254)
    code = serializers.RegexField(r"^\d{4,8}$", error_messages={"invalid": "Enter the code from the email."})
    new_password = serializers.CharField(write_only=True, max_length=128)


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(max_length=30)
    password = serializers.CharField(write_only=True, max_length=128)


class PreferenceSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(max_length=60, required=False, allow_blank=True)
    spoken_language = serializers.CharField(validators=[validate_language], required=False)
    listen_language = serializers.CharField(validators=[validate_language], required=False)
    voice = serializers.CharField(validators=[validate_voice], required=False, allow_blank=True)
    original_voice_volume = serializers.IntegerField(min_value=0, max_value=100, required=False)

    class Meta:
        model = LanguagePreference
        fields = [
            "display_name",
            "spoken_language",
            "listen_language",
            "voice",
            "show_subtitles",
            "original_voice_volume",
            "assistant_robot",
            "assistant_auto_call",
        ]


def user_payload(user) -> dict:
    pref = get_preference(user)
    from .sms import configured

    phone = getattr(user, "phone", None)
    return {
        "id": user.id,
        "username": user.username,
        "phone_number": phone.number if phone and phone.verified_at else None,
        "unverified_phone": phone.number if phone and not phone.verified_at else None,
        "phone_verification_enabled": configured(),
        "email": user.email or None,
        "email_verified": hasattr(user, "verified_email"),
        "email_verification": mail.pending_verification(user),
        "is_staff": user.is_staff,
        "preferences": PreferenceSerializer(pref).data,
    }
