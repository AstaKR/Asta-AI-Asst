"""The same assistant on Groq (open models behind an OpenAI-style REST API), used when there is no Anthropic key.

Prompts, schemas and answer checks are inherited from AssistantClient; only the request itself differs.
"""

from __future__ import annotations

import time
from types import SimpleNamespace

import httpx
from django.conf import settings

from integrations import secrets
from meetings.errors import (
    ProviderAuthError,
    ProviderError,
    ProviderNotConfigured,
    ProviderRateLimited,
    ProviderRequestError,
    ProviderUnavailable,
)

from .claude import AssistantClient, Usage

API_BASE = "https://api.groq.com/openai/v1"
MODEL_PREFIX = "groq:"  # on AssistantUsage.model, so the admin page prices these tokens at Groq's rates
_STOP = {"stop": "end_turn", "length": "max_tokens"}


def _content(content):
    """Anthropic-style message content -> OpenAI-style (only text and base64 images are used here)."""
    if isinstance(content, str):
        return content
    parts = []
    for block in content:
        if block["type"] == "image":
            src = block["source"]
            parts.append({"type": "image_url", "image_url": {"url": f"data:{src['media_type']};base64,{src['data']}"}})
        else:
            parts.append({"type": "text", "text": block["text"]})
    return parts


class GroqAssistantClient(AssistantClient):
    def __init__(self, http: httpx.Client | None = None):
        self.key = secrets.get("groq_api_key")
        if not self.key:
            raise ProviderNotConfigured("The Groq API key is not set (admin page or GROQ_API_KEY).")
        self.http = http or httpx.Client(timeout=60.0)

    def _create(self, *, system: str, messages: list, max_tokens: int, output_format: dict | None = None):
        has_image = any(not isinstance(m["content"], str) for m in messages)
        model = settings.GROQ_VISION_MODEL if has_image else settings.GROQ_MODEL
        body: dict = {
            "model": model,
            "messages": [{"role": "system", "content": system}, *({"role": m["role"], "content": _content(m["content"])} for m in messages)],
            "max_completion_tokens": max_tokens,
            "reasoning_effort": "low",
            "include_reasoning": False,
        }
        if output_format:
            body["response_format"] = {"type": "json_schema", "json_schema": {"name": "answer", "strict": True, "schema": output_format["schema"]}}
        payload = self._post(body)
        try:
            choice = payload["choices"][0]
            text = (choice["message"].get("content") or "").strip()
            stop = _STOP.get(choice.get("finish_reason"), "other")
        except (KeyError, IndexError, TypeError, AttributeError) as exc:
            raise ProviderRequestError("Groq answered in an unexpected format.") from exc
        used = payload.get("usage") or {}
        usage = Usage(MODEL_PREFIX + model, int(used.get("prompt_tokens") or 0), int(used.get("completion_tokens") or 0))
        return SimpleNamespace(stop_reason=stop), text, usage

    def _post(self, body: dict) -> dict:
        error: ProviderError | None = None
        for attempt in range(2):
            if attempt:
                time.sleep(1)
            try:
                resp = self.http.post(f"{API_BASE}/chat/completions", headers={"Authorization": f"Bearer {self.key}"}, json=body)
            except httpx.TimeoutException:
                raise ProviderUnavailable("Groq timed out.") from None  # someone is waiting: do not double the wait
            except httpx.HTTPError as exc:
                error = ProviderUnavailable(f"Could not reach Groq ({exc.__class__.__name__}).")
                continue
            if resp.status_code < 400:
                try:
                    return resp.json()
                except ValueError as exc:
                    raise ProviderRequestError("Groq answered in an unexpected format.") from exc
            if resp.status_code in (401, 403):
                raise ProviderAuthError("The Groq API key was rejected.")
            if resp.status_code == 429:
                raise ProviderRateLimited("Groq rate limit reached; try again shortly.")
            if resp.status_code < 500:
                raise ProviderRequestError(f"Groq rejected the request ({resp.status_code}): {resp.text[:200]}")
            error = ProviderUnavailable(f"Groq error ({resp.status_code}).")
        raise error  # type: ignore[misc]
