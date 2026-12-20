import csv
from collections import Counter
from datetime import date, datetime, time, timedelta

from django.contrib.auth.hashers import make_password
from django.db import IntegrityError
from django.conf import settings
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .access import get_membership
from .auth import generate_code, hash_secret
from .limits import minutes_this_month
from billing.models import Plan
from quick.models import QuickUsage

from . import razorpay
from .models import Business, CounterDevice, PairingCode
from .serializers import BusinessCreateSerializer, PairingCodeSerializer, PinSerializer, business_dict


def _me(membership) -> dict:
    biz = membership.business
    return business_dict(biz, membership.role, minutes=minutes_this_month(biz))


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


ONLINE_WITHIN = timedelta(minutes=3)


def _range(request) -> tuple[date, date] | None:
    """?from=&to= as dates (default: the last 30 days); None when malformed."""
    try:
        end = date.fromisoformat(request.query_params["to"]) if "to" in request.query_params else timezone.localdate()
        start = date.fromisoformat(request.query_params["from"]) if "from" in request.query_params else end - timedelta(days=29)
    except ValueError:
        return None
    return (start, end) if start <= end else None


def _usage_rows(membership, start: date, end: date):
    tz = timezone.get_current_timezone()
    lo = timezone.make_aware(datetime.combine(start, time.min), tz)
    hi = timezone.make_aware(datetime.combine(end + timedelta(days=1), time.min), tz)
    return QuickUsage.objects.filter(user=membership.business.service_user, created_at__gte=lo, created_at__lt=hi).values_list(
        "created_at", "kind", "source_language", "target_language", "stt_seconds"
    )


def _daily(membership, start: date, end: date) -> list[dict]:
    minutes: Counter = Counter()
    conversations: Counter = Counter()
    for created, kind, _src, _tgt, seconds in _usage_rows(membership, start, end):
        day = timezone.localtime(created).date().isoformat()
        minutes[day] += seconds / 60
        if kind == QuickUsage.Kind.SPEECH:
            conversations[day] += 1
    return [{"date": d, "minutes": round(minutes[d], 2), "conversations": conversations[d]} for d in sorted(set(minutes) | set(conversations)) if minutes[d] or conversations[d]]


class UsageView(APIView):
    def get(self, request):
        membership = get_membership(request.user)
        if not membership:
            return Response({"detail": "You do not have a business yet."}, status=status.HTTP_404_NOT_FOUND)
        window = _range(request)
        if window is None:
            return Response({"detail": "Use dates like 2026-12-31 and from before to."}, status=status.HTTP_400_BAD_REQUEST)
        start, end = window
        pairs: Counter = Counter()
        hours: Counter = Counter()
        for created, kind, src, tgt, _seconds in _usage_rows(membership, start, end):
            if kind == QuickUsage.Kind.SPEECH:
                hours[timezone.localtime(created).hour] += 1
                if src:
                    pairs[f"{src}\u2192{tgt}"] += 1
        now = timezone.now()
        devices = [
            {"id": d.id, "name": d.name, "last_seen_at": d.last_seen_at, "online": bool(d.last_seen_at and now - d.last_seen_at <= ONLINE_WITHIN)}
            for d in membership.business.devices.filter(revoked_at__isnull=True).order_by("id")
        ]
        return Response(
            {
                "days": _daily(membership, start, end),
                "languages": [{"pair": p, "count": n} for p, n in pairs.most_common()],
                "hours": [{"hour": h, "count": hours[h]} for h in sorted(hours)],
                "devices": devices,
            }
        )


class UsageCsvView(APIView):
    def get(self, request):
        membership = get_membership(request.user)
        if not membership:
            return Response({"detail": "You do not have a business yet."}, status=status.HTTP_404_NOT_FOUND)
        window = _range(request)
        if window is None:
            return Response({"detail": "Use dates like 2026-12-31 and from before to."}, status=status.HTTP_400_BAD_REQUEST)
        response = HttpResponse(content_type="text/csv")
        response["Content-Disposition"] = 'attachment; filename="usage.csv"'
        writer = csv.writer(response, lineterminator="\n")
        writer.writerow(["date", "minutes", "conversations"])
        for row in _daily(membership, *window):
            writer.writerow([row["date"], row["minutes"], row["conversations"]])
        return response


class SubscribeView(APIView):
    def post(self, request):
        membership, error = _owner_membership(request)
        if error:
            return error
        plan = Plan.objects.filter(code=str(request.data.get("plan_code", "")), active=True, counter_monthly_minutes__gt=0).exclude(razorpay_plan_id="").first()
        if plan is None:
            return Response({"detail": "That plan is not available."}, status=status.HTTP_400_BAD_REQUEST)
        if not (settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET):
            return Response({"detail": "Online payment is not set up yet."}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        try:
            sub = razorpay.create_subscription(plan, membership.business)
        except razorpay.ProviderError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
        biz = membership.business
        biz.razorpay_subscription_id = sub["subscription_id"]
        biz.save(update_fields=["razorpay_subscription_id"])
        return Response({"short_url": sub["short_url"]})


class BuyablePlansView(APIView):
    """Counter plans an owner can subscribe to (needs a Razorpay plan id)."""

    def get(self, request):
        plans = Plan.objects.filter(active=True, counter_monthly_minutes__gt=0).exclude(razorpay_plan_id="").order_by("sort", "price_inr_month")
        return Response([{"code": p.code, "name": p.name, "price_inr_month": p.price_inr_month, "counter_monthly_minutes": p.counter_monthly_minutes, "counter_devices": p.counter_devices} for p in plans])
