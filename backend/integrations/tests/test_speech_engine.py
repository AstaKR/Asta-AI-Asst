import hashlib
import re
from pathlib import Path

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from rest_framework.test import APIClient

from integrations import tinyasr
from integrations.engines import Engines, engine_for
from integrations.models import EngineChoice, SecretAuditLog
from meetings.errors import ProviderNotConfigured, ProviderUnavailable
from quick.models import QuickUsage
from quick.tests.test_quick import sarvam, wav  # noqa: F401 (sarvam is a fixture)

URL = "/api/admin/speech-engine/"


@pytest.fixture(autouse=True)
def _settings(settings, tmp_path):
    settings.STT_ENGINE = settings.CALL_STT_ENGINE = settings.TRANSLATE_ENGINE = settings.TTS_ENGINE = "sarvam"
    settings.SARVAM_API_KEY = "env-sarvam-key-0000000000009999"
    settings.TINYASR_DIR = str(tmp_path)
    cache.clear()


def client(staff):
    name = "boss" if staff else "asha"
    get_user_model().objects.create_user(username=name, password="pw-123456-xyz", is_staff=staff)
    c = APIClient()
    assert c.login(username=name, password="pw-123456-xyz")
    return c


@pytest.fixture
def installed(monkeypatch):
    monkeypatch.setattr(tinyasr, "missing", lambda: [])
    monkeypatch.setattr(tinyasr, "ready", lambda: True)
    monkeypatch.setattr(tinyasr.TinyASRClient, "speech_to_text", lambda self, wav, language, among: ("வணக்கம்", language or "ta-IN"))


def test_only_admins_may_see_or_change_it(db):
    c = client(False)
    assert c.get(URL).status_code == 403
    assert c.put(URL, {"engine": "tinyasr"}, format="json").status_code == 403
    assert not EngineChoice.objects.exists()


def test_starts_on_sarvam_and_refuses_an_engine_that_is_not_installed(db):
    c = client(True)
    assert c.get(URL).json() == {"engine": "sarvam", "calls": "sarvam", "options": [{"name": "sarvam", "ready": True}, {"name": "tinyasr", "ready": False}]}
    resp = c.put(URL, {"engine": "tinyasr"}, format="json")
    assert resp.status_code == 400 and "fetch_tinyasr" in resp.json()["detail"]
    assert c.put(URL, {"engine": "whisper"}, format="json").status_code == 400
    assert Engines().names["stt"] == "sarvam"


def test_switching_there_and_back_is_logged(db, installed):
    c = client(True)
    assert c.put(URL, {"engine": "tinyasr"}, format="json").json()["engine"] == "tinyasr"
    assert Engines().names == {"translate": "sarvam", "stt": "tinyasr", "tts": "sarvam"}
    assert engine_for("call_stt") == "sarvam"  # calls have their own choice
    assert c.put(URL, {"engine": "sarvam"}, format="json").json()["engine"] == "sarvam"
    assert [a.detail for a in SecretAuditLog.objects.order_by("id")] == ["tinyasr", "sarvam"]


def test_tinyasr_speech_is_free_and_never_reaches_sarvam(db, installed, settings, monkeypatch):
    settings.SARVAM_API_KEY = ""
    settings.DAILY_LIMITS = {**settings.DAILY_LIMITS, "stt_seconds": 0}
    EngineChoice.objects.create(kind="stt", engine="tinyasr")
    data = {"file": wav(1.0), "source_language": "ta", "target_language": "ta", "transcribe_only": "true"}
    from django.core.files.uploadedfile import SimpleUploadedFile

    data["file"] = SimpleUploadedFile("a.wav", data["file"], content_type="audio/wav")
    resp = client(False).post("/api/quick/speech/", data, format="multipart")
    assert resp.status_code == 200, resp.content
    assert resp.json()["original"] == "வணக்கம்"
    assert QuickUsage.objects.get().stt_seconds == 0


def post_speech(c, **fields):
    from django.core.files.uploadedfile import SimpleUploadedFile

    data = {"file": SimpleUploadedFile("a.wav", wav(1.0), content_type="audio/wav"), "transcribe_only": "true", "target_language": "en", **fields}
    return c.post("/api/quick/speech/", data, format="multipart")


def test_sarvam_steps_in_for_a_language_tinyasr_does_not_know_and_is_counted(db, sarvam, monkeypatch):
    monkeypatch.setattr(tinyasr, "missing", lambda: [])
    monkeypatch.setattr(tinyasr, "ready", lambda: True)
    EngineChoice.objects.create(kind="stt", engine="tinyasr")
    sarvam.state.update(transcript="नमस्कार", language="kok-IN")
    resp = post_speech(client(False), source_language="kok")
    assert resp.status_code == 200, resp.content
    assert (resp.json()["original"], resp.json()["source_language"]) == ("नमस्कार", "kok")
    assert QuickUsage.objects.get().stt_seconds == pytest.approx(1.0, abs=0.05)


def test_sarvam_does_not_step_in_over_the_daily_limit(db, sarvam, settings):
    settings.DAILY_LIMITS = {**settings.DAILY_LIMITS, "stt_seconds": 0}
    EngineChoice.objects.create(kind="stt", engine="tinyasr")  # not installed here
    assert post_speech(client(False), source_language="ta").status_code == 429
    assert sarvam == []


