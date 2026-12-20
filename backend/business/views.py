from datetime import timedelta

from django.contrib.auth.hashers import make_password
from django.db import IntegrityError
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .access import get_membership
from .auth import generate_code, hash_secret
from .limits import minutes_used
from .models import Business, CounterDevice, PairingCode
from .serializers import BusinessCreateSerializer, PairingCodeSerializer, PinSerializer, business_dict


def _month_start():
    now = timezone.localtime()
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def _me(membership) -> dict:
    biz = membership.business
    return business_dict(biz, membership.role, minutes=minutes_used(biz, _month_start(), timezone.now() + timedelta(days=1)))


class BusinessCreateView(APIView):
    def post(self, request):
        s = BusinessCreateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        if get_membership(request.user):
            return Response({"detail": "You already have a business."}, status=status.HTTP_409_CONFLICT)
        try:
            Business.create_for(request.user, s.validated_data["name"])
        except IntegrityError:
            return Response({"detail": "You already have a business."}, status=status.HTTP_409_CONFLICT)
        return Response(_me(get_membership(request.user)), status=status.HTTP_201_CREATED)


class BusinessMeView(APIView):
    def get(self, request):
        membership = get_membership(request.user)
        if not membership:
            return Response({"detail": "You do not have a business yet."}, status=status.HTTP_404_NOT_FOUND)
        return Response(_me(membership))


class BusinessPinView(APIView):
    def put(self, request):
        membership = get_membership(request.user)
        if not membership:
            return Response({"detail": "You do not have a business yet."}, status=status.HTTP_404_NOT_FOUND)
        if membership.role != "owner":
            return Response({"detail": "Only the owner can set the counter PIN."}, status=status.HTTP_403_FORBIDDEN)
        s = PinSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        biz = membership.business
        biz.counter_pin_hash = make_password(s.validated_data["pin"])
        biz.save(update_fields=["counter_pin_hash"])
        return Response(status=status.HTTP_204_NO_CONTENT)


PAIRING_CODE_MINUTES = 10


def _owner_membership(request):
    """(membership, error response). Only owners manage tablets."""
    membership = get_membership(request.user)
    if not membership:
        return None, Response({"detail": "You do not have a business yet."}, status=status.HTTP_404_NOT_FOUND)
    if membership.role != "owner":
        return None, Response({"detail": "Only the owner can manage tablets."}, status=status.HTTP_403_FORBIDDEN)
    return membership, None


class PairingCodeView(APIView):
    def post(self, request):
        membership, error = _owner_membership(request)
        if error:
            return error
        s = PairingCodeSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        biz = membership.business
        cap = biz.plan.counter_devices if biz.plan else 1
        waiting = biz.pairing_codes.filter(used_at__isnull=True, expires_at__gt=timezone.now()).count()
        if biz.devices.filter(revoked_at__isnull=True).count() + waiting >= cap:
            return Response({"detail": f"Your plan allows {cap} tablet(s). Remove one first."}, status=status.HTTP_409_CONFLICT)
        code = generate_code()
        record = PairingCode.objects.create(
            business=biz,
            device_name=s.validated_data["device_name"],
            staff_language=s.validated_data["staff_language"],
            code_hash=hash_secret(code),
            expires_at=timezone.now() + timedelta(minutes=PAIRING_CODE_MINUTES),
        )
        return Response({"code": code, "expires_at": record.expires_at}, status=status.HTTP_201_CREATED)


class DeviceRevokeView(APIView):
    def delete(self, request, device_id: int):
        membership, error = _owner_membership(request)
        if error:
            return error
        device = CounterDevice.objects.filter(business=membership.business, id=device_id, revoked_at__isnull=True).first()
        if device is None:
            return Response({"detail": "Tablet not found."}, status=status.HTTP_404_NOT_FOUND)
        device.revoked_at = timezone.now()
        device.save(update_fields=["revoked_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)
