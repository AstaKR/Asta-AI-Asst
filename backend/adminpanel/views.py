"""Admin dashboard API (staff only): usage, estimated cost, users and plans."""

from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncDate
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from rest_framework.views import APIView

from assistant.groq import MODEL_PREFIX
from assistant.models import AssistantUsage
from billing.limits import plan_for, usage_for
from billing.models import Payment, Plan, Subscription
from calls.models import CallRoom, CallUsage
from calls.usage import daily_totals
from meetings.models import Meeting
from quick.models import QuickUsage
from telephony.models import PhoneCall

User = get_user_model()


def estimate_inr(stt_seconds=0.0, translate_chars=0, tts_chars=0, input_tokens=0, output_tokens=0, gemini_input_tokens=0, gemini_output_tokens=0, groq_input_tokens=0, groq_output_tokens=0) -> dict:
    sarvam = (
        stt_seconds / 3600 * settings.COST_SARVAM_STT_INR_PER_HOUR
        + translate_chars / 10_000 * settings.COST_SARVAM_TRANSLATE_INR_PER_10K_CHARS
        + tts_chars / 10_000 * settings.COST_SARVAM_TTS_INR_PER_10K_CHARS
    )
    claude_usd = input_tokens / 1e6 * settings.COST_CLAUDE_INPUT_USD_PER_MTOK + output_tokens / 1e6 * settings.COST_CLAUDE_OUTPUT_USD_PER_MTOK
    claude = claude_usd * settings.COST_USD_TO_INR
    gemini_usd = gemini_input_tokens / 1e6 * settings.COST_GEMINI_INPUT_USD_PER_MTOK + gemini_output_tokens / 1e6 * settings.COST_GEMINI_OUTPUT_USD_PER_MTOK
    gemini = gemini_usd * settings.COST_USD_TO_INR
    groq_usd = groq_input_tokens / 1e6 * settings.COST_GROQ_INPUT_USD_PER_MTOK + groq_output_tokens / 1e6 * settings.COST_GROQ_OUTPUT_USD_PER_MTOK
    groq = groq_usd * settings.COST_USD_TO_INR
    return {"sarvam": round(sarvam, 2), "claude": round(claude, 2), "gemini": round(gemini, 2), "groq": round(groq, 2), "total": round(sarvam + claude + gemini + groq, 2)}


def _by_day(qs, date_field: str, **aggs) -> dict:
    rows = qs.annotate(day=TruncDate(date_field)).values("day").annotate(**aggs)
    return {r["day"]: r for r in rows}


