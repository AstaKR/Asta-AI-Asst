from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone

from business.limits import BusinessLimit, check_business, refresh_status
from business.models import Business
from business.tests.test_counter_translate import tablet  # noqa: F401
from business.tests.test_pairing import device_client, issue, pair
from quick.models import QuickUsage
from quick.tests.test_quick import sarvam  # noqa: F401


@pytest.fixture(autouse=True)
def _settings(settings):
    settings.SARVAM_API_KEY = "test-key"
    settings.DAILY_LIMITS = {"call_seconds": 36000, "stt_seconds": 3600, "tts_chars": 100000, "translate_chars": 100000}
    cache.clear()


def make(make_business, **fields) -> Business:
    biz, _, _ = make_business()
    Business.objects.filter(id=biz.id).update(**fields)
    biz.refresh_from_db()
    return biz


def test_trial_expiry_locks(make_business):
    biz = make(make_business, trial_ends_at=timezone.now() - timedelta(minutes=1))
    assert refresh_status(biz) == "locked"
    biz.refresh_from_db()
    assert biz.status == "locked"


def test_trial_inside_window_stays_trial(make_business):
    biz = make(make_business)
    assert refresh_status(biz) == "trial"


def test_active_past_period_enters_grace_then_locks_after_5_days(make_business):
    end = timezone.now() - timedelta(days=1)
    biz = make(make_business, status="active", period_end=end)
    assert refresh_status(biz) == "grace"
    biz.refresh_from_db()
    assert abs((biz.grace_until - (end + timedelta(days=5))).total_seconds()) < 1
    assert refresh_status(biz, now=end + timedelta(days=5, seconds=1)) == "locked"


def test_active_inside_period_stays_active(make_business):
    biz = make(make_business, status="active", period_end=timezone.now() + timedelta(days=3))
    assert refresh_status(biz) == "active"


def test_soft_cap_flag_at_100_percent_and_block_at_150(make_business):
    biz = make(make_business)  # pilot plan: 300 minutes
    assert check_business(biz) == {"status": "trial", "soft_cap_reached": False}
    QuickUsage.objects.create(user=biz.service_user, kind="speech", target_language="ta", stt_seconds=300 * 60)
    assert check_business(biz)["soft_cap_reached"] is True
    QuickUsage.objects.create(user=biz.service_user, kind="speech", target_language="ta", stt_seconds=150 * 60)
    with pytest.raises(BusinessLimit) as exc:
        check_business(biz)
    assert exc.value.code == "business_cap"


def test_locked_business_translate_returns_402_business_locked(tablet, sarvam):
    biz, tab = tablet
    Business.objects.filter(id=biz.id).update(trial_ends_at=timezone.now() - timedelta(days=1))
    res = tab.post("/api/counter/translate/", {"text": "Hello", "source_language": "en", "target_language": "ta"}, format="json")
    assert res.status_code == 402 and res.json()["code"] == "business_locked"
    assert QuickUsage.objects.count() == 0


def test_hard_cap_blocks_translate_with_429(tablet, sarvam):
    biz, tab = tablet
    QuickUsage.objects.create(user=biz.service_user, kind="speech", target_language="ta", stt_seconds=450 * 60)
    res = tab.post("/api/counter/translate/", {"text": "Hello", "source_language": "en", "target_language": "ta"}, format="json")
    assert res.status_code == 429 and res.json()["code"] == "business_cap"


def test_config_describes_tablet_and_business(tablet):
    biz, tab = tablet
    body = tab.get("/api/counter/config/").json()
    assert body["business"]["name"] == biz.name
    assert body["staff_language"] == "ta" or body["staff_language"] == "en"
    assert body["status"] == "trial" and body["soft_cap_reached"] is False and body["plan"] == {"voice": True}


def test_config_still_answers_when_locked(tablet):
    biz, tab = tablet
    Business.objects.filter(id=biz.id).update(trial_ends_at=timezone.now() - timedelta(days=1))
    res = tab.get("/api/counter/config/")
    assert res.status_code == 200 and res.json()["status"] == "locked"


def test_heartbeat_updates_last_seen_and_reports_status(tablet):
    _, tab = tablet
    body = tab.post("/api/counter/heartbeat/", format="json").json()
    assert body == {"ok": True, "status": "trial", "soft_cap_reached": False}


def test_verify_pin_ok_and_wrong(make_business):
    biz, owner, _ = make_business()
    owner.put("/api/business/pin/", {"pin": "4321"}, format="json")
    tab = device_client(pair(issue(owner)).json()["token"])
    assert tab.post("/api/counter/verify-pin/", {"pin": "4321"}, format="json").json() == {"ok": True}
    assert tab.post("/api/counter/verify-pin/", {"pin": "0000"}, format="json").status_code == 400


def test_verify_pin_without_pin_set_is_400(tablet):
    _, tab = tablet
    res = tab.post("/api/counter/verify-pin/", {"pin": "1234"}, format="json")
    assert res.status_code == 400 and "PIN" in res.json()["detail"]


def test_verify_pin_locks_out_after_five_wrong(make_business):
    _, owner, _ = make_business()
    owner.put("/api/business/pin/", {"pin": "4321"}, format="json")
    tab = device_client(pair(issue(owner)).json()["token"])
    for _ in range(5):
        assert tab.post("/api/counter/verify-pin/", {"pin": "0000"}, format="json").status_code == 400
    assert tab.post("/api/counter/verify-pin/", {"pin": "4321"}, format="json").status_code == 429
