"""Optional noise removal on each caller's microphone, before the audio reaches speech recognition.

NOISE_FILTER=off      (default) nothing changes.
NOISE_FILTER=livekit  LiveKit's voice-isolation filter (needs the livekit-plugins-noise-cancellation package and a
                      LiveKit Cloud project that includes it). If it is missing or cannot start, the call carries on
                      without a filter instead of failing.
"""

from __future__ import annotations

import logging

log = logging.getLogger("translation_worker.noise")


def build_noise_filter(name: str):
    """Returns a NEW frame processor for one audio stream, or None for "no filter". Never raises."""
    name = (name or "").strip().lower()
    if name in ("", "off"):
        return None
    if name != "livekit":
        log.warning("unknown NOISE_FILTER %r: continuing without a noise filter", name)
        return None
    try:
        from livekit.plugins import noise_cancellation

        return noise_cancellation.BVC()
    except Exception as exc:  # missing package, unsupported plan, native library problem
        log.warning("noise filter unavailable (%s): continuing without it", exc.__class__.__name__)
        return None
