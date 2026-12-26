"""Buying 30 days of a plan. The rule that matters: a plan changes only when Razorpay says it was paid, and once."""

import hashlib
import hmac
import json
from datetime import timedelta

import httpx
import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from billing.limits import PlanLimit, check_assistant, plan_for
from billing.models import Payment, Plan, Subscription

pytestmark = pytest.mark.django_db
User = get_user_model()
SECRET = "webhook-secret-for-tests"


@pytest.fixture(autouse=True)
def _keys(settings):
    cache.clear()  # the checkout rate limit
    settings.RAZORPAY_KEY_ID = "rzp_live_abcdefghijklmn"
    settings.RAZORPAY_KEY_SECRET = "s" * 24
    settings.RAZORPAY_WEBHOOK_SECRET = SECRET
    settings.DEBUG = False
    settings.CSRF_TRUSTED_ORIGINS = ["https://asta.example", "https://other.example"]


class FakeRazorpay:
    def __init__(self):
        self.links, self.sent, self.fail = {}, [], False

    def __call__(self, request: httpx.Request):
        if self.fail:
            return httpx.Response(500, json={})
        if request.method == "POST":
            body = json.loads(request.content)
            self.sent.append(body)
            link = {**body, "id": f"plink_{len(self.links) + 1}", "short_url": f"https://rzp.io/i/{len(self.links) + 1}", "status": "created", "amount_paid": 0, "payments": []}
            self.links[link["id"]] = link
            return httpx.Response(200, json=link)
        return httpx.Response(200, json=self.links[request.url.path.rsplit("/", 1)[1]])

    def pay(self, link_id=None, **changes):
        link = self.links[link_id or list(self.links)[-1]]
        link.update({"status": "paid", "amount_paid": link["amount"], "payments": [{"payment_id": "pay_1"}], **changes})
        return link


@pytest.fixture
def rzp(monkeypatch):
    fake, real = FakeRazorpay(), httpx.Client
    monkeypatch.setattr("billing.payments.httpx.Client", lambda *a, **k: real(*a, **{**k, "transport": httpx.MockTransport(fake)}))
    return fake


@pytest.fixture
def user():
    return User.objects.create_user("buyer", password="x-pass-123")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def buy(client, plan="pro", **headers):
    return client.post("/api/me/plan/checkout/", {"plan": plan}, format="json", **headers)


def check(client):
    return client.post("/api/me/plan/check/")


def webhook(link, *, event="payment_link.paid", event_id="evt_1", secret=SECRET):
    raw = json.dumps({"event": event, "payload": {"payment_link": {"entity": link}, "payment": {"entity": {"id": "pay_hook"}}}}).encode()
    sig = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return APIClient().post("/api/billing/razorpay/webhook/", raw, content_type="application/json", HTTP_X_RAZORPAY_SIGNATURE=sig, HTTP_X_RAZORPAY_EVENT_ID=event_id)


def days_left(user):
    return (Subscription.objects.get(user=user).expires_at - timezone.now()).total_seconds() / 86400


def test_checkout_makes_a_payment_page_but_gives_nothing_yet(client, user, rzp):
    res = buy(client)
    assert res.status_code == 201 and res.json() == {"url": "https://rzp.io/i/1"}
    sent = rzp.sent[0]
    assert (sent["amount"], sent["currency"], sent["accept_partial"]) == (49900, "INR", False)
    assert sent["callback_url"] == "https://asta.example/paid" and "buyer" not in json.dumps(sent)
    assert plan_for(user).code == "free" and Payment.objects.get().status == "created"


def test_paying_gives_30_days_once(client, user, rzp):
    buy(client)
    assert check(client).json()["paid"] is False and plan_for(user).code == "free"
    rzp.pay()
    out = check(client).json()
    assert out["paid"] is True and out["plan"]["code"] == "pro" and out["expires_at"]
    assert days_left(user) == pytest.approx(30, abs=0.01)
    check(client)
    assert webhook(rzp.links["plink_1"]).status_code == 200  # the webhook arrives after the check
    assert days_left(user) == pytest.approx(30, abs=0.01)
    pay = Payment.objects.get()
    assert pay.status == "paid" and pay.payment_id == "pay_1" and pay.access_until


def test_webhook_alone_is_enough_and_a_replay_adds_nothing(client, user, rzp):
    buy(client)
    link = rzp.pay()
    assert webhook(link).status_code == 200 and webhook(link).status_code == 200 and webhook(link, event_id="evt_2").status_code == 200
    assert plan_for(user).code == "pro" and days_left(user) == pytest.approx(30, abs=0.01)
    assert Payment.objects.get().payment_id == "pay_hook" and check(client).json()["paid"] is True
    Payment.objects.update(paid_at=timezone.now() - timedelta(hours=1))
    assert check(client).json()["paid"] is False  # an old payment is not mistaken for a new one


def test_forged_webhook_changes_nothing(client, user, rzp):
    buy(client)
    assert webhook(rzp.pay(), secret="some-other-secret-value").status_code == 400
    assert plan_for(user).code == "free"


@pytest.mark.parametrize("changes", [{"amount_paid": 100}, {"currency": "USD"}, {"status": "partially_paid"}])
def test_wrong_amount_currency_or_part_payment_gives_nothing(client, user, rzp, changes):
    buy(client)
    webhook(rzp.pay(**changes))
    assert plan_for(user).code == "free" and Payment.objects.get().status == "created"


