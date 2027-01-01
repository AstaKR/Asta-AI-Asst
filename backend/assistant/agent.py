"""The robot assistant: turns one request ("call Anandhi", "say this in Hindi") into one action for the app.

Claude only says what was asked for. Finding the person happens here, so the phonebook is never sent to the AI, and
the app may place a call by itself only when `auto_call` is true (see `_call`).
"""

from __future__ import annotations

import re
import unicodedata
from difflib import SequenceMatcher

from accounts.models import get_preference
from calls.contacts import ContactSerializer
from calls.models import Contact
from telephony import numbers

SCREENS = ["home", "dial", "contacts", "translate", "face", "photo", "meetings", "new_meeting", "settings", "forwarding", "how_it_works"]
CALL_LANGUAGES = ["ta-IN", "hi-IN", "en-IN"]
LANGUAGES = {"ta": "Tamil", "hi": "Hindi", "en": "English"}  # the assistant understands and answers in these

SYSTEM = """You are the robot helper inside the Asta Talk mobile app, used in India for calls and conversations with live
translation between Tamil, Hindi and English. Requests are usually speech recognition output, so expect small mistakes.
Pick the one action that does what the person wants.

Actions:
- call: they want to phone someone. Put the person's name in `name_latin` (Latin letters, the usual Indian spelling,
  without "to", case endings or honorifics: "ஆனந்திக்கு" is "Anandhi") and the same bare name in `name_native` in the script it
  was said in ("ஆனந்தி"). If they gave
  a phone number instead, put its digits in `number`. `video` is true only if they asked for video.
  `my_spoken_language` and `my_listen_language` are only for what this person clearly says THEY will speak or want to
  hear; otherwise leave them "". If they say what the other person speaks, leave both "" (the other person chooses on
  their own phone). If they name a language without making clear whose it is ("call Ravi in Hindi"), leave both "" and
  set `language_unclear` to true.
- translate: they want something said in another language. `text` is only the words to translate, exactly as given,
  `source_language` its language and `target_language` the language wanted. If no text was given, use open with
  translate.
- open: they want a screen, or ask how or where to do something a screen does. `screen` is one of home (start or join a
  call by code), dial, contacts, translate, face (one phone between two people), photo (translate a photo), meetings,
  new_meeting (record or upload), settings (languages, original voice volume, password, robot), forwarding (translate
  normal phone calls), how_it_works.
- answer: anything else: a question about words, politeness or the app, a greeting, or a request that is unclear.
  Answer it, or ask one short question.

`say` is what you say aloud, in {language}: one or two short plain sentences, no lists or symbols. For open, say what
the person can do on that screen. Never claim that a call was made or that something was finished.
Fill unused text fields with ""."""


def _text(**extra) -> dict:
    return {"type": "string", **extra}


_FIELDS = {
    "action": _text(enum=["call", "translate", "open", "answer"]),
    "say": _text(),
    "name_latin": _text(),
    "name_native": _text(),
    "number": _text(),
    "video": {"type": "boolean"},
    "my_spoken_language": _text(enum=["", *CALL_LANGUAGES]),
    "my_listen_language": _text(enum=["", *CALL_LANGUAGES]),
    "language_unclear": {"type": "boolean"},
    "text": _text(),
    "source_language": _text(enum=["", "ta", "hi", "en"]),
    "target_language": _text(enum=["", "ta", "hi", "en"]),
    "screen": _text(enum=["", *SCREENS]),
}
SCHEMA = {"type": "object", "properties": _FIELDS, "required": list(_FIELDS), "additionalProperties": False}

# ---------- finding the person ----------

STRONG = 0.9  # as good as the same name
POSSIBLE = 0.75  # worth offering as a choice


def _fold(name: str) -> str:
    """Spelling-insensitive key for Indian names in Latin letters: Aanandhi = Anandi, Lakshmi = Laxmi."""
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    for a, b in (("ksh", "x"), ("ks", "x"), ("zh", "l"), ("ee", "i"), ("oo", "u"), ("ou", "u"), ("w", "v"), ("ck", "k"), ("y", "i")):
        s = s.replace(a, b)
    s = re.sub(r"(?<=[bcdgjkpst])h", "", s).replace("d", "t")  # Ananthi = Anandhi
    s = re.sub(r"(.)\1+", r"\1", s)
    return " ".join(s.split())


def _score(heard: str, name: str) -> float:
    if not heard or not name:
        return 0.0
    if heard == name:
        return 1.0
    whole = SequenceMatcher(None, heard, name).ratio()
    if " " not in heard and heard in name.split():
        return max(whole, 0.95)  # "Ravi" for "Ravi Kumar"
    return min(whole, 0.94)


def _native(name: str) -> str:
    return " ".join(unicodedata.normalize("NFC", name).casefold().split())


# "to Ravi" / "Ravi" as an object: ரவிக்கு, குமாருக்கு, அம்மாவுக்கு, ஆனந்தியை, குமாரை. Longest ending first.
_TAMIL_ENDINGS = (("வுக்கு", ""), ("ுக்கு", "்"), ("க்கு", ""), ("யை", ""), ("வை", ""), ("ை", "்"))


