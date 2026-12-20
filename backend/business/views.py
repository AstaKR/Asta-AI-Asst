from datetime import timedelta

from django.contrib.auth.hashers import make_password
from django.db import IntegrityError
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .access import get_membership
from .limits import minutes_used
from .models import Business
from .serializers import BusinessCreateSerializer, PinSerializer, business_dict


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
