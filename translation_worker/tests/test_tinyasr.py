"""TinyASR for calls, with stand-in models: a "voice" is any sample that is not zero."""

import asyncio
import dataclasses

import httpx
import numpy as np
import pytest

from translation_worker.config import load_config, with_backend_keys
from translation_worker.providers import create_provider
from translation_worker.providers import tinyasr as mod
from translation_worker.providers.base import ProviderConfigError, ProviderRequestError, ProviderUnavailableError
from translation_worker.providers.sarvam import SarvamProvider

VOICE, QUIET = b"\x10\x10", b"\0\0"


def audio(sample: bytes, seconds: float) -> bytes:
    return sample * int(16000 * seconds)


class FakeDetector:
    language = "hi"

    def has_speech(self, pcm):
        return np.count_nonzero(np.frombuffer(pcm, "<f4")) >= 4000

    def detect(self, pcm, among):
        assert "ur" not in among and "as" not in among  # no voice for these in calls
        return (self.language, 0.9) if self.language else None


class FakeRecognizer:
    def __init__(self, name):
        self.name, self.jobs, self.cancelled, self.sentence = name, {}, [], ""

    def start(self, language):
        self.language = language
        self.jobs[len(self.jobs) + 1] = b""
        return len(self.jobs)

    def push(self, job, pcm):
        self.jobs[job] += pcm
        text, self.sentence = self.sentence, ""
        return text

    def voiced(self, job):
        return np.count_nonzero(np.frombuffer(self.jobs[job], "<f4")) / 16000

    def finish(self, job):
        return f"{self.language} {self.voiced(job):.1f}"

    def transcribe(self, pcm, language):
        job = self.start(language)
        self.push(job, pcm)
        return self.finish(job)

    def cancel(self, job):
        self.cancelled.append(job)


@pytest.fixture
def models(monkeypatch):
    made = {}

    def get(folder, name):
        return made.setdefault(name, FakeDetector() if name == "detect" else FakeRecognizer(name))

    monkeypatch.setattr(mod.wasm, "get", get)
    monkeypatch.setattr(mod.wasm, "run", lambda instance, work: work(instance))
    monkeypatch.setattr(mod.wasm, "ready", lambda folder: True)
    monkeypatch.setattr(mod, "MIC_STOPPED_S", 0.1)
    return made


def config(**kw):
    base = load_config()
    return dataclasses.replace(base, provider="sarvam", sarvam=dataclasses.replace(base.sarvam, api_key="k"), **kw)


async def hear(stream, pcm):
    for i in range(0, len(pcm), 640):
        await stream.push_audio(pcm[i : i + 640])


async def until_final(stream, count=1):
    seen = []
    async for event in stream.events():
        seen.append(event)
        if sum(e.type == "final" for e in seen) == count:
            return seen


async def finals(stream, count):
    return await asyncio.wait_for(until_final(stream, count), 10)


@pytest.mark.asyncio
async def test_each_pause_ends_a_sentence_and_no_audio_is_used_twice(models):
    provider = create_provider(config(stt_engine="tinyasr"))
    assert provider.name == "tinyasr" and not provider.capabilities.partial_transcripts
    stream = await provider.open_stt_stream("ta-IN")
    await hear(stream, audio(QUIET, 1) + audio(VOICE, 2) + audio(QUIET, 1) + audio(VOICE, 1) + audio(QUIET, 1.2))
    events = await finals(stream, 2)
    assert [(e.type, e.text) for e in events] == [
        ("speech_start", ""), ("speech_end", ""), ("final", "ta 2.0"), ("speech_start", ""), ("speech_end", ""), ("final", "ta 1.0"),
    ]
    assert [e.language for e in events if e.type == "final"] == ["ta-IN", "ta-IN"]
    assert provider.usage.stt_seconds == 0  # nothing to pay
    await stream.aclose()
    assert stream.closed


@pytest.mark.asyncio
async def test_start_of_the_next_word_goes_to_the_next_sentence(models):
    stream = mod.TinyASRStream(None, "ta-IN", 500)
    # The second voice starts just before the pause is long enough to be noticed.
    await hear(stream, audio(VOICE, 2) + audio(QUIET, 0.6) + audio(VOICE, 1) + audio(QUIET, 1))
    assert [e.text for e in await finals(stream, 2) if e.type == "final"] == ["ta 2.0", "ta 1.0"]
    await stream.aclose()


@pytest.mark.asyncio
async def test_silence_and_clicks_are_ignored(models):
    stream = mod.TinyASRStream(None, "ta-IN", 500)
    await hear(stream, audio(QUIET, 1) + audio(VOICE, 0.1) + audio(QUIET, 1))
    await asyncio.sleep(0.2)
    assert stream._queue.empty()
    await stream.aclose()


@pytest.mark.asyncio
async def test_muting_in_the_middle_finishes_the_sentence(models):
    stream = mod.TinyASRStream(None, "en-IN", 500)
    await hear(stream, audio(VOICE, 1))
    assert (await finals(stream, 1))[-1].type == "final"
    await stream.aclose()


