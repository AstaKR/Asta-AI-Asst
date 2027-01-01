// Shared with frontend/src/lib — keep both copies identical.
/** English and the 22 official languages of India. `voice`: Sarvam also speaks it, so it works in calls. Others are text only. */
export const LANGUAGES = [
  { code: "ta", name: "Tamil", native: "தமிழ்", hello: "வணக்கம்", voice: true },
  { code: "hi", name: "Hindi", native: "हिन्दी", hello: "नमस्ते", voice: true },
  { code: "en", name: "English", native: "English", hello: "Hello", voice: true },
  { code: "te", name: "Telugu", native: "తెలుగు", hello: "నమస్కారం", voice: true },
  { code: "ml", name: "Malayalam", native: "മലയാളം", hello: "നമസ്കാരം", voice: true },
  { code: "kn", name: "Kannada", native: "ಕನ್ನಡ", hello: "ನಮಸ್ಕಾರ", voice: true },
  { code: "bn", name: "Bengali", native: "বাংলা", hello: "নমস্কার", voice: true },
  { code: "mr", name: "Marathi", native: "मराठी", hello: "नमस्कार", voice: true },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી", hello: "નમસ્તે", voice: true },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", hello: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ", voice: true },
  { code: "od", name: "Odia", native: "ଓଡ଼ିଆ", hello: "ନମସ୍କାର", voice: true },
  { code: "ur", name: "Urdu", native: "اردو", hello: "السلام علیکم", voice: false },
  { code: "as", name: "Assamese", native: "অসমীয়া", hello: "নমস্কাৰ", voice: false },
  { code: "ne", name: "Nepali", native: "नेपाली", hello: "नमस्ते", voice: false },
  { code: "kok", name: "Konkani", native: "कोंकणी", hello: "नमस्कार", voice: false },
  { code: "ks", name: "Kashmiri", native: "کٲشُر", hello: "السلام علیکم", voice: false },
  { code: "sd", name: "Sindhi", native: "سنڌي", hello: "السلام عليڪم", voice: false },
  { code: "sa", name: "Sanskrit", native: "संस्कृतम्", hello: "नमस्ते", voice: false },
  { code: "sat", name: "Santali", native: "ᱥᱟᱱᱛᱟᱲᱤ", hello: "ᱡᱚᱦᱟᱨ", voice: false },
  { code: "mni", name: "Manipuri", native: "মৈতৈলোন্", hello: "খুরুমজরি", voice: false },
  { code: "brx", name: "Bodo", native: "बर'", hello: "खुलुमबाय", voice: false },
  { code: "mai", name: "Maithili", native: "मैथिली", hello: "प्रणाम", voice: false },
  { code: "doi", name: "Dogri", native: "डोगरी", hello: "नमस्कार", voice: false },
];
export type Language = (typeof LANGUAGES)[number];

export const VOICE_LANGUAGES = LANGUAGES.filter((l) => l.voice);
export const TEXT_LANGUAGES = LANGUAGES.filter((l) => !l.voice);
/** The robot assistant answers only in these. */
export const ASSISTANT_LANGUAGES = LANGUAGES.slice(0, 3);

const calls = (field: "name" | "native") => Object.fromEntries(VOICE_LANGUAGES.map((l) => [`${l.code}-IN`, l[field]])) as Record<string, string>;
/** Languages for calls, by the code calls use (ta-IN). */
export const LANGUAGE_NAMES = calls("name");
export const NATIVE_NAMES = calls("native");

/** Accepts both "ta" and "ta-IN". */
export function findLanguage(code: string | undefined): Language | undefined {
  return LANGUAGES.find((l) => l.code === code?.split("-")[0]);
}

export function hasVoice(code: string | undefined): boolean {
  return Boolean(findLanguage(code)?.voice);
}

export function languageName(code: string | undefined): string {
  return findLanguage(code)?.name || code || "—";
}