@pytest.mark.parametrize("error", [tinyasr.wasm.TinyASRBusy("busy"), tinyasr.wasm.TinyASRError("stopped")])
def test_sarvam_steps_in_when_tinyasr_is_busy_or_crashes(db, sarvam, monkeypatch, error):
    monkeypatch.setattr(tinyasr, "missing", lambda: [])
    monkeypatch.setattr(tinyasr, "ready", lambda: True)
    monkeypatch.setattr(tinyasr.wasm, "get", lambda folder, name: None)

    def run(instance, work, wait):
        raise error

    monkeypatch.setattr(tinyasr.wasm, "run", run)
    engines = Engines()
    engines.names["stt"] = "tinyasr"
    assert engines.speech_to_text(wav(0.5), "ta-IN") == ("வணக்கம்", "ta-IN")
    assert engines.heard_by == "sarvam"


class FakeModel:
    def __init__(self, found):
        self.found, self.asked = found, None

    def detect(self, pcm, among):
        self.asked = tuple(among)
        return self.found

    def transcribe(self, pcm, language):
        return f"heard {language}"


@pytest.mark.parametrize(
    "found,among,result",
    [
        (("te", 0.9), None, ("heard te", "te-IN")),
        (("te", 0.2), None, None),  # not sure
        (("te", 0.2), ["te-IN", "en-IN"], ("heard te", "te-IN")),  # one of the two people speaking
        (None, None, ("", None)),
        (("ta", 0.9), ["ta-IN", "ks-IN"], None),  # cannot tell them apart without knowing both
    ],
)
def test_finding_the_language(monkeypatch, found, among, result):
    model = FakeModel(found)
    monkeypatch.setattr(tinyasr, "missing", lambda: [])
    monkeypatch.setattr(tinyasr, "ready", lambda: True)
    monkeypatch.setattr(tinyasr.wasm, "get", lambda folder, name: model)
    monkeypatch.setattr(tinyasr.wasm, "run", lambda instance, work, wait: work(instance))
    c = tinyasr.TinyASRClient()
    if result is None:
        with pytest.raises(ProviderUnavailable):
            c.speech_to_text(wav(0.5), None, among)
    else:
        assert c.speech_to_text(wav(0.5), None, among) == result
    if among is None:
        assert "ur" not in model.asked  # Hindi must not be written in Urdu letters


def test_only_the_last_used_models_stay_loaded(monkeypatch):
    wasm = tinyasr.wasm
    monkeypatch.setattr(wasm, "_loaded", type(wasm._loaded)())
    monkeypatch.setattr(wasm, "MAX_MODELS", 2)
    made = []

    class Model:
        broken = False

        def __init__(self, folder, name="detect"):
            made.append(name)

    monkeypatch.setattr(wasm, "Recognizer", Model)
    monkeypatch.setattr(wasm, "Detector", Model)
    wasm.get(None, "detect")
    ta = wasm.get(None, "ta")
    assert wasm.get(None, "ml") is ta  # one file hears both
    wasm.get(None, "hi")
    wasm.get(None, "ta")
    wasm.get(None, "en")
    assert list(wasm._loaded) == ["detect", "ta-te-kn-ml.tzf.gz", "en-ru-uk.tzf.gz"]
    assert made == ["detect", "ta-te-kn-ml.tzf.gz", "hi-mr-ur.tzf.gz", "en-ru-uk.tzf.gz"]


def test_a_missing_engine_is_an_error_without_a_sarvam_key(db, settings):
    settings.SARVAM_API_KEY = ""
    EngineChoice.objects.create(kind="stt", engine="tinyasr")
    with pytest.raises(ProviderNotConfigured, match="fetch_tinyasr"):
        Engines().speech_to_text(wav(0.5), "ta-IN")


def test_fetch_keeps_only_files_with_the_right_checksum(monkeypatch, tmp_path):
    import httpx

    good = b"model"
    monkeypatch.setattr(tinyasr, "FILES", {"a.gz": ("models/a.gz", hashlib.sha256(good).hexdigest())})
    body = {"now": b"tampered"}
    monkeypatch.setattr(httpx, "get", lambda url, **kw: httpx.Response(200, content=body["now"], request=httpx.Request("GET", url)))
    with pytest.raises(ValueError, match="not the expected file"):
        list(tinyasr.fetch())
    assert not list(tmp_path.iterdir())
    body["now"] = good
    assert list(tinyasr.fetch()) == ["a.gz"]
    assert list(tinyasr.fetch()) == []


def test_calls_have_their_own_choice_and_the_worker_is_told(db, installed, settings):
    settings.WORKER_SHARED_SECRET = "worker-secret"
    c = client(True)
    data = c.put(URL, {"engine": "tinyasr", "calls": True}, format="json").json()
    assert (data["engine"], data["calls"]) == ("sarvam", "tinyasr")
    assert SecretAuditLog.objects.get().name == "calls_speech_to_text"
    told = APIClient().get("/api/internal/provider-keys/", HTTP_X_WORKER_SECRET="worker-secret").json()
    assert told["stt_engine"] == "tinyasr"


@pytest.mark.parametrize("image", ["backend", "worker"])
def test_docker_images_use_the_same_files(image):
    docker = (Path(__file__).resolve().parents[3] / "deploy" / f"{image}.Dockerfile").read_text(encoding="utf-8")
    found = re.findall(r"sha256:(\w+) https://raw\.githubusercontent\.com/dkaraush/tinyasr/(\w+)/(\S+) /app/tools/tinyasr/(\S+)", docker)
    assert {name: (path, digest) for digest, _, path, name in found} == tinyasr.FILES
    assert {commit for _, commit, _, _ in found} == {tinyasr.COMMIT}
    assert f"build-tinyasr.sh {tinyasr.COMMIT} /out" in docker
