import * as Clipboard from "expo-clipboard";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Keyboard, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";

import { ApiError, quickApi, quickSpeakApi } from "../api";
import { useAuth } from "../auth";
import { Banner, Icon, Muted, Screen, colors, fonts } from "../components/ui";
import { useQuickTranslate } from "../hooks/useQuickTranslate";
import { MEETING_LANGUAGES, meetingLanguageName } from "../lib/meetings";
import { Scene3D, type PeoplePhase } from "../scene/Scene3D";
import type { QuickResult } from "../types";

type Side = "left" | "right";
type Langs = Record<Side, string>;
const other = (s: Side): Side => (s === "left" ? "right" : "left");

const AUTO = { code: "auto", native: "Auto (voice)" };
const languages = [AUTO, ...MEETING_LANGUAGES];
const nativeName = (code: string) => languages.find((l) => l.code === code)?.native ?? meetingLanguageName(code);
const examples: Record<string, string[]> = {
  en: ["Good morning!", "How are you?"],
  ta: ["காலை வணக்கம்!", "நலமா?"],
  hi: ["सुप्रभात!", "आप कैसे हैं?"],
};
const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 };
const link = { color: colors.brand, fontFamily: fonts.sansBold, fontSize: 14 };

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
  const [picking, setPicking] = useState<Side | null>(null);
  const [text, setText] = useState("");
  const [speak, setSpeak] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<QuickResult | null>(null);
  const [history, setHistory] = useState<QuickResult[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [visible, setVisible] = useState(true);
  const onScreen = useRef(true);
  const t = useQuickTranslate(30, true);
  const { play, cancel } = t;

  const working = busy || !!t.busy || t.opening;
  const locked = working || !!t.recording;
  const canTranslate = !locked && !!text.trim() && langs.left !== "auto";

  useFocusEffect(
    useCallback(() => {
      onScreen.current = true;
      setVisible(true);
      return () => {
        onScreen.current = false;
        setVisible(false);
        void cancel(); // a call may be starting
      };
    }, [cancel]),
  );

  useEffect(() => {
    if (!t.recording) return;
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [t.recording]);

  function add(r: QuickResult) {
    setResult(r);
    setCopied(false);
    setHistory((list) => [{ ...r, audio: null }, ...list].slice(0, 20));
  }

  /** Plays the translated voice, fetching it first when we only have the text. */
  const listen = useCallback(
    async (r: QuickResult) => {
      setBusy(true);
      setError("");
      try {
        const voiced = r.audio ? r : { ...r, ...(await quickSpeakApi.speak({ text: r.translation, language: r.target_language })) };
        if (!voiced.audio) throw new Error("No voice");
        if (!onScreen.current) return;
        setResult(voiced);
        await play(voiced);
      } catch {
        setError("Could not play the translation. Try again.");
      } finally {
        setBusy(false);
      }
    },
    [play],
  );

  const translateText = useCallback(
    async (words: string, source: string, target: string, aloud: boolean) => {
      setBusy(true);
      setError("");
      setResult(null);
      setSpeaker("left");
      try {
        const r = await quickApi.text({ text: words, source_language: source, target_language: target, speak: false });
        add(r);
        if (aloud) await listen(r);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Translation failed");
      } finally {
        setBusy(false);
      }
    },
    [listen],
  );

  // "Say … in Hindi" to the robot lands here: seat the two languages, then translate once.
  const handled = useRef<string>(undefined);
  useEffect(() => {
    if (!request || handled.current === request) return;
    handled.current = request;
    const r = JSON.parse(request) as { text: string; source: string; target: string };
    void (async () => {
      setLangs({ left: r.source, right: r.target });
      setText(r.text);
      await translateText(r.text, r.source, r.target, true);
    })();
  }, [request, translateText]);

  function swap() {
    if (langs.left === "auto") return;
    if (result && text.trim() === result.original) setText(result.translation);
    setPicking(null);
    setSpeaker(other(speaker));
    setLangs({ left: langs.right, right: langs.left });
  }

  /** The two sides never share a language: picking the other person's language trades places. */
  function choose(code: string) {
    if (!picking) return;
    setPicking(null);
    if (langs[other(picking)] === code) return swap();
    setLangs({ ...langs, [picking]: code });
  }

  function showAgain(r: QuickResult) {
    setLangs({ left: r.source_language, right: r.target_language });
    setSpeaker("left");
    setResult(r);
    setCopied(false);
    setShowHistory(false);
  }

  async function finish(who: Side) {
    const r = await t.stop({ source_language: langs[who], target_language: langs[other(who)], speak });
    if (!r) return;
    // "Auto" takes the language that was heard, so the other person can answer.
    if (langs[who] === "auto") setLangs({ left: r.source_language, right: r.target_language });
    add(r);
  }

  function tapMic(who: Side) {
    if (t.recording) return void finish(who);
    Keyboard.dismiss();
    setError("");
    setResult(null);
    setSeconds(0);
    setPicking(null);
    setShowHistory(false);
    setSpeaker(who);
    void t.start(who, () => void finish(who));
  }

  const phase: PeoplePhase = t.recording ? "listening" : working ? "thinking" : t.playing ? "speaking" : "idle";
  // The words belong to whoever has that language now; hide them once the languages change.
  const said: Side | null = !result ? null
    : result.source_language === langs.left && result.target_language === langs.right ? "left"
    : result.source_language === langs.right && result.target_language === langs.left ? "right" : null;
  const shownError = error || t.error;

  const selector = (side: Side) => (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: picking === side }} disabled={locked}
      accessibilityLabel={`${side === "left" ? "From" : "To"}, ${nativeName(langs[side])}`}
      onPress={() => { Keyboard.dismiss(); setPicking(picking === side ? null : side); }}
      style={{ flex: 1, alignItems: "center", gap: 5, minHeight: 54 }}>
      <Muted>{side === "left" ? "From" : "To"}</Muted>
      <View style={row}>
        <Text style={{ color: colors.ink, fontSize: 16, fontFamily: fonts.sansBold }}>{nativeName(langs[side])}</Text>
        <Icon name="chevron-down" size={14} color={colors.brand} />
      </View>
    </Pressable>
  );

  const mic = (side: Side) => {
    const on = t.recording === side;
    const off = working || (!!t.recording && !on) || (side === "right" && langs.left === "auto");
    return (
      <Pressable onPress={() => tapMic(side)} disabled={off} accessibilityRole="button" accessibilityLabel={on ? "Stop and translate" : `Speak ${nativeName(langs[side])}`}
        style={{ ...row, flex: 1, justifyContent: "center", minHeight: 56, borderRadius: 28, paddingHorizontal: 10, opacity: off ? 0.5 : 1,
          backgroundColor: on ? colors.danger : side === "left" ? colors.brand : colors.brandSoft }}>
        <Icon name={on ? "stop" : "mic"} size={20} color={on || side === "left" ? "#fff" : colors.brand} />
        <Text numberOfLines={1} style={{ ...link, fontSize: 16, flexShrink: 1, color: on || side === "left" ? "#fff" : colors.brand }}>{on ? "Stop" : nativeName(langs[side])}</Text>
      </Pressable>
    );
  };

  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 30 }}>
        <View style={{ ...row, justifyContent: "space-between", marginBottom: 8 }}>
          <View style={row}>
            <Switch accessibilityLabel="Speak the translation" value={speak} disabled={locked} onValueChange={setSpeak} trackColor={{ true: colors.brand }} />
            <Muted>Auto voice</Muted>
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: showHistory }} disabled={locked}
            onPress={() => { setShowHistory(!showHistory); setPicking(null); }} style={{ ...row, minHeight: 44 }}>
            <Icon name="time-outline" color={colors.brand} size={18} />
            <Text style={link}>Recent {history.length || ""}</Text>
          </Pressable>
        </View>
        {showHistory && (
          <View style={{ marginBottom: 18 }}>
            <View style={{ ...row, justifyContent: "space-between" }}>
              <Muted>{history.length ? "This session" : "No translations yet"}</Muted>
              {!!history.length && <Pressable accessibilityRole="button" onPress={() => setHistory([])} style={{ minHeight: 44, justifyContent: "center" }}><Text style={link}>Clear history</Text></Pressable>}
            </View>
            <ScrollView nestedScrollEnabled style={{ maxHeight: 220 }}>
              {history.map((r, i) => (
                <Pressable key={history.length - i} disabled={locked} accessibilityRole="button" onPress={() => showAgain(r)} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line }}>
                  <Muted>{meetingLanguageName(r.source_language)} → {meetingLanguageName(r.target_language)}</Muted>
                  <Text numberOfLines={1} style={{ color: colors.muted }}>{r.original}</Text>
                  <Text numberOfLines={2} style={{ color: colors.ink, fontFamily: fonts.sansBold }}>{r.translation}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        <View style={{ minHeight: 104, justifyContent: "flex-end", gap: 6 }} accessibilityLiveRegion="polite">
          {result && said ? (
            <>
              <Bubble side={said} text={result.original} />
              <Bubble side={other(said)} text={result.translation} strong />
            </>
          ) : (
            <Text style={{ textAlign: "center", fontSize: 19, color: colors.ink, fontFamily: fonts.sansBold, paddingBottom: 12 }}>
              {t.recording ? `Listening · ${seconds}s / 30s` : t.opening ? "Opening microphone…" : working ? "Translating…" : langs.left === "auto" ? "Speak to detect your language" : "What would you like to say?"}
            </Text>
          )}
        </View>

        <Scene3D
          state={{ kind: "people", phase, speaker, from: langs[speaker], to: langs[other(speaker)] }}
          paused={!visible}
          style={{ height: 230 }}
          fallback={<Icon name={phase === "idle" ? "people-outline" : "people"} size={130} color={colors.brand} />}
        />
        <View style={{ height: 40, justifyContent: "center" }}>
          {t.recording ? <Wave levels={t.levels} /> : result && said ? (
            <View style={{ ...row, gap: 24, justifyContent: "center" }}>
              <Pressable accessibilityRole="button" style={{ ...row, minHeight: 44 }} disabled={locked} onPress={() => void listen(result)}>
                <Icon name="volume-high-outline" color={colors.brand} size={20} /><Text style={link}>{busy ? "Preparing…" : "Listen"}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={{ ...row, minHeight: 44 }} onPress={async () => {
                try { await Clipboard.setStringAsync(result.translation); setCopied(true); }
                catch { setError("Copy failed. Select the translation to copy it."); }
              }}>
                <Icon name="copy-outline" color={colors.brand} size={18} /><Text style={link}>{copied ? "Copied" : "Copy"}</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {shownError ? <Banner tone="danger">{shownError}</Banner> : null}
        <View style={{ ...row, marginTop: 6 }}>
          {selector("left")}
          <Pressable disabled={locked || langs.left === "auto"} onPress={swap} accessibilityRole="button" accessibilityLabel="Swap languages"
            style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface }}>
            <Icon name="swap-horizontal" size={22} color={langs.left === "auto" ? colors.line : colors.brand} />
          </Pressable>
          {selector("right")}
        </View>
        {picking && <View style={{ ...row, flexWrap: "wrap", justifyContent: "center" }}>
          {(picking === "left" ? languages : MEETING_LANGUAGES).map((l) => (
            <Pressable accessibilityRole="radio" accessibilityState={{ checked: l.code === langs[picking] }}
              key={l.code} disabled={locked} onPress={() => choose(l.code)} style={{ paddingHorizontal: 8, minHeight: 44, justifyContent: "center" }}>
              <Text style={{ ...link, color: l.code === langs[picking] ? colors.brand : colors.ink }}>{l.native}</Text>
            </Pressable>
          ))}
        </View>}
        <View style={{ ...row, gap: 12, marginTop: 8, marginBottom: 18 }}>
          {mic("left")}
          {mic("right")}
        </View>

        <View style={{ backgroundColor: colors.surface, borderRadius: 24, padding: 14, borderWidth: 1, borderColor: colors.line }}>
          <TextInput value={text} editable={!locked} accessibilityLabel="Text to translate"
            onChangeText={setText} onFocus={() => setPicking(null)}
            placeholder="Or type a phrase…" placeholderTextColor={colors.muted} multiline maxLength={1000}
            style={{ minHeight: 64, maxHeight: 190, fontSize: 18, color: colors.ink, textAlignVertical: "top" }} />
          <View style={{ ...row, justifyContent: "flex-end" }}>
            {!!text && <Pressable disabled={locked} accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setText("")} style={{ width: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }}>
              <Icon name="trash-outline" size={19} color={colors.muted} />
            </Pressable>}
            <Pressable disabled={!canTranslate} accessibilityRole="button"
              onPress={() => { Keyboard.dismiss(); setPicking(null); setShowHistory(false); void translateText(text.trim(), langs.left, langs.right, speak); }}
              style={{ ...row, backgroundColor: colors.brand, paddingHorizontal: 14, minHeight: 46, borderRadius: 24, opacity: canTranslate ? 1 : 0.55 }}>
              <Text style={{ ...link, color: "#fff" }}>Translate</Text><Icon name="arrow-forward" size={17} color="#fff" />
            </Pressable>
          </View>
        </View>
        {langs.left === "auto" && !!text && <Muted>Select a From language for typed text.</Muted>}
        {!text && !locked && <View style={{ ...row, justifyContent: "center", gap: 18, flexWrap: "wrap" }}>
          {examples[langs.left]?.map((sample) => <Pressable accessibilityRole="button" key={sample} onPress={() => setText(sample)} style={{ minHeight: 48, justifyContent: "center" }}><Text style={link}>{sample}</Text></Pressable>)}
        </View>}
        <Muted style={{ fontSize: 12, textAlign: "center", marginTop: 8 }}>Up to 30 seconds per phrase. Nothing is saved.</Muted>
      </ScrollView>
    </Screen>
  );
}

