from pathlib import Path

from ..config import WorkerConfig
from .base import ProviderConfigError, SpeechProvider


def create_provider(cfg: WorkerConfig) -> SpeechProvider:
    """Factory: add new providers here. Test doubles are NOT registered — production never falls back to fakes."""
    if cfg.stt_engine not in ("sarvam", "tinyasr"):
        raise ProviderConfigError(f"Unknown speech engine {cfg.stt_engine!r}")
    if cfg.provider == "sarvam" and cfg.stt_engine == "tinyasr":
        try:
            from .tinyasr import TinyASRProvider
        except ImportError as exc:
            raise ProviderConfigError(f"TinyASR is not installed for the call worker: {exc}") from exc
        return TinyASRProvider(cfg.sarvam, Path(cfg.tinyasr_dir), cfg.tinyasr_silence_ms)
    if cfg.provider == "sarvam":
        from .sarvam import SarvamProvider

        return SarvamProvider(cfg.sarvam)
    raise ProviderConfigError(f"Unknown SPEECH_PROVIDER {cfg.provider!r}")
