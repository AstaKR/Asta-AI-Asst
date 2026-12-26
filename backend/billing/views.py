from django.conf import settings
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from . import payments
from .limits import plan_for, subscription_for, usage_for
from .models import Plan


def plan_dict(p: Plan) -> dict:
    return {
        "code": p.code,
        "name": p.name,
        "description": p.description,
        "price_inr_month": p.price_inr_month,
        "daily_call_minutes": p.daily_call_minutes,
        "daily_assistant_requests": p.daily_assistant_requests,
        "monthly_meeting_minutes": p.monthly_meeting_minutes,
        "video_calls": p.video_calls,
        "phone_calls": p.phone_calls,
        "daily_phone_calls": p.daily_phone_calls,
    }


class MyPlanView(APIView):
    """The signed-in user's plan, today's usage against it, and the available plans."""

    def get(self, request):
        return Response(self.payload(request.user))

    @staticmethod
    def payload(user) -> dict:
        plan, sub, can_pay = plan_for(user), subscription_for(user), payments.available_to(user)
        fixed = payments.given_by_admin(user)
        return {
            "plan": plan_dict(plan) if plan else None,
            "usage": usage_for(user),
            "unlimited": user.is_staff,
            "plans": [plan_dict(p) for p in Plan.objects.filter(active=True, counter_monthly_minutes=0)],
            "payments": can_pay,
            "payments_test": can_pay and payments.test_mode(),
            "buyable": list(payments.buyable_plans().values_list("code", flat=True)) if can_pay and not fixed else [],
            "plan_days": payments.PLAN_DAYS,
            "expires_at": sub.expires_at if sub else None,
        }


class CheckoutView(APIView):
    """Make a Razorpay payment page for 30 days of a plan; the app opens `url`."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "checkout"

    def post(self, request):
        user = request.user
        if not payments.available_to(user):
            return Response({"detail": "Online payment is not available yet."}, status=503)
        plan = payments.buyable_plans().filter(code=str(request.data.get("plan", ""))).first()
        if plan is None:
            return Response({"detail": "That plan is not for sale."}, status=400)
        if payments.given_by_admin(user):
            return Response({"detail": "Your administrator gave you a plan without an end date. Ask them to change it."}, status=409)
        origins = settings.CSRF_TRUSTED_ORIGINS
        origin = request.headers.get("Origin", "")
        origin = origin if origin in origins else origins[0]
        try:
            pay = payments.checkout(user, plan, f"{origin}/paid")
        except payments.PaymentError as exc:
            return Response({"detail": str(exc)}, status=502)
        return Response({"url": pay.url}, status=201)


class PaymentCheckView(APIView):
    """After paying: ask Razorpay now instead of waiting for its webhook. Answers like `/me/plan/` plus `paid`."""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "payment_check"

    def post(self, request):
        try:
            paid = payments.configured() and payments.check(request.user)
        except payments.PaymentError as exc:
            return Response({"detail": str(exc)}, status=502)
        return Response({**MyPlanView.payload(request.user), "paid": paid})
