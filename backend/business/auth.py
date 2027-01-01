"""Device tokens for counter tablets: `Authorization: Device <token>`. Only a SHA-256 hash is stored."""

import hashlib
import secrets

from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import BasePermission

from .models import CounterDevice

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 8


def hash_secret(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def generate_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def generate_token() -> str:
    return secrets.token_urlsafe(32)


class DeviceAuthentication(BaseAuthentication):
    """Authenticates a paired tablet as its business's hidden service user; `request.auth` is the CounterDevice."""

    def authenticate(self, request):
        parts = get_authorization_header(request).split()
        if not parts or parts[0].lower() != b"device":
            return None
        if len(parts) != 2:
            raise AuthenticationFailed("Invalid device token.")
        device = CounterDevice.objects.select_related("business__service_user").filter(token_hash=hash_secret(parts[1].decode("latin-1"))).first()
        if device is None or device.revoked_at is not None or not device.business.service_user.is_active:
            raise AuthenticationFailed("This tablet is no longer paired. Pair it again with a new code.")
        return device.business.service_user, device

    def authenticate_header(self, request):
        return "Device"


class IsCounterDevice(BasePermission):
    def has_permission(self, request, view):
        return isinstance(request.auth, CounterDevice)
