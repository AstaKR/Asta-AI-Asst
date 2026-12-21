import hmac
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import authenticate, login, logout, update_session_auth_hash
from django.db import transaction
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, ScopedRateThrottle
from rest_framework.views import APIView

from . import mail
from . import push
from . import throttle as login_throttle
from .models import OTPChallenge, PhoneNumber, PushDevice, VerifiedEmail, get_preference
from .serializers import (
    ChangePasswordSerializer,
    LoginSerializer,
    CodeSerializer,
    EmailSerializer,
    PasswordResetSerializer,
    PreferenceSerializer,
    RegisterSerializer,
    check_new_password,
    user_payload,
)


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(APIView):
    """Sets the csrftoken cookie so the SPA can send X-CSRFToken on unsafe requests."""

    permission_classes = [AllowAny]

    def get(self, request):
        return Response({"detail": "ok"})


def _with_token(request, user, payload: dict) -> dict:
    """Mobile clients send {"want_token": true} and get an API token back; web keeps the session cookie only."""
    if request.data.get("want_token") is True:
        token, _ = Token.objects.get_or_create(user=user)
        return {**payload, "token": token.key}
    return payload


class RegisterView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        _send_code(user.email, mail.VERIFY)  # best effort: the account works even if the mail cannot be sent
        login(request, user)
        return Response(_with_token(request, user, user_payload(user)), status=status.HTTP_201_CREATED)


