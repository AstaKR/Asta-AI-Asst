from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from business.models import CounterDevice, PairingCode


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()


def issue(owner, name="Front desk", lang="ta") -> str:
    res = owner.post("/api/business/devices/pairing-code/", {"device_name": name, "staff_language": lang}, format="json")
    assert res.status_code == 201, res.content
    return res.json()["code"]


def pair(code: str):
    return APIClient().post("/api/counter/pair/", {"code": code}, format="json")


def device_client(token: str) -> APIClient:
    c = APIClient()
    c.credentials(HTTP_AUTHORIZATION=f"Device {token}")
    return c


def test_pair_with_valid_code_returns_token(make_business):
    biz, owner, _ = make_business()
    res = pair(issue(owner))
    assert res.status_code == 200, res.content
    body = res.json()
    device = CounterDevice.objects.get(business=biz)
    assert device.name == "Front desk" and device.staff_language == "ta"
    assert body["device"] == {"id": device.id, "name": "Front desk"}
    assert body["token"] and device.token_hash != body["token"]


def test_code_is_single_use(make_business):
    _, owner, _ = make_business()
    code = issue(owner)
    assert pair(code).status_code == 200
    assert pair(code).status_code == 400


def test_expired_code_rejected(make_business):
    _, owner, _ = make_business()
    code = issue(owner)
    PairingCode.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
    res = pair(code)
    assert res.status_code == 400 and "expired" in res.json()["detail"]


def test_wrong_code_400_and_sixth_attempt_throttled(make_business):
    for _ in range(5):
        assert pair("ZZZZZZZZ").status_code == 400
    assert pair("ZZZZZZZZ").status_code == 429


def test_device_token_authenticates_heartbeat(make_business):
    _, owner, _ = make_business()
    token = pair(issue(owner)).json()["token"]
    res = device_client(token).post("/api/counter/heartbeat/", format="json")
    assert res.status_code == 200 and res.json()["ok"] is True
    assert CounterDevice.objects.get().last_seen_at is not None


def test_revoked_device_token_rejected_401(make_business):
    _, owner, _ = make_business()
    token = pair(issue(owner)).json()["token"]
    device = CounterDevice.objects.get()
    assert owner.delete(f"/api/business/devices/{device.id}/").status_code == 204
    assert device_client(token).post("/api/counter/heartbeat/", format="json").status_code == 401


def test_device_limit_enforced(make_business):
    _, owner, _ = make_business()  # pilot plan allows 2 tablets
    for i in range(2):
        assert pair(issue(owner, name=f"Tablet {i}")).status_code == 200
    res = owner.post("/api/business/devices/pairing-code/", {"device_name": "Third", "staff_language": "en"}, format="json")
    assert res.status_code == 409


def test_device_token_rejected_on_user_api(make_business):
    _, owner, _ = make_business()
    token = pair(issue(owner)).json()["token"]
    assert device_client(token).get("/api/me/plan/").status_code == 403


def test_staff_cannot_issue_code(make_business):
    _, _, staff = make_business()
    res = staff.post("/api/business/devices/pairing-code/", {"device_name": "X", "staff_language": "en"}, format="json")
    assert res.status_code == 403


# ---- review fixes ----

def test_lost_claim_race_issues_no_second_device(make_business, monkeypatch):
    _, owner, _ = make_business()
    code = issue(owner)
    monkeypatch.setattr("business.counter_views._claim_code", lambda record: False)
    assert pair(code).status_code == 400
    assert CounterDevice.objects.count() == 0


def test_tablet_can_unpair_itself_with_the_staff_pin(make_business):
    _, owner, _ = make_business()
    owner.put("/api/business/pin/", {"pin": "4321"}, format="json")
    tab = device_client(pair(issue(owner)).json()["token"])
    assert tab.post("/api/counter/unpair/", {"pin": "0000"}, format="json").status_code == 400
    assert tab.post("/api/counter/unpair/", {"pin": "4321"}, format="json").status_code == 204
    assert CounterDevice.objects.get().revoked_at is not None
    assert tab.post("/api/counter/heartbeat/", format="json").status_code == 401
    # the slot is free again
    assert pair(issue(owner, name="Again")).status_code == 200


def test_unpairing_cannot_be_used_to_guess_the_pin(make_business):
    _, owner, _ = make_business()
    owner.put("/api/business/pin/", {"pin": "4321"}, format="json")
    tab = device_client(pair(issue(owner)).json()["token"])
    for i in range(5):
        assert tab.post("/api/counter/unpair/", {"pin": f"000{i}"}, format="json").status_code == 400
    assert tab.post("/api/counter/unpair/", {"pin": "4321"}, format="json").status_code == 429
    assert tab.post("/api/counter/verify-pin/", {"pin": "4321"}, format="json").status_code == 429
    assert CounterDevice.objects.get().revoked_at is None


def test_an_odd_device_header_is_refused_not_an_error(db):
    from rest_framework.test import APIClient

    assert APIClient().get("/api/counter/config/", HTTP_AUTHORIZATION=b"Device \xff\xfe").status_code == 401
