import httpx
import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile

from business.tests.test_counter_translate import tablet  # noqa: F401
from quick.models import QuickUsage
from quick.tests.test_quick import sarvam, wav  # noqa: F401

BODY = {"text": "Hello", "source_language": "en", "target_language": "ta"}


@pytest.fixture(autouse=True)
def _settings(settings, monkeypatch):
    settings.SARVAM_API_KEY = "test-key"
    settings.DAILY_LIMITS = {"call_seconds": 36000, "stt_seconds": 3600, "tts_chars": 100000, "translate_chars": 100000}
    monkeypatch.setattr("meetings.sarvam_client.time.sleep", lambda s: None)
    cache.clear()


def fail_with(monkeypatch, handler):
    real = httpx.Client
    monkeypatch.setattr("meetings.sarvam_client.httpx.Client", lambda *a, **k: real(*a, **{**k, "transport": httpx.MockTransport(handler)}))


def test_sarvam_400_for_unsupported_text_returns_plain_message(tablet, monkeypatch):
    fail_with(monkeypatch, lambda r: httpx.Response(400, json={"error": {"message": "Text must contain at least one character from the allowed languages"}}))
    res = tablet[1].post("/api/counter/translate/", BODY, format="json")
    assert res.status_code == 422
    assert res.json() == {"detail": "That could not be understood. Please check the chosen language and try again.", "code": "unsupported_text"}
    assert QuickUsage.objects.count() == 0


def test_provider_timeout_returns_try_again_and_no_usage_row(tablet, monkeypatch):
    def timeout(request):
        raise httpx.ReadTimeout("slow", request=request)

    fail_with(monkeypatch, timeout)
    res = tablet[1].post("/api/counter/translate/", BODY, format="json")
    assert res.status_code == 502
    assert res.json() == {"detail": "The translator is busy. Please try again.", "code": "provider"}
    assert QuickUsage.objects.count() == 0


def test_daily_budget_is_reported_as_provider_busy(tablet, sarvam, settings):
    settings.DAILY_LIMITS = {**settings.DAILY_LIMITS, "translate_chars": 1}
    res = tablet[1].post("/api/counter/translate/", BODY, format="json")
    assert res.status_code == 429 and res.json()["code"] == "provider"


def test_silent_audio_returns_no_speech_with_plain_message(tablet, sarvam):
    sarvam.state["transcript"] = ""
    clip = SimpleUploadedFile("c.wav", wav(1.0), content_type="audio/wav")
    res = tablet[1].post("/api/counter/speech/", {"file": clip, "source_language": "auto", "target_language": "ta", "speak": "false"}, format="multipart")
    assert res.status_code == 422
    assert res.json() == {"detail": "I did not hear anything. Please speak again.", "code": "no_speech"}


def test_unknown_language_message_is_kept(tablet, sarvam):
    sarvam.state["language"] = "fr-FR"
    clip = SimpleUploadedFile("c.wav", wav(1.0), content_type="audio/wav")
    res = tablet[1].post("/api/counter/speech/", {"file": clip, "source_language": "auto", "target_language": "ta", "pair": "en,ta", "speak": "false"}, format="multipart")
    assert res.status_code == 422 and res.json()["code"] == "unknown_language"
