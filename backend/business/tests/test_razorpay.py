import hashlib
import hmac
import json
from datetime import datetime, timedelta, timezone as dt_tz

import httpx
import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from billing.models import Plan
from business.limits import refresh_status
from business.models import Business, WebhookEvent
from business.razorpay import apply_event, verify_signature

SECRET = "whsec_test"


@pytest.fixture(autouse=True)
def _keys(settings):
    settings.RAZORPAY_KEY_ID = "rzp_test_key"
    settings.RAZORPAY_KEY_SECRET = "rzp_test_secret"
    settings.RAZORPAY_WEBHOOK_SECRET = SECRET


@pytest.fixture
def paid_plan(db):
    return Plan.objects.create(code="counter-basic", name="Counter basic", price_inr_month=999, daily_call_minutes=0, daily_assistant_requests=0, monthly_meeting_minutes=0, daily_phone_calls=0, counter_monthly_minutes=2000, counter_devices=3, razorpay_plan_id="plan_ABC")


@pytest.fixture
def razorpay(monkeypatch):
    """Fake Razorpay REST API; returns the list of requests it saw."""
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request):
        seen.append(request)
        return httpx.Response(200, json={"id": "sub_123", "short_url": "https://rzp.io/i/pay"})

    real = httpx.Client
    monkeypatch.setattr("business.razorpay.httpx.Client", lambda *a, **k: real(*a, **{**k, "transport": httpx.MockTransport(handler)}))
    return seen


def epoch(days: int) -> int:
    return int((datetime.now(dt_tz.utc) + timedelta(days=days)).timestamp())


def event(name: str, sub_id: str, *, current_end: int | None = None, plan_id: str = "plan_ABC") -> dict:
    entity = {"id": sub_id, "plan_id": plan_id, "current_end": current_end}
    return {"event": name, "payload": {"subscription": {"entity": entity}}}


def post(body: dict, *, event_id="evt_1", secret=SECRET, signature=None):
    raw = json.dumps(body).encode()
    sig = signature if signature is not None else hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return APIClient().post("/api/billing/razorpay/webhook/", raw, content_type="application/json", HTTP_X_RAZORPAY_SIGNATURE=sig, HTTP_X_RAZORPAY_EVENT_ID=event_id)


@pytest.fixture
def biz(make_business):
    b, _, _ = make_business()
    Business.objects.filter(id=b.id).update(razorpay_subscription_id="sub_123")
    b.refresh_from_db()
    return b


def test_verify_signature_accepts_only_the_exact_hmac():
    good = hmac.new(b"s", b"body", hashlib.sha256).hexdigest()
    assert verify_signature(b"body", good, "s") and not verify_signature(b"body", "0" * 64, "s") and not verify_signature(b"body", "", "s") and not verify_signature(b"body", "é", "s")


def test_bad_signature_returns_400_and_changes_nothing(biz, paid_plan):
    res = post(event("subscription.activated", "sub_123", current_end=epoch(30)), signature="bad")
    assert res.status_code == 400
    biz.refresh_from_db()
    assert biz.status == "trial" and not WebhookEvent.objects.exists()


def test_activated_sets_active_plan_and_period_end(biz, paid_plan):
    end = epoch(30)
    assert post(event("subscription.activated", "sub_123", current_end=end)).status_code == 200
    biz.refresh_from_db()
    assert biz.status == "active" and biz.plan == paid_plan and int(biz.period_end.timestamp()) == end and biz.grace_until is None


def test_replayed_event_is_ignored(biz, paid_plan):
    body = event("subscription.charged", "sub_123", current_end=epoch(30))
    assert apply_event(body, "evt_9") is True
    assert apply_event(body, "evt_9") is False
    assert WebhookEvent.objects.filter(event_id="evt_9").count() == 1
    assert post(body, event_id="evt_9").status_code == 200


def test_halted_enters_grace_for_five_days(biz, paid_plan):
    post(event("subscription.activated", "sub_123", current_end=epoch(1)), event_id="e1")
    post(event("subscription.halted", "sub_123"), event_id="e2")
    biz.refresh_from_db()
    assert biz.status == "grace" and timedelta(days=4) < biz.grace_until - timezone.now() <= timedelta(days=5)
    biz.grace_until = timezone.now() - timedelta(seconds=1)
    biz.save()
    assert refresh_status(biz) == "locked"


def test_out_of_order_old_charged_does_not_shrink_period_end(biz, paid_plan):
    new, old = epoch(60), epoch(30)
    post(event("subscription.charged", "sub_123", current_end=new), event_id="e1")
    post(event("subscription.charged", "sub_123", current_end=old), event_id="e2")
    biz.refresh_from_db()
    assert int(biz.period_end.timestamp()) == new


def test_charged_after_grace_restores_active(biz, paid_plan):
    post(event("subscription.halted", "sub_123"), event_id="e1")
    post(event("subscription.charged", "sub_123", current_end=epoch(30)), event_id="e2")
    biz.refresh_from_db()
    assert biz.status == "active" and biz.grace_until is None


