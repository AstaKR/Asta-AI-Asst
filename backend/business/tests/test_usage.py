from datetime import datetime, timedelta

import pytest
from django.utils import timezone

from business.models import CounterDevice
from quick.models import QuickUsage


def at(day: str, hour: int = 10) -> datetime:
    return timezone.make_aware(datetime.fromisoformat(f"{day}T{hour:02d}:00:00"))


def add(biz, device, when, *, seconds=60, kind="speech", source="en", target="ta"):
    row = QuickUsage.objects.create(user=biz.service_user, device=device, kind=kind, source_language=source, target_language=target, stt_seconds=seconds)
    QuickUsage.objects.filter(id=row.id).update(created_at=when)


@pytest.fixture
def biz_with_device(make_business):
    biz, owner, staff = make_business()
    device = CounterDevice.objects.create(business=biz, name="Front", token_hash="h1", last_seen_at=timezone.now())
    return biz, device, owner, staff


def test_usage_groups_by_day(biz_with_device):
    biz, device, owner, _ = biz_with_device
    add(biz, device, at("2026-12-01"), seconds=90)
    add(biz, device, at("2026-12-01", 15), seconds=30)
    add(biz, device, at("2026-12-02"), seconds=60)
    add(biz, device, at("2026-12-02", 11), kind="text", seconds=0)  # typed text: not a conversation, no minutes
    body = owner.get("/api/business/usage/?from=2026-12-01&to=2026-12-31").json()
    assert body["days"] == [
        {"date": "2026-12-01", "minutes": 2.0, "conversations": 2},
        {"date": "2026-12-02", "minutes": 1.0, "conversations": 1},
    ]
    assert body["languages"] == [{"pair": "en→ta", "count": 3}]
    assert {h["hour"]: h["count"] for h in body["hours"]} == {10: 2, 15: 1}


def test_usage_reports_device_online_state(biz_with_device):
    biz, device, owner, _ = biz_with_device
    CounterDevice.objects.create(business=biz, name="Back", token_hash="h2", last_seen_at=timezone.now() - timedelta(minutes=10))
    devices = {d["name"]: d["online"] for d in owner.get("/api/business/usage/").json()["devices"]}
    assert devices == {"Front": True, "Back": False}


def test_usage_scoped_to_own_business(biz_with_device, make_business):
    biz, device, owner, _ = biz_with_device
    other, other_owner, _ = make_business("Other Shop")
    other_device = CounterDevice.objects.create(business=other, name="X", token_hash="h3")
    add(other, other_device, at("2026-12-01"), seconds=600)
    add(biz, device, at("2026-12-01"), seconds=60)
    body = owner.get("/api/business/usage/?from=2026-12-01&to=2026-12-31").json()
    assert [d["minutes"] for d in body["days"]] == [1.0]


def test_csv_has_header_and_rows(biz_with_device):
    biz, device, owner, _ = biz_with_device
    add(biz, device, at("2026-12-01"), seconds=90)
    res = owner.get("/api/business/usage.csv?from=2026-12-01&to=2026-12-31")
    assert res.status_code == 200 and res["Content-Type"].startswith("text/csv")
    assert res.content.decode().splitlines() == ["date,minutes,conversations", "2026-12-01,1.5,1"]


def test_staff_can_read_usage(biz_with_device):
    _, _, _, staff = biz_with_device
    assert staff.get("/api/business/usage/").status_code == 200


def test_usage_requires_a_business(db):
    from django.contrib.auth import get_user_model
    from rest_framework.test import APIClient

    get_user_model().objects.create_user(username="lonely", password="c0rrect-Horse-battery")
    c = APIClient()
    c.login(username="lonely", password="c0rrect-Horse-battery")
    assert c.get("/api/business/usage/").status_code == 404


def test_bad_date_is_400(biz_with_device):
    _, _, owner, _ = biz_with_device
    assert owner.get("/api/business/usage/?from=yesterday").status_code == 400
