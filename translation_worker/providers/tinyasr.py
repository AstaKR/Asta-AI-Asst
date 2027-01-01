"""Calls with TinyASR (free, on this server) for speech to text. Translation and voice are still Sarvam's, and Sarvam
also hears the rest of a call in which TinyASR failed or was too slow.

TinyASR's own live mode keeps a processor core busy per speaker. Here each sentence is written once, when the speaker
pauses, which takes about a tenth of that; so there are no subtitles while someone is still speaking.
"""

from __future__ import annotations

import asyncio
import contextlib
import dataclasses
import logging
import time
from collections.abc import AsyncIterator, Callable
from pathlib import Path

import numpy as np

from backend.integrations import tinyasr_wasm as wasm

from ..config import SarvamConfig
from .base import ProviderConfigError, ProviderError, ProviderRequestError, ProviderUnavailableError, SpeechEvent, STTStream
from .sarvam import SARVAM_LANGUAGES, SarvamProvider

log = logging.getLogger("translation_worker.tinyasr")

GUESSABLE = tuple(code for code in wasm.GUESSABLE if f"{code}-IN" in SARVAM_LANGUAGES)  # those with a voice
SECOND = wasm.RATE * 2  # bytes of PCM16
STEP = SECOND // 10
# A voice shorter than 0.25 s is not counted as speech, so a window hears "nothing" a little before it is all silence.
EXTRA_WINDOW_MS = 200
PREROLL = SECOND * 8 // 10
# The newest audio is kept back: when a pause is noticed, it may already hold the start of the next word.
HELD = SECOND * 25 // 100 // 2 * 2
MAX_BACKLOG = SECOND * 20
MIC_STOPPED_S = 0.6
SLOW_S = 3.0  # waiting this long for a sentence, twice in a row, is too slow for a call


def _float(pcm: bytes) -> bytes:
    return (np.frombuffer(pcm, dtype="<i2").astype("<f4") / 32768.0).tobytes()


