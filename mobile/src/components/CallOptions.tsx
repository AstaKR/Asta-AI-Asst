import { useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";

import { ApiError, api, type LanguageSelection } from "../api";
import { useAuth } from "../auth";
import { NATIVE_NAMES } from "../lib/languages";
import type { Room } from "../types";
import { NIGHT } from "./CallStage";
import { LanguageKnob } from "./LanguageKnob";
import { Banner, Button, Icon, Muted, colors, fonts, styles } from "./ui";

const VOLUMES = [0, 15, 30, 60];
const volumeText = (v: number) => (v === 0 ? "Off" : `${v}%`);

/** "I speak" and "I hear" knobs with a swap button between them. */
export function LanguagePair({ value, onChange }: { value: LanguageSelection; onChange: (v: LanguageSelection) => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "center" }}>
      <LanguageKnob label="I speak" value={value.spoken_language} onChange={(c) => onChange({ ...value, spoken_language: c })} />
      <Pressable
        onPress={() => onChange({ ...value, spoken_language: value.listen_language, listen_language: value.spoken_language })}
        accessibilityRole="button"
        accessibilityLabel="Swap what I speak and hear"
        style={{ marginTop: 40, padding: 6 }}
      >
        <Icon name="swap-horizontal" size={22} />
      </Pressable>
      <LanguageKnob label="I hear" value={value.listen_language} onChange={(c) => onChange({ ...value, listen_language: c })} />
    </View>
  );
}

/** How loud the other person's own voice plays under the translation. Off = only the translated voice. */
export function OriginalVoicePicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Their original voice under the translation">
      <Text style={styles.label}>Their original voice: {volumeText(value)}</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {VOLUMES.map((v) => {
          const on = v === value;
          return (
            <Pressable
              key={v}
              onPress={() => onChange(v)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={v === 0 ? "Off, translation only" : `${v} percent`}
              style={{ flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 999, borderWidth: 1, borderColor: on ? colors.brand : colors.line, backgroundColor: on ? colors.brandSoft : colors.surface }}
            >
              <Text style={{ fontFamily: fonts.sansBold, color: on ? colors.brand : colors.ink }}>{volumeText(v)}</Text>
            </Pressable>
          );
        })}
      </View>
      <Muted style={{ marginTop: 6, fontSize: 12 }}>Off plays only the translated voice. With no translation, you hear them at full volume.</Muted>
    </View>
  );
}

/** The saved original-voice volume; a change applies at once and is remembered for later calls. */
export function useOriginalVoice(): [number, (v: number) => void] {
  const { user, updatePreferences } = useAuth();
  return [
    user?.preferences.original_voice_volume ?? 15,
    (v) => void updatePreferences({ original_voice_volume: v }).catch(() => undefined),
  ];
}

/** During a call: shows my languages and volume, and opens a sheet to change them. */
export function InCallOptions({ code, current, onRoomUpdate }: { code: string; current: LanguageSelection; onRoomUpdate: (r: Room) => void }) {
  const [volume, setVolume] = useOriginalVoice();
  const [sel, setSel] = useState<LanguageSelection | null>(null); // null = the sheet is closed
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const changed = sel !== null && (sel.spoken_language !== current.spoken_language || sel.listen_language !== current.listen_language);

  function close() {
    setSel(null);
    setError("");
  }

  async function done() {
    if (!sel || !changed) return close();
    setBusy(true);
    setError("");
    try {
      const updated = await api.changeLanguages(code, sel);
      onRoomUpdate(updated);
      setNotice(updated.live_update_applied ? "" : "Languages saved, but this call could not switch yet. Leave and rejoin to use them.");
      close();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not change the languages");
    } finally {
      setBusy(false);
    }
  }

  const name = (c: string) => NATIVE_NAMES[c] ?? c;
  return (
    <>
      <Pressable
        onPress={() => {
          setNotice("");
          setSel(current);
        }}
        accessibilityRole="button"
        accessibilityLabel="Change my languages and their original voice volume"
        style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, borderWidth: 1, borderColor: NIGHT.line, borderRadius: 999, backgroundColor: NIGHT.panel, paddingHorizontal: 14, marginBottom: 10 }}
      >
        <Icon name="options" size={18} color={NIGHT.ink} />
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, fontFamily: fonts.sansBold, color: NIGHT.ink }}>
          Speak {name(current.spoken_language)} · Hear {name(current.listen_language)} · Original {volumeText(volume)}
        </Text>
        <Text style={{ fontSize: 13, fontFamily: fonts.sansBold, color: NIGHT.mine }}>Change</Text>
      </Pressable>
      {notice ? <Banner tone="warn">{notice}</Banner> : null}
      <Modal visible={sel !== null} animationType="slide" transparent onRequestClose={close}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(12,19,35,0.6)" }}>
          <View style={{ maxHeight: "90%", backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24 }}>
            <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 34, gap: 14 }}>
              <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.ink }}>Languages and voice</Text>
              {error ? <Banner tone="danger">{error}</Banner> : null}
              {sel ? <LanguagePair value={sel} onChange={setSel} /> : null}
              <OriginalVoicePicker value={volume} onChange={setVolume} />
              <Button label={changed ? "Use these languages" : "Done"} busy={busy} onPress={() => void done()} />
              {changed ? <Button label="Cancel" variant="secondary" disabled={busy} onPress={close} /> : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}
