from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework.response import Response
from rest_framework.test import APIClient

from adminpanel import monitoring

pytestmark = pytest.mark.django_db
REPORT = "/api/monitoring/crash/"
SUMMARY = "/api/admin/monitoring/"


@pytest.fixture
def staff():
    cache.clear()
    client = APIClient()
    client.force_authenticate(get_user_model().objects.create_user(username="operator", is_staff=True))
    yield client
    cache.clear()


def test_staff_only_and_fixed_payload(staff):
    client = APIClient()
    assert client.get(SUMMARY).status_code == 403
    assert client.post(REPORT, {"platform": "web"}, format="json").status_code == 403
    client.force_authenticate(get_user_model().objects.create_user(username="ordinary"))
    assert client.get(SUMMARY).status_code == 403
    assert client.post(REPORT, {"platform": "web", "message": "private"}, format="json").status_code == 400
    for platform in ["web", "mobile", "web"]:
        assert client.post(REPORT, {"platform": platform}, format="json").status_code == 204
    result = staff.get(SUMMARY)
    assert result["Cache-Control"] == "no-store"
    assert result.json()["events"]["web_crash"]["count"] == 2
    assert result.json()["events"]["mobile_crash"]["count"] == 1
    assert b"private" not in result.content and b"ordinary" not in result.content


def test_status_classification_and_privacy(staff, caplog):
    login = "/api/auth/login/"
    assert APIClient().post(login, {"username": "private-user", "password": "secret-value"}, format="json").status_code == 400
    with patch("accounts.views.LoginView.post", return_value=Response(status=500)):
        assert APIClient().post(login).status_code == 500
    with patch("quick.views.QuickTextView.post", return_value=Response(status=502)):
        assert staff.post("/api/quick/text/", {"text": "private-text"}, format="json").status_code == 502
    with patch("calls.views.HealthView.get", return_value=Response(status=503)):
        assert staff.get("/api/health/").status_code == 503
    events = staff.get(SUMMARY).json()["events"]
    for name in ("login_error", "login_rejected", "translation_error", "api_error"):
        assert events[name]["count"] == 1
    for value in ("private-user", "secret-value", "private-text"):
        assert value not in str(events) + caplog.text


def test_cache_failure_preserves_response_and_reports_degraded(staff):
    with patch.object(cache, "add", side_effect=RuntimeError("sensitive")):
        assert APIClient().post("/api/auth/login/", {}, format="json").status_code == 400
    with patch.object(cache, "set", side_effect=RuntimeError("sensitive")):
        result = APIClient().get("/api/health/")
        assert result.status_code == 503 and result.json()["cache"] is False
        assert b"sensitive" not in result.content
    with patch.object(cache, "get_many", side_effect=RuntimeError):
        assert staff.get(SUMMARY).status_code == 503


def test_expiry_and_report_throttle(staff):
    for _ in range(6):
        assert staff.post(REPORT, {"platform": "web"}, format="json").status_code == 204
    assert staff.post(REPORT, {"platform": "web"}, format="json").status_code == 429
    future = staff.get(SUMMARY).json()["checked"] + 7200
    with patch.object(monitoring, "time") as clock:
        clock.time.return_value = future
        assert staff.get(SUMMARY).json()["events"]["web_crash"] == {"count": 0, "last": None}