class LoginView(APIView):
    permission_classes = [AllowAny]
    # General flood protection only; guessing is limited by accounts/throttle.py, which counts failures per name and per address.
    throttle_classes = [AnonRateThrottle]

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        username = serializer.validated_data["username"]
        wait = login_throttle.seconds_blocked(request, username)
        if wait:
            minutes = max(1, (wait + 59) // 60)
            res = Response(
                {"detail": f"Too many failed sign-in attempts. Try again in {minutes} minute{'s' if minutes != 1 else ''}."},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
            res["Retry-After"] = str(wait)
            return res
        user = authenticate(request, **serializer.validated_data)
        if user is None:
            login_throttle.record_failure(request, username)
            return Response({"detail": "Invalid username or password."}, status=status.HTTP_400_BAD_REQUEST)
        login_throttle.record_success(request, username)
        login(request, user)
        return Response(_with_token(request, user, user_payload(user)))


class LogoutView(APIView):
    def post(self, request):
        if isinstance(request.auth, Token):
            request.auth.delete()  # mobile: revoke this device's token
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


def _send_code(email: str, purpose: str):
    """Creates and mails a code. Returns an error Response, or None when it was sent."""
    if not mail.email_configured():
        return Response({"detail": "Email is not set up on this server yet. Ask an administrator.", "code": "email_not_configured"}, status=503)
    target = mail.key(purpose, email)
    now = timezone.now()
    recent = OTPChallenge.objects.filter(target=target, created_at__gte=now - timedelta(hours=1))
    if recent.count() >= settings.OTP_MAX_PER_EMAIL_PER_HOUR:
        return Response({"detail": "Too many codes requested. Try again later.", "code": "otp_limit"}, status=429)
    last = recent.first()
    if last and (now - last.created_at).total_seconds() < settings.OTP_RESEND_SECONDS:
        wait = settings.OTP_RESEND_SECONDS - int((now - last.created_at).total_seconds())
        return Response({"detail": f"Please wait {wait} s before requesting another code.", "code": "otp_wait"}, status=429)
    code = mail.generate_code()
    with transaction.atomic():
        OTPChallenge.objects.filter(target=target, consumed=False).update(consumed=True)
        OTPChallenge.objects.create(target=target, code_hash=mail.hash_code(target, code), expires_at=mail.expiry())
    try:
        mail.send_code(email, code, purpose)
    except Exception:  # SMTP down, wrong password...: log the error class only, never the address or code
        mail.log.exception("Could not send a %s email", purpose)
        return Response({"detail": "The email could not be sent. Try again in a moment.", "code": "email_failed"}, status=502)
    return None


def _consume_code(target: str, code: str):
    """Checks and burns a code. Returns an error Response, or None when the code was right.
    Call inside transaction.atomic() so the row lock holds."""
    challenge = OTPChallenge.objects.select_for_update().filter(target=target, consumed=False, expires_at__gt=timezone.now()).first()
    if challenge is None:
        return Response({"detail": "Incorrect or expired code.", "code": "otp_invalid"}, status=400)
    if challenge.attempts >= settings.OTP_MAX_ATTEMPTS:
        challenge.consumed = True
        challenge.save(update_fields=["consumed"])
        return Response({"detail": "Too many wrong attempts. Request a new code.", "code": "otp_locked"}, status=400)
    if not hmac.compare_digest(mail.hash_code(target, code), challenge.code_hash):
        challenge.attempts += 1
        challenge.save(update_fields=["attempts"])
        return Response({"detail": "Incorrect or expired code.", "code": "otp_invalid"}, status=400)
    challenge.consumed = True
    challenge.save(update_fields=["consumed"])
    return None


def _sent(email: str) -> Response:
    return Response({"sent_to": mail.mask_email(email), "expires_in": settings.OTP_TTL_SECONDS, "resend_in": settings.OTP_RESEND_SECONDS})


class EmailVerifyRequestView(APIView):
    """Signed-in user: mail a code to their email address. Sending `email` first saves a new address on the account."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "otp"

    def post(self, request):
        data = EmailSerializer(data={"email": request.data.get("email") or request.user.email})
        data.is_valid(raise_exception=True)
        email = data.validated_data["email"]
        if VerifiedEmail.objects.filter(email=email).exclude(user=request.user).exists():
            return Response({"detail": "That email is already used by another account.", "code": "email_taken"}, status=409)
        if email != request.user.email.lower():
            request.user.email = email
            request.user.save(update_fields=["email"])
            VerifiedEmail.objects.filter(user=request.user).delete()  # a changed address must be proven again
        error = _send_code(email, mail.VERIFY)
        return error or _sent(email)


class EmailVerifyConfirmView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        data = CodeSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        email = request.user.email.lower()
        if not email:
            return Response({"detail": "Add an email address first.", "code": "no_email"}, status=400)
        with transaction.atomic():
            error = _consume_code(mail.key(mail.VERIFY, email), data.validated_data["code"])
            if error is not None:
                return error
            if VerifiedEmail.objects.filter(email=email).exclude(user=request.user).exists():
                return Response({"detail": "That email is already used by another account.", "code": "email_taken"}, status=409)
            VerifiedEmail.objects.update_or_create(user=request.user, defaults={"email": email, "verified_at": timezone.now()})
        return Response(user_payload(request.user))


class ChangePasswordView(APIView):
    """Signed-in user changes their password. This device stays signed in; other web sessions are signed out by Django."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        data = ChangePasswordSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = request.user
        if not user.check_password(data.validated_data["old_password"]):
            return Response({"old_password": ["Current password is incorrect."]}, status=400)
        try:
            check_new_password(data.validated_data["new_password"], user)
        except Exception as exc:
            return Response({"new_password": exc.detail}, status=400)
        user.set_password(data.validated_data["new_password"])
        user.save(update_fields=["password"])
        update_session_auth_hash(request, user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PasswordResetRequestView(APIView):
    """Forgot password: mails a code to a VERIFIED email address.
    The reply is identical whether or not the address belongs to an account."""

    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "otp"

    def post(self, request):
        data = EmailSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        email = data.validated_data["email"]
        if not mail.email_configured():
            return _send_code(email, mail.RESET)  # tells the user this server cannot send mail
        if VerifiedEmail.objects.filter(email=email).exists():
            error = _send_code(email, mail.RESET)
            if error is not None and error.data.get("code") in ("otp_limit", "otp_wait"):
                return error
        return _sent(email)


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        data = PasswordResetSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        email = data.validated_data["email"]
        record = VerifiedEmail.objects.select_related("user").filter(email=email).first()
        if record is not None:
            try:
                check_new_password(data.validated_data["new_password"], record.user)
            except Exception as exc:
                return Response({"new_password": exc.detail}, status=400)
        with transaction.atomic():
            error = _consume_code(mail.key(mail.RESET, email), data.validated_data["code"])
            if error is not None:
                return error
            if record is None:  # a code can exist for an address with no account; never reveal that
                return Response({"detail": "Incorrect or expired code.", "code": "otp_invalid"}, status=400)
            user = record.user
            user.set_password(data.validated_data["new_password"])
            user.save(update_fields=["password"])
            Token.objects.filter(user=user).delete()  # sign out every device
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    def get(self, request):
        return Response(user_payload(request.user))


class MyPhoneView(APIView):
    """A user saves (PUT) or removes (DELETE) their own mobile number so others can dial it in the app.
    The number is not proven by SMS: the first account to claim a number keeps it, and an administrator can free it."""

    def put(self, request):
        from telephony import numbers

        try:
            number = numbers.normalize(str(request.data.get("number", "")))
        except numbers.InvalidNumber as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        if PhoneNumber.objects.filter(number=number).exclude(user=request.user).exists():
            return Response({"detail": "That number is already saved on another account."}, status=status.HTTP_409_CONFLICT)
        PhoneNumber.objects.update_or_create(user=request.user, defaults={"number": number, "verified_at": timezone.now()})
        request.user.refresh_from_db()
        return Response(user_payload(request.user))

    def delete(self, request):
        PhoneNumber.objects.filter(user=request.user).delete()
        request.user.refresh_from_db()
        return Response(user_payload(request.user))


class PreferenceView(APIView):
    def get(self, request):
        return Response(PreferenceSerializer(get_preference(request.user)).data)

    def put(self, request):
        serializer = PreferenceSerializer(get_preference(request.user), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class LanguagesView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        return Response(
            {
                "languages": [{"code": c, "name": n} for c, n in settings.SUPPORTED_LANGUAGES.items()],
                "voices": settings.SUPPORTED_VOICES,
                "default_voice": settings.DEFAULT_VOICE,
                "translation_enabled": settings.TRANSLATION_ENABLED,
                "phone_forwarding_number": settings.PHONE_FORWARDING_NUMBER or None,
            }
        )


class PushRegisterView(APIView):
    """The phone app registers (POST) or removes (DELETE) its push token after sign-in / sign-out."""

    def post(self, request):
        token = str(request.data.get("token", ""))
        if not push.valid_token(token):
            return Response({"detail": "Invalid push token."}, status=status.HTTP_400_BAD_REQUEST)
        # A token belongs to one account: signing in as someone else on the same phone moves it.
        PushDevice.objects.update_or_create(token=token, defaults={"user": request.user, "platform": "android"})
        return Response(status=status.HTTP_204_NO_CONTENT)

    def delete(self, request):
        PushDevice.objects.filter(user=request.user, token=str(request.data.get("token", ""))).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