/** Shows that the microphone is picking the voice up. */
function Wave({ levels }: { levels: number[] }) {
  return (
    <View accessible={false} style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 }}>
      {Array.from({ length: 12 }, (_, i) => (
        <View key={i} style={{ width: 4, borderRadius: 2, backgroundColor: i < 6 ? "#16a58b" : "#7165df", height: 4 + (levels[i] ?? 0) * 32 }} />
      ))}
    </View>
  );
}

/** Words above the person they belong to, with a tail pointing down at them. */
function Bubble({ side, text, strong }: { side: Side; text: string; strong?: boolean }) {
  const edge = side === "left" ? { left: 34 } : { right: 34 };
  const bg = strong ? colors.brand : colors.brandSoft;
  return (
    <View style={{ alignSelf: side === "left" ? "flex-start" : "flex-end", maxWidth: "86%", paddingBottom: 8 }}>
      <View style={{ position: "absolute", bottom: 2, ...edge, width: 14, height: 14, backgroundColor: bg, transform: [{ rotate: "45deg" }] }} />
      <View style={{ borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: bg }}>
        <Text selectable style={{ color: strong ? "#fff" : colors.ink, fontFamily: strong ? fonts.sansBold : fonts.sans, fontSize: strong ? 19 : 15, lineHeight: strong ? 28 : 22 }}>{text}</Text>
      </View>
    </View>
  );
}