def _bare(name: str) -> str:
    """The name without a Tamil case ending, which the AI sometimes leaves on."""
    name = unicodedata.normalize("NFC", name).strip()
    for ending, back in _TAMIL_ENDINGS:
        if name.endswith(ending) and len(name) > len(ending) + 1:
            return name[: -len(ending)] + back
    return name


def find_contacts(user, latin: str, native: str) -> list[tuple[float, Contact]]:
    """This user's contacts that could be the name they said, best first."""
    wanted, said, bare = _fold(latin), _native(native), _native(_bare(native))
    found = []
    for c in Contact.objects.filter(owner=user, user__is_active=True).select_related("user"):
        score = max(_score(wanted, _fold(c.name)), _score(said, _native(c.name)), _score(bare, _native(c.name)), _score(wanted, _fold(c.user.username)))
        if score >= POSSIBLE:
            found.append((score, c))
    return sorted(found, key=lambda x: (-x[0], -x[1].call_count, x[1].name))[:5]


def _script(text: str) -> str:
    """The language of a text from its letters, for when the AI left it out."""
    if re.search(r"[\u0b80-\u0bff]", text):
        return "ta"
    return "hi" if re.search(r"[\u0900-\u097f]", text) else "en"


# ---------- what the robot says about a call (known only after the lookup) ----------

SAY = {
    "calling": {"en": "Calling {name}.", "ta": "{name}-க்கு கால் பண்றேன்.", "hi": "{name} को कॉल कर रहा हूँ।"},
    "ready": {
        "en": "{name} is ready. Check the languages and press Call.",
        "ta": "{name} தயார். மொழியைப் பார்த்துட்டு Call அழுத்துங்க.",
        "hi": "{name} तैयार है। भाषा देखकर Call दबाइए।",
    },
    "language": {
        "en": "Who speaks that language? Set what you speak and hear, then press Call.",
        "ta": "அந்த மொழியை யார் பேசுவாங்க? நீங்க பேசுற, கேக்குற மொழியைத் தேர்வு செஞ்சு Call அழுத்துங்க.",
        "hi": "वह भाषा कौन बोलेगा? आप जो बोलेंगे और सुनेंगे वह चुनकर Call दबाइए।",
    },
    "which": {"en": "Which one do you mean?", "ta": "இதுல யாரு?", "hi": "इनमें से कौन?"},
    "unknown": {
        "en": "I could not find {name} in your contacts.",
        "ta": "{name} உங்க contacts-ல இல்லை.",
        "hi": "{name} आपके contacts में नहीं मिला।",
    },
    "who": {"en": "Who should I call?", "ta": "யாருக்கு கால் பண்ணணும்?", "hi": "किसे कॉल करूँ?"},
    "bad_number": {
        "en": "That number does not look right. Please say it again.",
        "ta": "அந்த நம்பர் சரியா இல்லை. மறுபடி சொல்லுங்க.",
        "hi": "वह नंबर सही नहीं लगता। फिर से बोलिए।",
    },
}


def _call(user, r: dict, language: str) -> dict:
    pref = get_preference(user)
    auto = pref.assistant_auto_call and not r["language_unclear"]

    def say(key: str, name: str = "") -> str:
        return SAY[key][language].format(name=name)

    def languages(contact: Contact | None) -> dict:
        base = contact or pref
        return {
            "spoken_language": r["my_spoken_language"] or base.spoken_language,
            "listen_language": r["my_listen_language"] or base.listen_language,
        }

    def ready(name: str, **target) -> dict:
        key = "calling" if auto else "language" if r["language_unclear"] else "ready"
        return {"action": "call", "say": say(key, name), "call": {**target, "video": r["video"]}, "auto_call": auto}

    if r["number"].strip():
        try:
            number = numbers.normalize(r["number"])
        except numbers.InvalidNumber:
            return {"action": "answer", "say": say("bad_number")}
        return ready(number, to=number, contact=None, **languages(None))

    name = r["name_native"].strip() or r["name_latin"].strip()
    if not name:
        return {"action": "answer", "say": say("who")}
    found = find_contacts(user, r["name_latin"], r["name_native"])
    if not found:
        return {"action": "open", "screen": "contacts", "say": say("unknown", _bare(name))}
    if found[0][0] >= STRONG and (len(found) == 1 or found[1][0] < STRONG):
        c = found[0][1]
        return ready(c.name, to=c.target, contact=ContactSerializer(c).data, **languages(c))
    choices = [{"to": c.target, "contact": ContactSerializer(c).data, "video": r["video"], **languages(c)} for _, c in found]
    # Tapping a name is the user's own confirmation of the person; the languages rule still applies.
    return {"action": "choose", "say": say("which"), "choices": choices, "auto_call": auto}


def resolve(user, r: dict, language: str) -> dict:
    """Checks Claude's structured answer and returns the action the app performs."""
    if r["action"] == "call":
        return _call(user, r, language)
    if r["action"] == "translate" and r["text"].strip() and r["target_language"]:
        source = r["source_language"] or _script(r["text"])
        if source != r["target_language"]:
            return {"action": "translate", "say": r["say"], "text": r["text"].strip()[:1000], "source_language": source, "target_language": r["target_language"]}
    if r["action"] in ("open", "translate"):
        return {"action": "open", "say": r["say"], "screen": r["screen"] or ("translate" if r["action"] == "translate" else "home")}
    return {"action": "answer", "say": r["say"]}
