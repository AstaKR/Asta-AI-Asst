import httpx
import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from accounts import push
from accounts.models import PushDevice

TOKEN = "ExponentPushToken[abc123]"


@pytest.fixture
def user(db):
    return get_user_model().objects.create_user("ravi", password="pw-12345-long")


def test_register_and_remove_token(user):
    c = APIClient()
    c.force_authenticate(user)
    assert c.post("/api/push/register/", {"token": "nonsense"}, format="json").status_code == 400
    assert c.post("/api/push/register/", {"token": TOKEN}, format="json").status_code == 204
    assert PushDevice.objects.filter(user=user, token=TOKEN).count() == 1
    assert c.delete("/api/push/register/", {"token": TOKEN}, format="json").status_code == 204
    assert not PushDevice.objects.exists()


def test_token_moves_to_the_new_account(user, db):
    other = get_user_model().objects.create_user("sita", password="pw-12345-long")
    PushDevice.objects.create(user=user, token=TOKEN)
    c = APIClient()
    c.force_authenticate(other)
    c.post("/api/push/register/", {"token": TOKEN}, format="json")
    assert PushDevice.objects.get(token=TOKEN).user == other


def test_send_push_posts_to_expo_and_drops_dead_tokens(user, monkeypatch):
    PushDevice.objects.create(user=user, token=TOKEN)
    seen = {}

    class Resp:
        status_code = 200

        def json(self):
            return {"data": [{"status": "error", "details": {"error": "DeviceNotRegistered"}}]}

    def fake_post(url, json, headers, timeout):
        seen["json"] = json
        return Resp()

    monkeypatch.setattr(httpx, "post", fake_post)
    push.send_push(user, "Asha", "Incoming Asta Talk call", {"type": "incoming_call"})
    assert seen["json"][0]["to"] == TOKEN and seen["json"][0]["title"] == "Asha"
    assert not PushDevice.objects.exists()


def test_send_push_never_raises(user, monkeypatch):
    PushDevice.objects.create(user=user, token=TOKEN)

    def boom(*a, **k):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(httpx, "post", boom)
    push.send_push(user, "Asha", "x")  # must not raise
    assert PushDevice.objects.exists()
