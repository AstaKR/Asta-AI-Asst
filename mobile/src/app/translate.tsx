import * as Clipboard from "expo-clipboard";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";

import { ApiError, quickApi, quickSpeakApi } from "../api";
import { useAuth } from "../auth";
import { Banner, Button, Card, Icon, Muted, colors, fonts, styles } from "../components/ui";
import { useQuickTranslate } from "../hooks/useQuickTranslate";
import { MEETING_LANGUAGES, meetingLanguageName } from "../lib/meetings";
import { Scene3D, type PeoplePhase } from "../scene/Scene3D";
import type { QuickResult } from "../types";

type Side = "left" | "right";
type Langs = Record<Side, string>;
const other = (s: Side): Side => (s === "left" ? "right" : "left");
const nativeName = (code: string) => MEETING_LANGUAGES.find((l) => l.code === code)?.native ?? meetingLanguageName(code);

/**
 * Two people at a tea table, each with a language. What one says is heard by the other in theirs.
 * Nothing is saved on the server.
 */
export default function InstantTranslateScreen() {
  const { user } = useAuth();
  const { request } = useLocalSearchParams<{ request?: string }>();
  const [langs, setLangs] = useState<Langs>(() => {
    const mine = (user?.preferences.spoken_language ?? "ta-IN").slice(0, 2);
    return { left: mine, right: mine === "en" ? "ta" : "en" };
  });
  const [speaker, setSpeaker] = useState<Side>("left");
  const [text, setText] = useState("");
  const [speak, setSpeak] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<QuickResult[]>([]);
  const [visible, setVisible] = useState(true);
  const t = useQuickTranslate();
  const { play, cancel } = t;

  useFocusEffect(
    useCallback(() => {
      setVisible(true);
      return () => {
        setVisible(false);
        void cancel(); // a call may be starting
      };
    }, [cancel]),
  );

  const add = (r: QuickResult) => setHistory((h) => [r, ...h].slice(0, 20));

  /** Plays the translated voice, fetching it first when we only have the text. */
  const say = useCallback(
    async (r: QuickResult) => {
      try {
        await play(r.audio ? r : { ...r, ...(await quickSpeakApi.speak({ text: r.translation, language: r.target_language })) });
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not play the voice");
      }
    },
    [play],
  );

  const translateText = useCallback(
    async (words: string, source: string, target: string, aloud: boolean) => {
      setBusy(true);
      setError("");
      try {
        const r = await quickApi.text({ text: words, source_language: source, target_language: target, speak: false });
        add(r);
        if (aloud) void say(r);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Translation failed");
      } finally {
        setBusy(false);
      }
    },
    [say],
  );

  // "Say … in Hindi" to the robot lands here: seat the two languages, then translate once.
  const handled = useRef<string>(undefined);
  useEffect(() => {
    if (!request || handled.current === request) return;
    handled.current = request;
    const r = JSON.parse(request) as { text: string; source: string; target: string };
    void (async () => {
      setLangs({ left: r.source, right: r.target });
      setSpeaker("left");
      setText(r.text);
      await translateText(r.text, r.source, r.target, true);
    })();
  }, [request, translateText]);

  /** The two sides never share a language: picking the other person's language trades places. */
  function pick(side: Side, code: string) {
    setLangs((now) => (now[other(side)] === code ? { left: now.right, right: now.left } : { ...now, [side]: code }));
  }

  async function release(who: Side | "either") {
    const r =
      who === "either"
        ? await t.stop({ source_language: "auto", target_language: langs.right, speak, pair: `${langs.left},${langs.right}` })
        : await t.stop({ source_language: langs[who], target_language: langs[other(who)], speak });
    if (!r) return;
    if (who === "either") setSpeaker(r.source_language === langs.right ? "right" : "left");
    add(r);
  }

  function hold(who: Side | "either") {
    setError("");
    if (who !== "either") setSpeaker(who);
    void t.start(who, () => void release(who));
  }

  const working = busy || Boolean(t.busy);
  const phase: PeoplePhase = t.recording ? "listening" : working ? "thinking" : t.playing ? "speaking" : "idle";
  const latest = phase === "listening" || phase === "thinking" ? undefined : history[0];
  // The latest words belong to whoever has that language now; hide them once the languages change.
  const said: Side | null = latest ? (latest.source_language === langs.left && latest.target_language === langs.right ? "left" : latest.source_language === langs.right && latest.target_language === langs.left ? "right" : null) : null;
  const shownError = error || t.error;

  const person = (side: Side) => (
    <View style={{ flex: 1, gap: 8 }}>
      <View accessibilityRole="radiogroup" accessibilityLabel={side === "left" ? "Language of the person on the left" : "Language of the person on the right"} style={{ gap: 6 }}>
        {MEETING_LANGUAGES.map((l) => {
          const on = langs[side] === l.code;
          return (
            <Pressable
              key={l.code}
              onPress={() => pick(side, l.code)}
              disabled={phase === "listening" || phase === "thinking"}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={{ minHeight: 44, justifyContent: "center", alignItems: "center", borderRadius: 999, borderWidth: 2, borderColor: on ? colors.ink : colors.line, backgroundColor: on ? colors.saffron : colors.surface }}
            >
              <Text style={{ fontFamily: fonts.sansBold, color: colors.ink }}>{l.native}</Text>
            </Pressable>
          );
        })}
      </View>
      <HoldButton label={nativeName(langs[side])} on={t.recording === side} disabled={working} onHold={() => hold(side)} onRelease={() => void release(side)} />
    </View>
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.canvas }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 36, gap: 12 }}>
      <View style={{ minHeight: 96, justifyContent: "flex-end", gap: 8 }} accessibilityLiveRegion="polite">
        {latest && said ? (
          <>
            <Bubble side={said} text={latest.original} />
            <Bubble side={other(said)} text={latest.translation} strong />
          </>
        ) : (
          <Muted style={{ textAlign: "center", fontSize: 15 }}>
            {phase === "listening" ? "Listening… let go to translate" : phase === "thinking" ? "Carrying the words across…" : "Hold a language button and speak"}
          </Muted>
        )}
      </View>

      <Scene3D
        state={{ kind: "people", phase, speaker, from: langs[speaker], to: langs[other(speaker)] }}
        paused={!visible}
        style={{ height: 250 }}
        fallback={<Icon name={phase === "idle" ? "people-outline" : "people"} size={130} color={colors.brand} />}
      />

      {shownError ? <Banner tone="danger">{shownError}</Banner> : null}

      <View style={{ flexDirection: "row", gap: 14 }}>
        {person("left")}
        {person("right")}
      </View>
      <HoldButton label="Either one (detect)" quiet on={t.recording === "either"} disabled={working} onHold={() => hold("either")} onRelease={() => void release("either")} />

      <Card>
        <Pressable
          onPress={() => setSpeaker(other(speaker))}
          accessibilityRole="button"
          accessibilityLabel={`Typing in ${meetingLanguageName(langs[speaker])}, translating to ${meetingLanguageName(langs[other(speaker)])}. Tap to turn around.`}
          style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 }}
        >
          <Text style={{ fontFamily: fonts.sansBold, color: colors.ink }}>
            {nativeName(langs[speaker])} → {nativeName(langs[other(speaker)])}
          </Text>
          <Icon name="swap-horizontal" size={20} color={colors.brand} />
        </Pressable>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Or type it here…"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Text to translate"
          multiline
          maxLength={1000}
          style={[styles.input, { minHeight: 64, textAlignVertical: "top" }]}
        />
        <Button
          label="Translate"
          onPress={() => void translateText(text.trim(), langs[speaker], langs[other(speaker)], speak)}
          busy={busy}
          disabled={!text.trim() || working || Boolean(t.recording)}
          style={{ marginTop: 10 }}
        />
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
          <Text style={{ color: colors.ink }}>Speak the translation</Text>
          <Switch accessibilityLabel="Speak the translation" value={speak} onValueChange={setSpeak} trackColor={{ true: colors.brand }} />
        </View>
      </Card>
      <Muted style={{ fontSize: 12, textAlign: "center" }}>Up to 30 seconds per phrase. Nothing is saved.</Muted>

      {history.map((r, i) => (
        <Card key={history.length - i}>
          <Muted style={{ fontSize: 12 }}>
            {meetingLanguageName(r.source_language)} → {meetingLanguageName(r.target_language)}
          </Muted>
          <Text style={{ color: colors.muted, marginTop: 4 }}>{r.original}</Text>
          <Text style={{ fontSize: 19, lineHeight: 27, color: colors.ink, fontWeight: "600", marginTop: 6 }} selectable>
            {r.translation}
          </Text>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
            <Button label="Play" icon="volume-high-outline" variant="secondary" disabled={Boolean(t.recording)} onPress={() => void say(r)} style={{ flex: 1, minHeight: 44 }} />
            <Button label="Copy" icon="copy-outline" variant="secondary" onPress={() => void Clipboard.setStringAsync(r.translation)} style={{ flex: 1, minHeight: 44 }} />
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}

/** Words above the person they belong to, with a tail pointing down at them. */
function Bubble({ side, text, strong }: { side: Side; text: string; strong?: boolean }) {
  const edge = side === "left" ? { left: 34 } : { right: 34 };
  return (
    <View style={{ alignSelf: side === "left" ? "flex-start" : "flex-end", maxWidth: "86%", paddingBottom: 8 }}>
      <View style={{ position: "absolute", bottom: 1, ...edge, width: 16, height: 16, borderWidth: 2.5, borderColor: colors.ink, backgroundColor: strong ? colors.saffron : colors.surface, transform: [{ rotate: "45deg" }] }} />
      <View style={{ borderWidth: 2.5, borderColor: colors.ink, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: strong ? colors.saffron : colors.surface }}>
        <Text selectable style={{ color: colors.ink, fontFamily: strong ? fonts.sansBold : fonts.sans, fontSize: strong ? 19 : 15, lineHeight: strong ? 28 : 22 }}>
          {text}
        </Text>
      </View>
    </View>
  );
}

function HoldButton({ label, on, quiet, disabled, onHold, onRelease }: { label: string; on: boolean; quiet?: boolean; disabled: boolean; onHold: () => void; onRelease: () => void }) {
  const ink = quiet && !on ? colors.ink : "#fff";
  return (
    <Pressable
      onPressIn={onHold}
      onPressOut={onRelease}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`Hold to speak: ${label}`}
      style={{ minHeight: quiet ? 48 : 64, borderRadius: 32, borderWidth: 2.5, borderColor: colors.ink, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", backgroundColor: on ? colors.chilli : quiet ? colors.surface : colors.accent, opacity: disabled ? 0.5 : 1 }}
    >
      <Icon name={on ? "radio-button-on" : "mic"} size={quiet ? 18 : 22} color={ink} />
      <Text style={{ color: ink, fontSize: quiet ? 15 : 17, fontFamily: fonts.sansBold }}>{on ? "Let go" : label}</Text>
    </Pressable>
  );
}