@pytest.mark.asyncio
async def test_phone_caller_language_is_found_for_every_sentence(models):
    stream = mod.TinyASRStream(None, "auto", 500)
    await hear(stream, audio(VOICE, 1) + audio(QUIET, 1))
    first = (await finals(stream, 1))[-1]
    models["detect"].language = "en"
    await hear(stream, audio(VOICE, 1) + audio(QUIET, 1))
    second = (await finals(stream, 1))[-1]
    models["detect"].language = None
    await hear(stream, audio(VOICE, 1) + audio(QUIET, 1))
    assert [(first.language, first.text[:2]), (second.language, second.text[:2])] == [("hi-IN", "hi"), ("en-IN", "en")]
    unknown = (await finals(stream, 1))[-1]
    assert (unknown.text, unknown.language) == ("", None)
    await stream.aclose()


@pytest.mark.asyncio
async def test_finished_sentences_come_out_while_the_speaker_goes_on(models):
    stream = mod.TinyASRStream(None, "ta-IN", 500)
    mod.wasm.get(None, "ta").sentence = "முதல் வாக்கியம்."
    await hear(stream, audio(VOICE, 2) + audio(QUIET, 1))
    events = [e for e in await finals(stream, 2) if e.type == "final"]
    assert events[0].text == "முதல் வாக்கியம்." and events[0].utterance_id != events[1].utterance_id
    await stream.aclose()


@pytest.mark.asyncio
async def test_closing_in_the_middle_frees_the_job(models):
    stream = mod.TinyASRStream(None, "ta-IN", 500)
    await hear(stream, audio(VOICE, 1))
    while not stream._job:
        await asyncio.sleep(0.01)
    await stream.aclose()
    assert models["ta"].cancelled == [1]


@pytest.mark.asyncio
async def test_a_crash_or_a_busy_server_is_an_error_that_can_be_retried(models, monkeypatch):
    def crash(instance, work):
        raise mod.wasm.TinyASRError("stopped")

    with monkeypatch.context() as m:
        m.setattr(mod.wasm, "run", crash)
        stream = mod.TinyASRStream(None, "ta-IN", 500)
        with pytest.raises(ProviderUnavailableError, match="stopped"):
            await finals(stream, 1)
        with pytest.raises(ProviderUnavailableError):
            await stream.push_audio(QUIET)
    busy = mod.TinyASRStream(None, "ta-IN", 500)
    busy._inbox.extend(audio(QUIET, 21))
    with pytest.raises(ProviderUnavailableError, match="too busy"):
        await busy.push_audio(QUIET)
    await busy.aclose()


@pytest.mark.asyncio
async def test_only_the_chosen_engine_is_made(models, monkeypatch):
    assert load_config().tinyasr_silence_ms == 700
    assert type(create_provider(config(stt_engine="sarvam"))) is SarvamProvider
    with pytest.raises(ProviderConfigError, match="Unknown speech engine"):
        create_provider(config(stt_engine="whisper"))
    with pytest.raises(ProviderRequestError):
        await create_provider(config(stt_engine="tinyasr")).open_stt_stream("ks-IN")
    monkeypatch.setattr(mod.wasm, "ready", lambda folder: False)
    assert type(create_provider(config(stt_engine="tinyasr"))) is SarvamProvider  # not installed


@pytest.mark.asyncio
async def test_sarvam_hears_the_rest_of_the_call_after_a_failure_or_when_too_slow(models, monkeypatch):
    opened = []

    async def sarvam(self, language):
        opened.append(language)

    monkeypatch.setattr(SarvamProvider, "open_stt_stream", sarvam)
    failed = create_provider(config(stt_engine="tinyasr"))
    stream = await failed.open_stt_stream("te-IN")
    stream._fail(ProviderUnavailableError("stopped"))
    await stream.aclose()
    await failed.open_stt_stream("te-IN")
    assert opened == ["te-IN"]

    slow = create_provider(config(stt_engine="tinyasr"))
    monkeypatch.setattr(mod, "SLOW_S", -1)
    stream = await slow.open_stt_stream("od-IN")
    await hear(stream, audio(VOICE, 1) + audio(QUIET, 1) + audio(VOICE, 1) + audio(QUIET, 1))
    with pytest.raises(ProviderUnavailableError, match="too slow"):
        await finals(stream, 3)
    await slow.open_stt_stream("od-IN")
    assert opened == ["te-IN", "od-IN"]


@pytest.mark.asyncio
@pytest.mark.parametrize(("answer", "engine"), [({"sarvam_api_key": "", "stt_engine": "tinyasr"}, "tinyasr"), ({"sarvam_api_key": "x"}, "sarvam")])
async def test_engine_choice_comes_from_the_backend(answer, engine):
    http = httpx.AsyncClient(base_url="http://backend", transport=httpx.MockTransport(lambda r: httpx.Response(200, json=answer)))
    cfg = await with_backend_keys(config(worker_secret="s", stt_engine="sarvam"), http=http)
    assert cfg.stt_engine == engine
    assert cfg.sarvam.api_key == (answer["sarvam_api_key"] or "k")


def test_odia_has_its_own_code_in_sarvams_realtime_speech():
    from translation_worker.providers.sarvam import _from_realtime

    assert (_from_realtime("or-IN"), _from_realtime("ta-IN"), _from_realtime(None)) == ("od-IN", "ta-IN", None)
