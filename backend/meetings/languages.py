"""The app's languages: English and the 22 official languages of India (docs.sarvam.ai, supported languages).

Translate, meetings and shop counters use short codes (ta, en, hi); calls and providers use BCP-47 (ta-IN, ...).
"""

# Sarvam also speaks these and translates them in everyday words. Calls use only these (settings.SUPPORTED_LANGUAGES).
VOICE_LANGUAGES = {
    "ta": "Tamil",
    "hi": "Hindi",
    "en": "English",
    "te": "Telugu",
    "ml": "Malayalam",
    "kn": "Kannada",
    "bn": "Bengali",
    "mr": "Marathi",
    "gu": "Gujarati",
    "pa": "Punjabi",
    "od": "Odia",
}
# Understood and translated, in formal words, but there is no voice for them.
TEXT_LANGUAGES = {
    "ur": "Urdu",
    "as": "Assamese",
    "ne": "Nepali",
    "kok": "Konkani",
    "ks": "Kashmiri",
    "sd": "Sindhi",
    "sa": "Sanskrit",
    "sat": "Santali",
    "mni": "Manipuri",
    "brx": "Bodo",
    "mai": "Maithili",
    "doi": "Dogri",
}
MEETING_LANGUAGES = VOICE_LANGUAGES | TEXT_LANGUAGES
AUTO = "auto"

_TO_BCP47 = {code: f"{code}-IN" for code in MEETING_LANGUAGES}
_FROM_BCP47 = {v: k for k, v in _TO_BCP47.items()}


def to_bcp47(code: str) -> str:
    return _TO_BCP47[code]


def from_bcp47(code: str | None) -> str | None:
    """'ta-IN' -> 'ta'; also accepts short codes. Unknown/None -> None."""
    if not code:
        return None
    if code in MEETING_LANGUAGES:
        return code
    return _FROM_BCP47.get(code)