class TinyASRStream(STTStream):
    """One speaker. `language` is BCP-47, or "auto" to detect it for every sentence."""

    def __init__(self, folder: Path, language: str, silence_ms: int, on_failure: Callable[[], None] = lambda: None):
        self._folder = folder
        self._on_failure = on_failure
        self._slow = 0
        self._language = None if language == "auto" else language.split("-")[0]
        self._window = SECOND * (silence_ms + EXTRA_WINDOW_MS) // 1000 // 2 * 2
        self._inbox = bytearray()
        self._recent = b""
        self._arrived = asyncio.Event()
        self._queue: asyncio.Queue[SpeechEvent | ProviderError | None] = asyncio.Queue()
        self._closed = False
        self._error: ProviderError | None = None
        self._speaking = False
        self._spoken = b""  # auto only: this sentence, until its language is known
        self._job: tuple[wasm.Recognizer, int] | None = None
        self._utterance = 0
        self._part = 0
        self._length = 0
        self._detected = ""
        self._task = asyncio.create_task(self._loop())

    @property
    def closed(self) -> bool:
        return self._closed

    async def push_audio(self, pcm: bytes) -> None:
        if self._error is None and len(self._inbox) > MAX_BACKLOG:
            self._fail(ProviderUnavailableError("This server is too busy for TinyASR"))
        if self._error is not None:
            raise self._error
        if self._closed:
            raise ProviderUnavailableError("STT stream is closed")
        self._inbox.extend(pcm)
        self._arrived.set()

    async def events(self) -> AsyncIterator[SpeechEvent]:
        while (item := await self._queue.get()) is not None:
            if isinstance(item, ProviderError):
                raise item
            yield item

    async def aclose(self) -> None:
        self._closed = True
        self._task.cancel()
        with contextlib.suppress(BaseException):
            await self._task
        self._queue.put_nowait(None)

    # ---------- internals ----------

    def _fail(self, error: ProviderError) -> None:
        self._error, self._closed = error, True
        self._on_failure()
        self._queue.put_nowait(error)

    def _emit(self, kind: str, text: str = "", part: int = 0) -> None:
        name = f"{self._utterance}.{part}" if part else str(self._utterance)
        text = text.removesuffix("...")  # its mark for "not finished yet"
        code = self._language or self._detected
        language = f"{code}-IN" if kind == "final" and code else None
        self._queue.put_nowait(SpeechEvent(kind, text=text, utterance_id=name, language=language))

    async def _call(self, name, work):
        """Work on a model (a name, loaded when needed, or an instance) without blocking the call's audio."""

        def do():
            instance = wasm.get(self._folder, name) if isinstance(name, str) else name
            return wasm.run(instance, work)

        # A cancelled wait must not leave the thread's result (a job) unowned: let it finish first.
        running = asyncio.ensure_future(asyncio.to_thread(do))
        try:
            return await asyncio.shield(running)
        except asyncio.CancelledError:
            with contextlib.suppress(Exception):
                await running
            raise

    async def _loop(self) -> None:
        try:
            await self._call("detect", lambda d: None)  # load now, not at the first word
            if self._language:
                await self._call(self._language, lambda r: None)
            while not self._closed:
                self._arrived.clear()
                if len(self._inbox) < STEP:
                    try:
                        await asyncio.wait_for(self._arrived.wait(), MIC_STOPPED_S if self._speaking else None)
                    except TimeoutError:
                        await self._end()  # muted in the middle of a sentence
                    continue
                step = bytes(self._inbox[:STEP])
                del self._inbox[:STEP]
                await self._hear(step)
        except wasm.TinyASRError as exc:
            log.warning("TinyASR failed: %s", exc)
            self._fail(ProviderUnavailableError(str(exc)))
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # never let the reader die silently
            log.exception("TinyASR reader failed")
            self._fail(ProviderUnavailableError(f"TinyASR reader failed: {exc.__class__.__name__}"))
        finally:
            await self._drop_job()

    async def _hear(self, step: bytes) -> None:
        self._recent = (self._recent + step)[-max(self._window, PREROLL):]
        window = _float(self._recent[-self._window:])
        heard = await self._call("detect", lambda d: d.has_speech(window))
        if not self._speaking:
            if heard:
                self._speaking, self._part, self._spoken, self._detected = True, 0, b"", ""
                self._length = 0
                self._utterance += 1
                self._emit("speech_start")
                await self._write(self._recent[:-HELD])
            return
        await self._write(self._recent[-HELD - len(step) : -HELD])
        if not heard:
            await self._end()

    async def _write(self, pcm: bytes) -> None:
        self._length += len(pcm)
        if not self._language:
            self._spoken += pcm
            if len(self._spoken) < MAX_BACKLOG:
                return
            await self._end()  # somebody who never pauses
            return
        if self._job is None:
            recognizer = await self._call(self._language, lambda r: r)
            self._job = (recognizer, await self._call(recognizer, lambda r: r.start(self._language)))
        recognizer, job = self._job
        audio = _float(pcm)
        if text := await self._call(recognizer, lambda r: r.push(job, audio)):
            self._part += 1  # a finished sentence, while the speaker goes on
            self._emit("final", text, self._part)

    async def _end(self) -> None:
        self._speaking = False
        self._recent = self._recent[-HELD:]  # for the next sentence
        self._emit("speech_end")
        began = time.monotonic()
        if not self._language:
            audio, self._spoken = _float(self._spoken), b""
            found = await self._call("detect", lambda d: d.detect(audio, GUESSABLE))
            self._detected = found[0] if found else ""
            text = await self._call(self._detected, lambda r: r.transcribe(audio, self._detected)) if found else ""
        elif self._job:
            (recognizer, job), self._job = self._job, None
            text = await self._call(recognizer, lambda r: r.finish(job))
        else:
            text = ""
        took = time.monotonic() - began
        log.info("TinyASR needed %.1f s after a %.1f s sentence", took, self._length / SECOND)
        self._emit("final", text)
        self._slow = self._slow + 1 if took > SLOW_S else 0
        if self._slow == 2:
            self._fail(ProviderUnavailableError("TinyASR is too slow on this server"))

    async def _drop_job(self) -> None:
        if self._job:
            (recognizer, job), self._job = self._job, None
            with contextlib.suppress(Exception):
                await asyncio.to_thread(wasm.run, recognizer, lambda r: r.cancel(job))


class TinyASRProvider(SarvamProvider):
    name = "tinyasr"
    stt_sample_rate = wasm.RATE

    def __init__(self, cfg: SarvamConfig, folder: Path, silence_ms: int = 700, **kwargs):
        super().__init__(cfg, **kwargs)
        if not wasm.ready(folder):
            raise ProviderConfigError("TinyASR is chosen for calls but is not installed for the call worker (manage.py fetch_tinyasr).")
        self._folder, self._silence_ms = folder, silence_ms
        self.capabilities = dataclasses.replace(self.capabilities, partial_transcripts=False)
        self._gave_up = False

    async def open_stt_stream(self, language: str) -> STTStream:
        if language != "auto" and not self.supports_language(language):
            raise ProviderRequestError(f"Unsupported language {language}")
        if self._gave_up or (language != "auto" and language.split("-")[0] not in wasm.MODELS):
            return await super().open_stt_stream(language)
        return TinyASRStream(self._folder, language, self._silence_ms, self._give_up)

    def _give_up(self) -> None:
        if not self._gave_up:
            log.warning("TinyASR gave up; Sarvam hears the rest of this call")
        self._gave_up = True
