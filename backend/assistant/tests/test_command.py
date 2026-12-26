"""The robot: Claude's structured answer -> the action the app performs. The rules on placing calls matter most."""

import json

import pytest
from django.contrib.auth import get_user_model

from accounts.models import get_preference
from assistant import agent
from assistant.models import AssistantUsage
from calls.models import Contact

from .test_assistant import FakeMessages, _settings, api, fake  # noqa: F401  (fixtures)

User = get_user_model()
URL = "/api/assistant/command/"


def answer(**fields):
    blank = {k: False if v["type"] == "boolean" else "" for k, v in agent.SCHEMA["properties"].items()}
    return FakeMessages(json.dumps({**blank, "say": "ok", **fields}))


@pytest.fixture
def me(api):  # noqa: F811
    return User.objects.get(username="asha")


def add(me, name, username, **extra):
    return Contact.objects.create(owner=me, user=User.objects.create_user(username=username, password="x"), name=name, target=username, **extra)


def ask(api, text="x", language="en"):  # noqa: F811
    res = api.post(URL, {"messages": [{"role": "user", "content": text}], "language": language}, format="json")
    assert res.status_code == 200, res.content
    return res.json()


def auto(me, on=True):
    pref = get_preference(me)
    pref.assistant_auto_call = on
    pref.save()


def test_call_is_filled_in_but_not_placed_by_default(api, fake, me):  # noqa: F811
    add(me, "Anandhi", "anandhi1", spoken_language="ta-IN", listen_language="en-IN")
    fake["messages"] = answer(action="call", name_latin="Anandhi", name_native="ஆனந்தி")
    out = ask(api)
    assert out["action"] == "call" and out["auto_call"] is False
    assert out["call"]["to"] == "anandhi1" and out["call"]["contact"]["name"] == "Anandhi"
    assert (out["call"]["spoken_language"], out["call"]["listen_language"]) == ("ta-IN", "en-IN")  # the contact's saved pair
    assert "press Call" in out["say"]


def test_auto_call_when_switched_on(api, fake, me):  # noqa: F811
    auto(me)
    add(me, "ஆனந்தி", "someone")
    fake["messages"] = answer(action="call", name_latin="Anandhi", name_native="ஆனந்தி", video=True)
    out = ask(api, language="ta")
    assert out["auto_call"] is True and out["call"]["video"] is True and "கால்" in out["say"]


def test_auto_call_never_guesses_between_people(api, fake, me):  # noqa: F811
    auto(me)
    add(me, "Ravi", "ravi1")
    add(me, "Ravi Kumar", "ravi2")
    fake["messages"] = answer(action="call", name_latin="Ravi")
    out = ask(api)
    assert out["action"] == "choose" and {c["to"] for c in out["choices"]} == {"ravi1", "ravi2"}
    assert "call" not in out


def test_auto_call_never_uses_a_merely_similar_name(api, fake, me):  # noqa: F811
    auto(me)
    add(me, "Kavitha", "kavi")
    fake["messages"] = answer(action="call", name_latin="Savitha")
    assert ask(api)["action"] in ("choose", "open")


def test_unclear_language_stops_auto_call(api, fake, me):  # noqa: F811
    auto(me)
    add(me, "Ravi", "ravi1")
    fake["messages"] = answer(action="call", name_latin="Ravi", language_unclear=True)
    out = ask(api)
    assert out["auto_call"] is False and "Who speaks" in out["say"]


def test_clear_languages_override_the_saved_ones(api, fake, me):  # noqa: F811
    add(me, "Ravi", "ravi1", spoken_language="ta-IN", listen_language="ta-IN")
    fake["messages"] = answer(action="call", name_latin="Ravi", my_spoken_language="hi-IN")
    call = ask(api)["call"]
    assert (call["spoken_language"], call["listen_language"]) == ("hi-IN", "ta-IN")


def test_unknown_person_and_other_peoples_contacts(api, fake, me):  # noqa: F811
    auto(me)
    other = User.objects.create_user(username="other", password="x")
    add(other, "Meena", "meena")
    fake["messages"] = answer(action="call", name_latin="Meena")
    out = ask(api)
    assert out["action"] == "open" and out["screen"] == "contacts" and "Meena" in out["say"]


def test_contacts_are_not_sent_to_the_ai(api, fake, me):  # noqa: F811
    add(me, "Secretname", "hidden1")
    fake["messages"] = answer(action="answer")
    ask(api)
    assert "Secretname" not in str(fake["messages"].calls) and "hidden1" not in str(fake["messages"].calls)


def test_numbers(api, fake, me):  # noqa: F811
    auto(me)
    fake["messages"] = answer(action="call", number="98765 43210")
    out = ask(api)
    assert out["call"]["to"] == "+919876543210" and out["auto_call"] is True
    fake["messages"] = answer(action="call", number="123")
    assert ask(api)["action"] == "answer"


def test_translate_open_and_usage(api, fake, me):  # noqa: F811
    fake["messages"] = answer(action="translate", text="எங்கே இருக்கீங்க", target_language="hi")
    out = ask(api)
    assert (out["action"], out["source_language"], out["target_language"]) == ("translate", "ta", "hi")
    fake["messages"] = answer(action="open", screen="photo")
    assert ask(api)["screen"] == "photo"
    assert set(AssistantUsage.objects.values_list("kind", flat=True)) == {"command"}


@pytest.mark.parametrize("bad", [FakeMessages("not json"), FakeMessages('{"action": "call"}'), FakeMessages("{}", stop_reason="schema_enforcement_failed")])
def test_bad_ai_output_does_nothing(api, fake, me, bad):  # noqa: F811
    fake["messages"] = bad
    assert api.post(URL, {"messages": [{"role": "user", "content": "x"}]}, format="json").status_code == 502


@pytest.mark.parametrize("a,b", [("Aanandhi", "Ananthi"), ("Lakshmi", "Laxmi"), ("Karthik", "Kartik"), ("Tamizh", "Tamil")])
def test_spelling_variants_are_the_same_name(a, b):
    assert agent._fold(a) == agent._fold(b)


def test_settings_are_saved(api, me):  # noqa: F811
    res = api.put("/api/preferences/", {"assistant_auto_call": True, "assistant_robot": False}, format="json").json()
    assert res["assistant_auto_call"] is True and res["assistant_robot"] is False


@pytest.mark.django_db
@pytest.mark.parametrize("saved, said", [("ரவி", "ரவிக்கு"), ("குமார்", "குமாருக்கு"), ("அம்மா", "அம்மாவுக்கு"), ("ஆனந்தி", "ஆனந்தியை"), ("ரவி", "ரவி")])
def test_tamil_contact_is_found_when_the_ai_keeps_the_case_ending(django_user_model, saved, said):
    """Groq answers "ரவிக்கு" for the name; the phonebook has "ரவி"."""
    from assistant import agent
    from calls.models import Contact

    me = django_user_model.objects.create_user("tamil_me", password="x-pass-123")
    other = django_user_model.objects.create_user("zz9", password="x-pass-123")
    Contact.objects.create(owner=me, user=other, name=saved, target="zz9", spoken_language="ta-IN", listen_language="ta-IN")
    found = agent.find_contacts(me, "", said)
    assert found and found[0][0] >= agent.STRONG
    assert agent.find_contacts(me, "", "சுந்தரிக்கு") == []