def test_renewing_early_adds_to_the_days_left(client, user, rzp):
    Subscription.objects.create(user=user, plan=Plan.objects.get(code="pro"), expires_at=timezone.now() + timedelta(days=10))
    buy(client)
    rzp.pay()
    check(client)
    assert days_left(user) == pytest.approx(40, abs=0.01)


def test_changing_plan_carries_the_days_left_by_value(client, user, rzp):
    Subscription.objects.create(user=user, plan=Plan.objects.get(code="pro"), expires_at=timezone.now() + timedelta(days=15))
    buy(client, "business")
    rzp.pay()
    check(client)
    assert plan_for(user).code == "business" and days_left(user) == pytest.approx(30 + 15 * 499 / 1499, abs=0.01)


def test_after_the_paid_days_the_user_is_on_free_again(user):
    Subscription.objects.create(user=user, plan=Plan.objects.get(code="pro"), expires_at=timezone.now() - timedelta(seconds=1))
    assert plan_for(user).code == "free"


def test_double_click_makes_one_link(client, rzp):
    assert buy(client).json() == buy(client).json()
    assert len(rzp.sent) == 1 and Payment.objects.count() == 1


def test_the_price_at_purchase_counts(client, user, rzp):
    buy(client)
    Plan.objects.filter(code="pro").update(price_inr_month=999)
    rzp.pay()
    check(client)
    assert plan_for(user).code == "pro" and Payment.objects.get().amount_inr == 499


@pytest.mark.parametrize("code", ["free", "counter-pilot", "nope"])
def test_only_paid_personal_plans_are_sold(client, rzp, code):
    assert buy(client, code).status_code == 400 and not rzp.sent


def test_plan_without_end_from_an_administrator_is_not_replaced(client, user, rzp):
    Subscription.objects.create(user=user, plan=Plan.objects.get(code="pro"))
    assert buy(client).status_code == 409 and client.get("/api/me/plan/").json()["buyable"] == []


def test_without_keys_nothing_is_for_sale(client, rzp, settings):
    settings.RAZORPAY_KEY_SECRET = ""
    out = client.get("/api/me/plan/").json()
    assert out["payments"] is False and out["buyable"] == [] and buy(client).status_code == 503


def test_test_keys_on_a_live_server_are_for_administrators_only(client, user, rzp, settings):
    """Anyone can look up Razorpay's test card, so test mode must not hand out plans."""
    settings.RAZORPAY_KEY_ID = "rzp_test_abcdefghijklmn"
    assert client.get("/api/me/plan/").json()["payments"] is False and buy(client).status_code == 503
    User.objects.filter(pk=user.pk).update(is_staff=True)
    user.refresh_from_db()
    assert client.get("/api/me/plan/").json()["payments_test"] is True and buy(client).status_code == 201
    assert Payment.objects.get().test is True


def test_provider_trouble_is_reported_and_nothing_is_saved(client, rzp):
    rzp.fail = True
    assert buy(client).status_code == 502 and not Payment.objects.exists()


def test_return_address_is_only_ever_one_of_ours(client, rzp):
    buy(client, HTTP_ORIGIN="https://evil.example")
    buy(client, "business", HTTP_ORIGIN="https://other.example")
    assert [s["callback_url"] for s in rzp.sent] == ["https://asta.example/paid", "https://other.example/paid"]


def test_another_user_cannot_settle_or_see_the_payment(client, user, rzp):
    buy(client)
    rzp.pay()
    other = APIClient()
    other.force_authenticate(User.objects.create_user("other", password="x-pass-123"))
    assert other.post("/api/me/plan/check/").json()["paid"] is False
    assert other.get("/api/admin/payments/").status_code == 403


def test_expired_link_is_closed(client, rzp):
    buy(client)
    rzp.links["plink_1"]["status"] = "expired"
    check(client)
    assert Payment.objects.get().status == "closed"


def test_payment_record_outlives_the_account(client, user, rzp):
    buy(client)
    rzp.pay()
    check(client)
    user.delete()
    assert Payment.objects.get().user is None


def test_limit_message_points_to_upgrade_only_when_it_can_be_bought(user, settings):
    Plan.objects.filter(code="free").update(daily_assistant_requests=0)
    with pytest.raises(PlanLimit, match="Settings"):
        check_assistant(user)
    settings.RAZORPAY_KEY_ID = ""
    from integrations import secrets

    secrets.clear_cache()
    with pytest.raises(PlanLimit, match="administrator"):
        check_assistant(user)


def test_admin_list_counts_real_money_and_admin_plan_change_has_no_end(client, user, rzp):
    buy(client)
    rzp.pay()
    check(client)
    Payment.objects.create(plan=Plan.objects.get(code="pro"), amount_inr=499, days=30, status="paid", test=True, paid_at=timezone.now(), reference="t", link_id="t", url="https://rzp.io/t")
    admin = APIClient()
    admin.force_authenticate(User.objects.create_user("boss", password="x-pass-123", is_staff=True))
    out = admin.get("/api/admin/payments/").json()
    assert out["month_total_inr"] == 499 and out["count"] == 2 and {r["user"] for r in out["results"]} == {"buyer", None}
    admin.patch(f"/api/admin/users/{user.pk}/", {"plan": "business"}, format="json")
    assert Subscription.objects.get(user=user).expires_at is None


def test_a_second_purchase_waits_for_its_own_payment(client, rzp):
    buy(client)
    rzp.pay()
    assert check(client).json()["paid"] is True
    buy(client, "business")
    assert check(client).json()["paid"] is False
    rzp.pay()
    out = check(client).json()
    assert out["paid"] is True and out["plan"]["code"] == "business"
