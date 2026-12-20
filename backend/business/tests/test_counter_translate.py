import pytest
from django.core.cache import cache

from business.models import CounterDevice
from business.tests.test_pairing import device_client, issue, pair
from quick.models import QuickUsage
from quick.tests.test_quick import api, sarvam, wav  # noqa: F401  (fixtures reused)


@pytest.fixture(autouse=True)
def _settings(settings):
    settings.SARVAM_API_KEY = "test-key"
    settings.DAILY_LIMITS = {"call_seconds": 36000, "stt_seconds": 3600, "tts_chars": 100000, "translate_chars": 100000}
    cache.clear()


@pytest.fixture
def tablet(make_business):
    biz, owner, _ = make_business()
    token = pair(issue(owner)).json()["token"]
    return biz, device_client(token)


def test_translate_with_device_token_records_usage_for_device(tablet, sarvam):
    biz, tab = tablet
    res = tab.post("/api/counter/translate/", {"text": "Hello", "source_language": "en", "target_language": "ta"}, format="json")
    assert res.status_code == 200, res.content
    assert res.json()["translation"] == "[ta-IN] Hello"
    usage = QuickUsage.objects.get()
    assert usage.user == biz.service_user and usage.device == CounterDevice.objects.get()


def test_speak_records_tts_chars(tablet, sarvam):
    _, tab = tablet
    res = tab.post("/api/counter/speak/", {"text": "வணக்கம்", "language": "ta"}, format="json")
    assert res.status_code == 200, res.content
    usage = QuickUsage.objects.get()
    assert usage.tts_chars == len("வணக்கம்") and usage.device is not None


def test_speech_endpoint_records_stt_seconds_for_device(tablet, sarvam):
    from django.core.files.uploadedfile import SimpleUploadedFile

    _, tab = tablet
    clip = SimpleUploadedFile("c.wav", wav(1.5), content_type="audio/wav")
    res = tab.post("/api/counter/speech/", {"file": clip, "source_language": "auto", "target_language": "ta", "speak": "false"}, format="multipart")
    assert res.status_code == 200, res.content
    usage = QuickUsage.objects.get()
    assert round(usage.stt_seconds, 1) == 1.5 and usage.device is not None


def test_normal_user_session_cannot_call_counter_endpoints(api, sarvam):
    res = api.post("/api/counter/translate/", {"text": "Hello", "source_language": "en", "target_language": "ta"}, format="json")
    assert res.status_code in (401, 403)
    assert QuickUsage.objects.count() == 0


def test_quick_endpoints_still_record_without_device(api, sarvam):
    res = api.post("/api/quick/text/", {"text": "Hello", "source_language": "en", "target_language": "ta"}, format="json")
    assert res.status_code == 200
    assert QuickUsage.objects.get().device is None
