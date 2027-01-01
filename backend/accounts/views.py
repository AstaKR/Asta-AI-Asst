import hmac
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model, authenticate, login, logout, update_session_auth_hash
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, ScopedRateThrottle
from rest_framework.views import APIView

from . import sms
from . import mail
from . import push
from . import throttle as login_throttle
from .deletion import CannotDelete, delete_account
from .models import OTPChallenge, PushDevice, VerifiedEmail, get_preference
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
        _send_code(user.email, mail.VERIFY, user)  # best effort: the account works even if the mail cannot be sent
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


def _send_code(email: str, purpose: str, owner):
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
    # Keep an earlier working code valid until the mail backend accepts its replacement.
    challenge = OTPChallenge.objects.create(owner=owner, target=target, consumed=True,
                                            code_hash=mail.hash_code(target, code), expires_at=mail.expiry())
    try:
        mail.send_code(email, code, purpose)
    except Exception as exc:
        mail.log.error("Could not send a %s email (%s)", purpose, type(exc).__name__)
        challenge.delete()
        return Response({"detail": "The email could not be sent. Try again in a moment.", "code": "email_failed"}, status=502)
    with transaction.atomic():
        get_user_model().objects.select_for_update().get(pk=owner.pk)
        active = OTPChallenge.objects.filter(owner=owner, target__startswith=purpose + ":", consumed=False)
        if not active.filter(pk__gt=challenge.pk).exists():
            active.update(consumed=True)
            challenge.consumed = False
            challenge.save(update_fields=["consumed"])
    return None


def _consume_code(target: str, code: str, owner):
    """Checks and burns a code. Returns an error Response, or None when the code was right.
    Call inside transaction.atomic() so the row lock holds."""
    challenge = OTPChallenge.objects.select_for_update().filter(owner=owner, target=target, consumed=False, expires_at__gt=timezone.now()).first()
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
    """Only replace the recovery address once the new mailbox is confirmed."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "otp"

    def post(self, request):
        data = EmailSerializer(data={"email": request.data.get("email") or request.user.email})
        data.is_valid(raise_exception=True)
        email = data.validated_data["email"]
        if VerifiedEmail.objects.filter(email=email).exclude(user=request.user).exists():
            return Response({"detail": "That email is already used by another account.", "code": "email_taken"}, status=409)
        error = _send_code(email, mail.VERIFY, request.user)
        return error or _sent(email)


class EmailVerifyConfirmView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        data = CodeSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        user = request.user
        try:
            with transaction.atomic():
                get_user_model().objects.select_for_update().get(pk=user.pk)
                pending = mail.pending_verification(user)
                if not pending:
                    return Response({"detail": "Request a new email code.", "code": "otp_invalid"}, status=400)
                email = pending["email"]
                error = _consume_code(mail.key(mail.VERIFY, email), data.validated_data["code"], user)
                if error is not None:
                    return error
                VerifiedEmail.objects.update_or_create(user=user, defaults={"email": email, "verified_at": timezone.now()})
                user.email = email
                user.save(update_fields=["email"])
                OTPChallenge.objects.filter(owner=user, target__startswith="reset:", consumed=False).update(consumed=True)
        except IntegrityError:
            return Response({"detail": "That email is already used by another account.", "code": "email_taken"}, status=409)
        user.refresh_from_db()
        return Response(user_payload(user))


class ChangePasswordView(APIView):
    """Signed-in user changes their password. This device stays signed in, every other one is signed out.

    The phone app gets a new token back; web sessions elsewhere are ended by Django."""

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
        OTPChallenge.objects.filter(owner=user, consumed=False).update(consumed=True)
        Token.objects.filter(user=user).delete()
        if isinstance(request.auth, Token):
            return Response({"token": Token.objects.create(user=user).key})
        update_session_auth_hash(request, user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class DeleteAccountView(APIView):
    """Deletes the signed-in user's account for good. The password is asked again."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        user = request.user
        if not user.check_password(str(request.data.get("password", ""))):
            return Response({"detail": "Password is incorrect."}, status=400)
        try:
            delete_account(user)
        except CannotDelete as exc:
            return Response({"detail": str(exc), "code": "cannot_delete"}, status=409)
        logout(request)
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
            return Response({"detail": "Email is not set up on this server yet. Ask an administrator.", "code": "email_not_configured"}, status=503)
        record = VerifiedEmail.objects.select_related("user").filter(email=email, user__is_active=True).first()
        if record:
            # Per-address cooldowns and delivery errors must not change the public reply.
            _send_code(email, mail.RESET, record.user)
        return _sent(email)


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        data = PasswordResetSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        email = data.validated_data["email"]
        with transaction.atomic():
            record = VerifiedEmail.objects.select_related("user").filter(email=email, user__is_active=True).first()
            if not record:
                return Response({"detail": "Incorrect or expired code.", "code": "otp_invalid"}, status=400)
            user = get_user_model().objects.select_for_update().get(pk=record.user_id)
            if not VerifiedEmail.objects.filter(user=user, email=email).exists():
                return Response({"detail": "Incorrect or expired code.", "code": "otp_invalid"}, status=400)
            error = _consume_code(mail.key(mail.RESET, email), data.validated_data["code"], user)
            if error is not None:
                return error
            try:
                check_new_password(data.validated_data["new_password"], user)
            except Exception as exc:
                transaction.set_rollback(True)  # Keep the valid code usable for a stronger password.
                return Response({"new_password": exc.detail}, status=400)
            OTPChallenge.objects.filter(owner=user, consumed=False).update(consumed=True)
            user.set_password(data.validated_data["new_password"])
            user.save(update_fields=["password"])
            Token.objects.filter(user=user).delete()  # sign out every device
            login_throttle.record_success(request, user.get_username())
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(APIView):
    def get(self, request):
        return Response(user_payload(request.user))


class PhoneRequestView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "sms_send"

    def post(self, request):
        number = sms.start(request.user, request.data)
        return Response({"sent_to": number})


class MyPhoneView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "sms_check"

    def put(self, request):
        sms.confirm(request.user, request.data)
        request.user.refresh_from_db()
        return Response(user_payload(request.user))

    @transaction.atomic
    def delete(self, request):
        sms.remove(request.user)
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
