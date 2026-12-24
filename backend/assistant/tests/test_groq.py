"""The assistant on Groq: which provider is picked, what is sent, and how its answers and errors are handled."""

import json

import httpx
import pytest

from assistant import agent, claude
from assistant.groq import GroqAssistantClient
from assistant.models import AssistantUsage
from integrations import secrets

from .test_assistant import PNG, _settings, api, chat  # noqa: F401  (fixtures)

KEY = "gsk_test"


@pytest.fixture
def groq(monkeypatch, settings, _settings):  # noqa: F811
    """No Anthropic key, a Groq key, and a fake Groq server."""
    settings.ANTHROPIC_API_KEY, settings.GROQ_API_KEY = "", KEY
    secrets.clear_cache()
    state = {"text": "ok", "status": 200, "finish": "stop", "sent": []}

    def handle(request):
        state["sent"].append(request)
        if state["status"] != 200:
            return httpx.Response(state["status"], json={"error": {"message": "nope"}})
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": state["text"]}, "finish_reason": state["finish"]}], "usage": {"prompt_tokens": 50, "completion_tokens": 9}},
        )

    real = GroqAssistantClient.__init__
    monkeypatch.setattr(GroqAssistantClient, "__init__", lambda self: real(self, httpx.Client(transport=httpx.MockTransport(handle))))
    monkeypatch.setattr("assistant.groq.time.sleep", lambda s: None)
    return state


def body(state):
    return json.loads(state["sent"][-1].content)


@pytest.mark.parametrize(
    "preferred, anthropic, groq_key, expected",
    [("anthropic", "a", "g", "anthropic"), ("anthropic", "", "g", "groq"), ("groq", "a", "g", "groq"), ("groq", "a", "", "anthropic"), ("anthropic", "", "", ""), ("none", "a", "g", "")],
)
def test_provider_choice(db, settings, preferred, anthropic, groq_key, expected):
    settings.ASSISTANT_PROVIDER, settings.ANTHROPIC_API_KEY, settings.GROQ_API_KEY = preferred, anthropic, groq_key
    secrets.clear_cache()
    assert claude.assistant_provider() == expected


def test_command(api, groq):  # noqa: F811
    blank = {k: False if v["type"] == "boolean" else "" for k, v in agent.SCHEMA["properties"].items()}
    groq["text"] = json.dumps({**blank, "action": "open", "screen": "photo", "say": "ok"})
    res = api.post("/api/assistant/command/", {"messages": [{"role": "user", "content": "photo"}], "language": "ta"}, format="json")
    assert res.status_code == 200 and res.json()["screen"] == "photo"
    sent = body(groq)
    assert groq["sent"][0].headers["authorization"] == f"Bearer {KEY}"
    assert sent["model"] == "openai/gpt-oss-120b" and sent["messages"][0]["role"] == "system"
    schema = sent["response_format"]["json_schema"]
    assert schema["strict"] is True and schema["schema"] == agent.SCHEMA
    usage = AssistantUsage.objects.get()
    assert (usage.model, usage.input_tokens, usage.output_tokens) == ("groq:openai/gpt-oss-120b", 50, 9)


def test_chat_and_config(api, groq):  # noqa: F811
    groq["text"] = "வணக்கம்"
    assert chat(api).json()["reply"] == "வணக்கம்"
    assert "response_format" not in body(groq)
    assert api.get("/api/assistant/config/").json()["provider"] == "groq"


def test_photo_uses_the_vision_model(groq, db):
    groq["text"] = json.dumps({"detected_language": "Tamil", "summary": "A sign", "lines": []})
    result, _ = claude.get_assistant().read_image(PNG, "image/png", "en")
    assert result.summary == "A sign"
    sent = body(groq)
    assert sent["model"] == "qwen/qwen3.8-27b"
    assert sent["messages"][1]["content"][0]["image_url"]["url"].startswith("data:image/png;base64,")


@pytest.mark.parametrize("status, calls, words", [(401, 1, "key was rejected"), (429, 1, "rate limit"), (400, 1, "rejected the request"), (503, 2, "Groq error")])
def test_errors(api, groq, status, calls, words):  # noqa: F811
    groq["status"] = status
    res = chat(api)
    assert res.status_code == 502 and words in res.json()["detail"] and len(groq["sent"]) == calls
    assert KEY not in res.content.decode()


def test_cut_off_command_does_nothing(api, groq):  # noqa: F811
    groq["finish"], groq["text"] = "length", '{"action": "call"'
    res = api.post("/api/assistant/command/", {"messages": [{"role": "user", "content": "x"}]}, format="json")
    assert res.status_code == 502
