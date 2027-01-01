import { Switch, Text, View } from "react-native";

import { VOICE_LANGUAGES } from "../lib/languages";
import { MEETING_LANGUAGES } from "../lib/meetings";
import { LanguageField } from "./LanguageSheet";
import { Field, colors } from "./ui";

const AUTO = { code: "auto", name: "Auto / mixed", native: "Auto / mixed" };
const NONE = { code: "", name: "No translation", native: "No translation" };

export interface MeetingSetupValue {
  title: string;
  spoken_language: string; // "auto" allowed for recordings/uploads
  translation_language: string; // "" = none
  consent: boolean;
}

export function defaultMeetingSetup(spoken = "ta"): MeetingSetupValue {
  const date = new Date().toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return { title: `Meeting ${date}`, spoken_language: spoken, translation_language: "en", consent: false };
}

export const CONSENT_TEXT =
  "Everyone recorded agreed to the recording, its storage on our server, and its processing by AI (Google Gemini for the transcript, Anthropic Claude for the notes). It is kept until I delete it.";

export function MeetingSetup({
  value,
  onChange,
  allowAuto = true,
  showTranslation = true,
}: {
  value: MeetingSetupValue;
  onChange: (v: MeetingSetupValue) => void;
  allowAuto?: boolean;
  showTranslation?: boolean;
}) {
  // Without a translation choice this is a live meeting, which uses the languages for calls.
  const spoken = showTranslation ? MEETING_LANGUAGES : VOICE_LANGUAGES;
  return (
    <View>
      <Field label="Meeting title" value={value.title} onChangeText={(title) => onChange({ ...value, title })} maxLength={200} />
      <LanguageField label="Spoken language" options={allowAuto ? [AUTO, ...spoken] : spoken} value={value.spoken_language} onChange={(spoken_language) => onChange({ ...value, spoken_language })} />
      {showTranslation ? (
        <LanguageField label="Translate into" options={[NONE, ...MEETING_LANGUAGES]} value={value.translation_language} onChange={(translation_language) => onChange({ ...value, translation_language })} />
      ) : null}
      <View style={{ flexDirection: "row", gap: 12, alignItems: "flex-start", marginTop: 16, backgroundColor: colors.subtle, borderRadius: 12, padding: 12 }}>
        <Switch value={value.consent} onValueChange={(consent) => onChange({ ...value, consent })} trackColor={{ true: colors.brand }} accessibilityLabel="Consent" />
        <Text style={{ flex: 1, fontSize: 13, color: colors.ink, lineHeight: 18 }}>{CONSENT_TEXT}</Text>
      </View>
    </View>
  );
}
