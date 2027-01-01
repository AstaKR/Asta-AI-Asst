import logging
from pathlib import Path

from ..config import WorkerConfig
from .base import ProviderConfigError, SpeechProvider

log = logging.getLogger("translation_worker")


def create_provider(cfg: WorkerConfig) -> SpeechProvider:
    """Factory: add new providers here. Test doubles are NOT registered — production never falls back to fakes."""
    if cfg.stt_engine not in ("sarvam", "tinyasr"):
        raise ProviderConfigError(f"Unknown speech engine {cfg.stt_engine!r}")
    if cfg.provider == "sarvam" and cfg.stt_engine == "tinyasr":
        from .tinyasr import TinyASRProvider, wasm

        if wasm.ready(Path(cfg.tinyasr_dir)):
            return TinyASRProvider(cfg.sarvam, Path(cfg.tinyasr_dir), cfg.tinyasr_silence_ms)
        log.warning("TinyASR is not installed for the call worker (manage.py fetch_tinyasr); using Sarvam")
    if cfg.provider == "sarvam":
        from .sarvam import SarvamProvider

        return SarvamProvider(cfg.sarvam)
    raise ProviderConfigError(f"Unknown SPEECH_PROVIDER {cfg.provider!r}")