class OverviewView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        days = max(1, min(int(raw), 90)) if (raw := request.query_params.get("days", "14")).isdecimal() else 14
        today = timezone.localdate()
        start_day = today - timedelta(days=days - 1)
        since = timezone.make_aware(timezone.datetime.combine(start_day, timezone.datetime.min.time()))

        calls = _by_day(CallUsage.objects.filter(room__created_at__gte=since), "room__created_at", stt=Sum("stt_seconds"), tr=Sum("translate_chars"), tts=Sum("tts_chars"))
        meetings = _by_day(Meeting.objects.filter(created_at__gte=since), "created_at", stt=Sum("stt_seconds"), tr=Sum("translate_chars"), n=Count("id"))
        quick = _by_day(QuickUsage.objects.filter(created_at__gte=since), "created_at", stt=Sum("stt_seconds"), tr=Sum("translate_chars"), tts=Sum("tts_chars"), n=Count("id"))
        on_groq = Q(model__startswith=MODEL_PREFIX)
        assistant = AssistantUsage.objects.filter(created_at__gte=since)
        claude = _by_day(assistant.exclude(on_groq), "created_at", i=Sum("input_tokens"), o=Sum("output_tokens"), n=Count("id"))
        groq = _by_day(assistant.filter(on_groq), "created_at", i=Sum("input_tokens"), o=Sum("output_tokens"), n=Count("id"))
        rooms = _by_day(CallRoom.objects.filter(created_at__gte=since, started_at__isnull=False), "created_at", n=Count("id"))
        users = _by_day(User.objects.filter(date_joined__gte=since), "date_joined", n=Count("id"))
        phones = _by_day(PhoneCall.objects.filter(created_at__gte=since), "created_at", n=Count("id"))
        # Meeting notes: tokens are stored on the meeting, priced by the provider that wrote them.
        notes = _by_day(
            Meeting.objects.filter(summary_generated_at__gte=since, summary_model__startswith="anthropic:"),
            "summary_generated_at",
            i=Sum("summary_input_tokens"),
            o=Sum("summary_output_tokens"),
        )
        gnotes = _by_day(
            Meeting.objects.filter(summary_generated_at__gte=since, summary_model__startswith="gemini:"),
            "summary_generated_at",
            i=Sum("summary_input_tokens"),
            o=Sum("summary_output_tokens"),
        )

        series = []
        for i in range(days):
            d = start_day + timedelta(days=i)
            g = lambda src, k: (src.get(d) or {}).get(k) or 0  # noqa: E731
            stt = g(calls, "stt") + g(meetings, "stt") + g(quick, "stt")
            tr = g(calls, "tr") + g(meetings, "tr") + g(quick, "tr")
            tts = g(calls, "tts") + g(quick, "tts")
            series.append(
                {
                    "date": d.isoformat(),
                    "calls": g(rooms, "n"),
                    "meetings": g(meetings, "n"),
                    "quick_translations": g(quick, "n"),
                    "assistant_requests": g(claude, "n") + g(groq, "n"),
                    "phone_calls": g(phones, "n"),
                    "new_users": g(users, "n"),
                    "stt_minutes": round(stt / 60, 1),
                    "translate_chars": tr,
                    "tts_chars": tts,
                    "cost_inr": estimate_inr(
                        stt, tr, tts, g(claude, "i") + g(notes, "i"), g(claude, "o") + g(notes, "o"), g(gnotes, "i"), g(gnotes, "o"), g(groq, "i"), g(groq, "o")
                    ),
                }
            )

        totals = daily_totals()
        day_start = timezone.make_aware(timezone.datetime.combine(today, timezone.datetime.min.time()))
        top = (
            User.objects.annotate(
                calls_today=Count("call_participations", filter=Q(call_participations__room__created_at__gte=day_start), distinct=True),
                assistant_today=Count("assistant_usage", filter=Q(assistant_usage__created_at__gte=day_start), distinct=True),
            )
            .filter(Q(calls_today__gt=0) | Q(assistant_today__gt=0))
            .order_by("-calls_today", "-assistant_today")[:5]
        )
        return Response(
            {
                "days": series,
                "today": {
                    "usage": totals,
                    "limits": settings.DAILY_LIMITS,
                    "active_calls": CallRoom.objects.filter(status=CallRoom.Status.ACTIVE).count(),
                    "users_total": User.objects.filter(service_for__isnull=True).count(),
                },
                "period_cost_inr": round(sum(d["cost_inr"]["total"] for d in series), 2),
                "top_users": [{"id": u.id, "name": _name(u), "calls": u.calls_today, "assistant": u.assistant_today} for u in top],
                "cost_rates": {
                    "sarvam_stt_inr_per_hour": settings.COST_SARVAM_STT_INR_PER_HOUR,
                    "sarvam_translate_inr_per_10k": settings.COST_SARVAM_TRANSLATE_INR_PER_10K_CHARS,
                    "sarvam_tts_inr_per_10k": settings.COST_SARVAM_TTS_INR_PER_10K_CHARS,
                    "claude_input_usd_per_mtok": settings.COST_CLAUDE_INPUT_USD_PER_MTOK,
                    "claude_output_usd_per_mtok": settings.COST_CLAUDE_OUTPUT_USD_PER_MTOK,
                    "gemini_input_usd_per_mtok": settings.COST_GEMINI_INPUT_USD_PER_MTOK,
                    "gemini_output_usd_per_mtok": settings.COST_GEMINI_OUTPUT_USD_PER_MTOK,
                    "groq_input_usd_per_mtok": settings.COST_GROQ_INPUT_USD_PER_MTOK,
                    "groq_output_usd_per_mtok": settings.COST_GROQ_OUTPUT_USD_PER_MTOK,
                    "usd_to_inr": settings.COST_USD_TO_INR,
                },
            }
        )


def _name(user) -> str:
    pref = getattr(user, "language_preference", None)
    return (pref.display_name if pref and pref.display_name else "") or user.username


