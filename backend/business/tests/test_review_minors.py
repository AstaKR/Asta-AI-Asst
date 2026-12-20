"""Fixes for the deferred minor findings of the whole-branch review."""
from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from business.models import Business, CounterDevice, PairingCode
from business.tests.test_pairing import device_client, issue, pair
from business.tests.test_razorpay import SECRET, _keys, epoch, event, post, paid_plan, biz  # noqa: F401
from business.tests.conftest import PASSWORD, login


@pytest.fixture(autouse=True)
def _clear():
    cache.clear()


def test_m1_pairing_limit_ignores_a_spoofed_forwarded_for_header(db):
    c = APIClient()
    for i in range(5):
        assert c.post("/api/counter/pair/", {"code": "ZZZZZZZZ"}, format="json", HTTP_X_FORWARDED_FOR=f"10.0.0.{i}").status_code == 400
    assert c.post("/api/counter/pair/", {"code": "ZZZZZZZZ"}, format="json", HTTP_X_FORWARDED_FOR="10.0.0.99").status_code == 429


def test_m4_owner_view_refreshes_an_expired_trial(make_business):
    biz_, owner, _ = make_business()
    Business.objects.filter(id=biz_.id).update(trial_ends_at=timezone.now() - timedelta(days=1))
    assert owner.get("/api/business/me/").json()["status"] == "locked"


def test_m7_service_user_is_hidden_from_admin_lists_and_counts(make_business):
    biz_, _, _ = make_business()
    admin = get_user_model().objects.create_superuser(username="boss", password=PASSWORD)
    c = login("boss")
    names = [u["username"] for u in c.get("/api/admin/users/").json()["results"]]
    assert biz_.service_user.username not in names and "boss" in names
    assert c.patch(f"/api/admin/users/{biz_.service_user.id}/", {"is_active": False}, format="json").status_code == 404


def test_m7_deactivating_the_service_user_stops_its_tablets(make_business):
    biz_, owner, _ = make_business()
    tab = device_client(pair(issue(owner)).json()["token"])
    get_user_model().objects.filter(id=biz_.service_user_id).update(is_active=False)
    assert tab.post("/api/counter/heartbeat/", format="json").status_code == 401


def test_m9_cancelled_subscription_has_no_extra_grace(biz, paid_plan):
    post(event("subscription.activated", "sub_123", current_end=epoch(10)), event_id="e1")
    post(event("subscription.cancelled", "sub_123"), event_id="e2")
    biz.refresh_from_db()
    from business.limits import refresh_status

    assert refresh_status(biz) == "active"
    assert refresh_status(biz, now=biz.period_end + timedelta(seconds=1)) == "locked"


def test_m9_activated_without_an_end_date_still_expires(biz, paid_plan):
    post(event("subscription.activated", "sub_123"), event_id="e1")
    biz.refresh_from_db()
    assert biz.status == "active" and biz.period_end is not None and biz.period_end > timezone.now()


def test_m9_unexpected_razorpay_reply_is_502(make_business, paid_plan, monkeypatch):
    import httpx

    real = httpx.Client
    monkeypatch.setattr("business.razorpay.httpx.Client", lambda *a, **k: real(*a, **{**k, "transport": httpx.MockTransport(lambda r: httpx.Response(200, json={"unexpected": 1}))}))
    _, owner, _ = make_business()
    assert owner.post("/api/business/billing/subscribe/", {"plan_code": "counter-basic"}, format="json").status_code == 502


def test_m11_unused_pairing_codes_do_not_block_new_ones(make_business):
    _, owner, _ = make_business()  # pilot plan: 2 tablets
    assert pair(issue(owner, name="A")).status_code == 200
    issue(owner, name="B")  # code issued but never used
    res = owner.post("/api/business/devices/pairing-code/", {"device_name": "C", "staff_language": "en"}, format="json")
    assert res.status_code == 201


def test_m2_wrong_code_counter_counts_exactly_under_repeated_failures(db):
    c = APIClient()
    for _ in range(5):
        c.post("/api/counter/pair/", {"code": "ZZZZZZZZ"}, format="json")
    assert cache.get("counter-pair-fail:127.0.0.1") == 5
