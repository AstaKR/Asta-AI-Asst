import sys
import types

import pytest

from translation_worker.config import load_config
from translation_worker.noise import build_noise_filter


def _install(monkeypatch, plugin):
    parent = types.ModuleType("livekit.plugins")
    parent.noise_cancellation = plugin
    monkeypatch.setitem(sys.modules, "livekit.plugins", parent)
    monkeypatch.setitem(sys.modules, "livekit.plugins.noise_cancellation", plugin)


def test_off_and_blank_mean_no_filter():
    assert build_noise_filter("off") is None
    assert build_noise_filter("") is None
    assert build_noise_filter("  OFF ") is None


def test_unknown_name_means_no_filter_not_a_crash():
    assert build_noise_filter("rnnoise-9000") is None


def test_livekit_filter_missing_package_falls_back_to_none(monkeypatch):
    monkeypatch.setitem(sys.modules, "livekit.plugins.noise_cancellation", None)  # import raises ImportError
    assert build_noise_filter("livekit") is None


def test_livekit_filter_builds_a_fresh_processor_each_time(monkeypatch):
    plugin = types.ModuleType("livekit.plugins.noise_cancellation")
    plugin.BVC = lambda: object()
    _install(monkeypatch, plugin)
    first, second = build_noise_filter("livekit"), build_noise_filter("livekit")
    assert first is not None and second is not None
    assert first is not second  # one processor per audio stream


def test_livekit_filter_construction_error_falls_back_to_none(monkeypatch):
    plugin = types.ModuleType("livekit.plugins.noise_cancellation")

    def broken():
        raise RuntimeError("not available on this plan")

    plugin.BVC = broken
    _install(monkeypatch, plugin)
    assert build_noise_filter("livekit") is None


def test_config_default_is_off_and_env_overrides(monkeypatch):
    monkeypatch.delenv("NOISE_FILTER", raising=False)
    assert load_config().noise_filter == "off"
    monkeypatch.setenv("NOISE_FILTER", "livekit")
    assert load_config().noise_filter == "livekit"