def _user_row(u) -> dict:
    phone = getattr(u, "phone", None)
    plan = plan_for(u)
    return {
        "id": u.id,
        "name": _name(u),
        "username": u.username,
        "phone": phone.number if phone and phone.verified_at else None,
        "is_active": u.is_active,
        "is_staff": u.is_staff,
        "date_joined": u.date_joined.isoformat(),
        "last_login": u.last_login.isoformat() if u.last_login else None,
        "plan": plan.code if plan else None,
    }


class UserPage(PageNumberPagination):
    page_size = 25


class UsersView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        qs = User.objects.filter(service_for__isnull=True).select_related("phone").order_by("-date_joined")
        if q := request.query_params.get("q", "").strip():
            qs = qs.filter(Q(username__icontains=q) | Q(phone__number__icontains=q, phone__verified_at__isnull=False) | Q(language_preference__display_name__icontains=q))
        pager = UserPage()
        page = pager.paginate_queryset(qs, request, view=self)
        return pager.get_paginated_response([_user_row(u) for u in page])


class UserUpdateSerializer(serializers.Serializer):
    is_active = serializers.BooleanField(required=False)
    plan = serializers.SlugField(required=False)
    note = serializers.CharField(required=False, allow_blank=True, max_length=200)


class UserDetailView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request, pk):
        u = get_object_or_404(User.objects.filter(service_for__isnull=True).select_related("phone"), pk=pk)
        return Response({**_user_row(u), "usage": usage_for(u)})

    def patch(self, request, pk):
        u = get_object_or_404(User.objects.filter(service_for__isnull=True), pk=pk)
        s = UserUpdateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        if "is_active" in d:
            if u == request.user and not d["is_active"]:
                return Response({"detail": "You cannot deactivate your own account."}, status=400)
            u.is_active = d["is_active"]
            u.save(update_fields=["is_active"])
            if not u.is_active:
                from rest_framework.authtoken.models import Token

                Token.objects.filter(user=u).delete()  # signs the user out of the mobile app
        if "plan" in d:
            plan = get_object_or_404(Plan, code=d["plan"], active=True)
            Subscription.objects.update_or_create(user=u, defaults={"plan": plan, "expires_at": None, "assigned_by": request.user, "note": d.get("note", "")})
        return Response({**_user_row(u), "usage": usage_for(u)})


class PlanSerializer(serializers.ModelSerializer):
    users = serializers.SerializerMethodField()

    class Meta:
        model = Plan
        fields = [
            "code", "name", "description", "price_inr_month", "daily_call_minutes", "daily_assistant_requests",
            "monthly_meeting_minutes", "video_calls", "phone_calls", "daily_phone_calls", "is_default", "active", "users",
        ]
        read_only_fields = ["code", "is_default", "users"]

    def get_users(self, obj):
        return obj.subscriptions.count()


class PlansView(APIView):
    permission_classes = [IsAdminUser]

    def get(self, request):
        return Response(PlanSerializer(Plan.objects.all(), many=True).data)


class PlanDetailView(APIView):
    permission_classes = [IsAdminUser]

    def patch(self, request, code):
        plan = get_object_or_404(Plan, code=code)
        s = PlanSerializer(plan, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        if s.validated_data.get("active") is False and plan.is_default:
            return Response({"detail": "The default plan cannot be turned off."}, status=400)
        s.save()
        return Response(s.data)


class PaymentsView(APIView):
    """Plan payments, newest first, with this month's real money. Refunds are made in the Razorpay dashboard."""

    permission_classes = [IsAdminUser]

    def get(self, request):
        month = timezone.localtime().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        real = Payment.objects.filter(status=Payment.Status.PAID, test=False, paid_at__gte=month)
        pager = UserPage()
        page = pager.paginate_queryset(Payment.objects.select_related("user", "plan"), request, view=self)
        res = pager.get_paginated_response(
            [
                {
                    "id": p.id, "user": p.user.username if p.user else None, "plan": p.plan.name, "amount_inr": p.amount_inr, "status": p.status, "test": p.test,
                    "payment_id": p.payment_id, "created_at": p.created_at, "paid_at": p.paid_at, "access_until": p.access_until,
                }
                for p in page
            ]
        )
        res.data["month_total_inr"] = real.aggregate(s=Sum("amount_inr"))["s"] or 0
        return res