def test_cancelled_keeps_access_until_period_end(biz, paid_plan):
    post(event("subscription.activated", "sub_123", current_end=epoch(10)), event_id="e1")
    post(event("subscription.cancelled", "sub_123"), event_id="e2")
    biz.refresh_from_db()
    assert biz.status == "active"


def test_unknown_subscription_and_event_are_acknowledged(biz, paid_plan):
    assert post(event("subscription.activated", "sub_other", current_end=epoch(30)), event_id="e1").status_code == 200
    assert post(event("payment.captured", "sub_123"), event_id="e2").status_code == 200
    biz.refresh_from_db()
    assert biz.status == "trial"


def test_subscribe_calls_razorpay_with_plan_id(make_business, paid_plan, razorpay):
    biz, owner, _ = make_business()
    res = owner.post("/api/business/billing/subscribe/", {"plan_code": "counter-basic"}, format="json")
    assert res.status_code == 200, res.content
    assert res.json() == {"short_url": "https://rzp.io/i/pay"}
    sent = json.loads(razorpay[0].content)
    assert sent["plan_id"] == "plan_ABC" and sent["total_count"] == 120 and sent["customer_notify"] == 1
    assert razorpay[0].url.path == "/v1/subscriptions" and razorpay[0].headers["authorization"].startswith("Basic ")
    biz.refresh_from_db()
    assert biz.razorpay_subscription_id == "sub_123" and biz.status == "trial"


def test_unknown_plan_code_400(make_business, razorpay):
    _, owner, _ = make_business()
    assert owner.post("/api/business/billing/subscribe/", {"plan_code": "nope"}, format="json").status_code == 400
    assert not razorpay


def test_staff_cannot_subscribe(make_business, paid_plan, razorpay):
    _, _, staff = make_business()
    assert staff.post("/api/business/billing/subscribe/", {"plan_code": "counter-basic"}, format="json").status_code == 403


def test_provider_failure_is_502(make_business, paid_plan, monkeypatch):
    real = httpx.Client
    monkeypatch.setattr("business.razorpay.httpx.Client", lambda *a, **k: real(*a, **{**k, "transport": httpx.MockTransport(lambda r: httpx.Response(500))}))
    _, owner, _ = make_business()
    assert owner.post("/api/business/billing/subscribe/", {"plan_code": "counter-basic"}, format="json").status_code == 502


def test_buyable_counter_plans_listed_for_members(make_business, paid_plan):
    Plan.objects.create(code="hidden", name="No razorpay id", price_inr_month=1, daily_call_minutes=0, daily_assistant_requests=0, monthly_meeting_minutes=0, daily_phone_calls=0, counter_monthly_minutes=100)
    _, owner, _ = make_business()
    res = owner.get("/api/business/plans/")
    assert res.status_code == 200
    assert res.json() == [{"code": "counter-basic", "name": "Counter basic", "price_inr_month": 999, "counter_monthly_minutes": 2000, "counter_devices": 3}]


# ---- review fixes ----

def test_failed_apply_does_not_burn_the_event_id(biz, paid_plan, monkeypatch):
    body = event("subscription.charged", "sub_123", current_end=epoch(30))
    real = Plan.objects.filter
    calls = {"n": 0}

    def boom(*a, **k):
        calls["n"] += 1
        raise RuntimeError("db blip")

    monkeypatch.setattr(Plan.objects, "filter", boom)
    with pytest.raises(RuntimeError):
        apply_event(body, "evt_retry")
    monkeypatch.setattr(Plan.objects, "filter", real)
    assert not WebhookEvent.objects.filter(event_id="evt_retry").exists()
    assert apply_event(body, "evt_retry") is True
    biz.refresh_from_db()
    assert biz.status == "active"


def test_signed_non_object_body_is_400(biz):
    raw = b"[1,2]"
    sig = hmac.new(SECRET.encode(), raw, hashlib.sha256).hexdigest()
    res = APIClient().post("/api/billing/razorpay/webhook/", raw, content_type="application/json", HTTP_X_RAZORPAY_SIGNATURE=sig)
    assert res.status_code == 400


def test_renewal_of_old_subscription_still_matches_via_notes_after_a_new_subscribe(biz, paid_plan):
    Business.objects.filter(id=biz.id).update(razorpay_subscription_id="sub_NEW_unpaid")
    body = event("subscription.charged", "sub_123", current_end=epoch(30))
    body["payload"]["subscription"]["entity"]["notes"] = {"business_id": str(biz.id)}
    assert apply_event(body, "evt_old_sub") is True
    biz.refresh_from_db()
    assert biz.status == "active" and biz.razorpay_subscription_id == "sub_123"


def test_stale_refresh_does_not_lock_a_business_that_just_paid(biz, paid_plan):
    Business.objects.filter(id=biz.id).update(status="grace", period_end=timezone.now() - timedelta(days=9), grace_until=timezone.now() - timedelta(days=1))
    stale = Business.objects.get(id=biz.id)  # a tablet request loaded this row
    post(event("subscription.charged", "sub_123", current_end=epoch(30)), event_id="paid")  # payment lands
    assert refresh_status(stale) == "active"
    biz.refresh_from_db()
    assert biz.status == "active"
