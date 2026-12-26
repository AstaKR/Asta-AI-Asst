"""Phone routing requires a current provider-approved challenge."""
from datetime import timedelta
from unittest.mock import Mock

import httpx
import pytest
from django.core.cache import cache
from django.utils import timezone
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from accounts.models import PhoneChallenge, PhoneNumber
from calls.direct import DirectError, find_user

User = get_user_model()
pytestmark = pytest.mark.django_db
URL = "/api/auth/phone/"
NUMBER = "+919876543210"
SID = "VE" + "a" * 32


@pytest.fixture(autouse=True)
def provider(settings, monkeypatch):
    cache.clear()
    settings.TWILIO_ACCOUNT_SID = "test"
    settings.TWILIO_AUTH_TOKEN = "test"
    settings.TWILIO_VERIFY_SERVICE_SID = "service"
    settings.SMS_ALLOWED_PREFIXES = ["+91"]
    settings.SMS_DAILY_LIMIT = 100
    destinations = {}

    def post(url, data, **kwargs):
        if url.endswith("/Verifications"):
            destinations[SID] = data["To"]
            status = "pending"
        else:
            assert data["VerificationSid"] == SID
            status = "approved" if data["Code"] == "123456" else "pending"
        return httpx.Response(200, request=httpx.Request("POST", url),
                              json={"sid": SID, "to": destinations[SID], "status": status})

    fake = Mock(side_effect=post)
    monkeypatch.setattr("accounts.sms.httpx.post", fake)
    yield fake
    cache.clear()


def client_for(username):
    user = User.objects.create_user(username=username)
    client = APIClient()
    client.force_authenticate(user)
    return client, user


def send(client, number=NUMBER):
    return client.post(URL + "request/", {"number": number}, format="json")


def verify(client, number=NUMBER, code="123456"):
    return client.put(URL, {"number": number, "code": code}, format="json")


def test_verification_required_and_single_use(provider):
    c, user = client_for("asha")
    assert c.put(URL, {"number": NUMBER}, format="json").status_code == 400
    assert send(c, "98765 43210").json()["sent_to"] == NUMBER
    assert verify(c, code="111111").status_code == 400
    with pytest.raises(DirectError):
        find_user(NUMBER)
    assert verify(c).json()["phone_number"] == NUMBER
    assert find_user(NUMBER) == user
    assert verify(c).status_code == 400
    assert provider.call_count == 3


def test_account_and_number_binding_and_expiry(provider):
    a, user = client_for("asha")
    b, _ = client_for("ravi")
    send(a)
    assert verify(b).status_code == 400
    assert verify(a, "+919123456789").status_code == 400
    PhoneChallenge.objects.filter(user=user).update(expires_at=timezone.now()-timedelta(seconds=1))
    assert verify(a).status_code == 400
    assert provider.call_count == 1


def test_no_sms_without_configuration_or_for_invalid_region(settings, provider):
    c, _ = client_for("asha")
    assert send(c, "12").status_code == 400
    assert send(c, "+12025550123").status_code == 400
    settings.TWILIO_AUTH_TOKEN = ""
    assert send(c).status_code == 503
    assert provider.call_count == 0


def test_rate_and_attempt_limits(provider):
    c, _ = client_for("asha")
    assert send(c).status_code == 200
    assert send(c).status_code == 429
    for _ in range(5):
        assert verify(c, code="000000").status_code == 400
    assert verify(c).status_code == 400
    assert provider.call_count == 6


def test_legacy_claim_cannot_route_or_block_new_owner():
    c, legacy = client_for("old")
    PhoneNumber.objects.create(user=legacy, number=NUMBER)
    assert c.get("/api/auth/me/").json()["phone_number"] is None
    with pytest.raises(DirectError):
        find_user(NUMBER)
    a, user = client_for("asha")
    assert a.post("/api/contacts/sync/", {"items":[{"number": NUMBER}]}, format="json").json()["added"] == []
    send(a)
    assert verify(a).status_code == 200
    assert find_user(NUMBER) == user
    cache.clear()
    send(c)
    assert verify(c).status_code == 409
    assert find_user(NUMBER) == user


def test_replacement_requires_proof_and_removal_cancels_pending():
    c, user = client_for("asha")
    send(c)
    verify(c)
    other = "+919123456789"
    send(c, other)
    assert find_user(NUMBER) == user
    assert verify(c, other).json()["phone_number"] == other
    assert PhoneNumber.objects.filter(user=user).count() == 1
    send(c, "+919111111111")
    assert c.delete(URL).json()["phone_number"] is None
    assert not PhoneNumber.objects.filter(user=user).exists()
    assert not PhoneChallenge.objects.filter(user=user).exists()


def test_provider_failure_does_not_link_number(provider):
    c, _ = client_for("asha")
    provider.side_effect = httpx.ConnectTimeout("timeout")
    assert send(c).status_code == 503
    assert verify(c).status_code == 400
    assert not PhoneNumber.objects.exists()
