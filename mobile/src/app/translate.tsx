import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { Keyboard, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";

import { ApiError, quickApi, quickSpeakApi } from "../api";
import { AstaBot } from "../components/AstaBot";
import { Banner, Muted, Screen, colors, fonts, Icon } from "../components/ui";
import { useQuickTranslate } from "../hooks/useQuickTranslate";
import { MEETING_LANGUAGES, meetingLanguageName } from "../lib/meetings";
import type { QuickResult } from "../types";

const AUTO = { code: "auto", native: "Auto (voice)" };
const languages = [AUTO, ...MEETING_LANGUAGES];
const examples: Record<string, string[]> = {
  en: ["Good morning!", "How are you?"],
  ta: ["காலை வணக்கம்!", "நலமா?"],
  hi: ["सुप्रभात!", "आप कैसे हैं?"],
};

function Wave({ levels, color }: { levels: number[]; color: string }) {
  return (
    <View accessible={false} style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 3, flex: 1 }}>
      {Array.from({ length: 12 }, (_, i) => (
        <View key={i} style={{ width: 4, borderRadius: 2, backgroundColor: color, opacity: .65,
          height: levels.length ? 4 + (levels[i] ?? 0) * 38 : [6,12,22,9,19,38,28,12,23,15,7,4][i] }} />
      ))}
    </View>
  );
}

export default function InstantTranslateScreen() {
  const [source, setSource] = useState("en");
  const [target, setTarget] = useState("ta");
  const [picking, setPicking] = useState<"from" | "to" | null>(null);
  const [text, setText] = useState("");
  const [speak, setSpeak] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<QuickResult | null>(null);
  const [history, setHistory] = useState<QuickResult[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const t = useQuickTranslate(30, true);
  const working = busy || !!t.busy || t.opening;
  const locked = working || !!t.recording;
  const canTranslate = !locked && !!text.trim() && source !== "auto";
  const answer = !t.recording && !t.busy && result?.translation;
  const row = { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 };
  const link = { color: colors.brand, fontFamily: fonts.sansBold, fontSize: 14 };

  useEffect(() => {
    if (!t.recording) return;
    const timer = setInterval(() => setSeconds(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [t.recording]);

  function reset() {
    setError("");
    t.setError("");
    t.stopPlayback();
    setCopied(false);
    setResult(null);
  }

  function display(r: QuickResult) {
    reset();
    setSource(r.source_language);
    setTarget(r.target_language);
    setText(r.original);
    setResult(r);
    setShowHistory(false);
  }

  function add(r: QuickResult) {
    display(r);
    setHistory(list => [{ ...r, audio: null }, ...list].slice(0, 20));
  }

  async function listen(r: QuickResult) {
    setBusy(true);
    setError("");
    try {
      const voiced = r.audio ? r : { ...r, ...await quickSpeakApi.speak({ text: r.translation, language: r.target_language }) };
      if (!voiced.audio) throw new Error();
      setResult(voiced);
      await t.play(voiced);
    } catch {
      setError("Could not play the translation. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function translateText() {
    if (!canTranslate) return;
    Keyboard.dismiss();
    setShowHistory(false);
    setPicking(null);
    reset();
    setBusy(true);
    try {
      const r = await quickApi.text({ text: text.trim(), source_language: source, target_language: target, speak: false });
      add(r);
      if (speak) await listen(r);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Translation failed");
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    const r = await t.stop({ source_language: source, target_language: target, speak: false });
    if (r) {
      add(r);
      if (speak) await listen(r);
    }
  }

  function swap() {
    if (source === "auto") return;
    if (result) setText(result.translation);
    reset();
    setPicking(null);
    setSource(target);
    setTarget(source);
  }

  function choose(code: string) {
    const from = picking === "from" ? code : source;
    const to = picking === "to" ? code : target;
    setPicking(null);
    if (from === to) return swap();
    if (from !== source || to !== target) reset();
    setSource(from);
    setTarget(to);
  }

  const selector = (side: "from" | "to", value: string) => (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: picking === side }} disabled={locked}
      onPress={() => { Keyboard.dismiss(); setPicking(picking === side ? null : side); }}
      style={{ flex: 1, alignItems: "center", gap: 5, minHeight: 54 }}>
      <Muted>{side === "from" ? "From" : "To"}</Muted>
      <View style={row}>
        <Text style={{ color: colors.ink, fontSize: 16, fontFamily: fonts.sansBold }}>{languages.find(l => l.code === value)?.native}</Text>
        <Icon name="chevron-down" size={14} color={colors.brand} />
      </View>
    </Pressable>
  );

  return (
    <Screen>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 30 }}>
        <View style={{ ...row, justifyContent: "space-between", marginBottom: 16 }}>
          <View style={row}>
            <Switch accessibilityLabel="Speak the translation" value={speak} disabled={locked} onValueChange={setSpeak} trackColor={{ true: colors.brand }} />
            <Muted>Auto voice</Muted>
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{expanded: showHistory}} disabled={locked}
            onPress={() => { setShowHistory(!showHistory); setPicking(null); }} style={{ ...row, minHeight: 44 }}>
            <Icon name="time-outline" color={colors.brand} size={18} />
            <Text style={link}>Recent {history.length || ""}</Text>
          </Pressable>
        </View>
        {showHistory && (
          <View style={{ marginBottom: 18 }}>
            <View style={{ ...row, justifyContent:"space-between" }}>
              <Muted>{history.length ? "This session" : "No translations yet"}</Muted>
              {!!history.length && <Pressable accessibilityRole="button" onPress={() => setHistory([])} style={{minHeight:44,justifyContent:"center"}}><Text style={link}>Clear history</Text></Pressable>}
            </View>
            <ScrollView nestedScrollEnabled style={{maxHeight:220}}>
              {history.map((r,i) => (
                <Pressable key={i} disabled={locked} accessibilityRole="button" onPress={() => display(r)} style={{paddingVertical:10,borderBottomWidth:1,borderBottomColor:colors.line}}>
                  <Muted>{meetingLanguageName(r.source_language)} → {meetingLanguageName(r.target_language)}</Muted>
                  <Text numberOfLines={1} style={{color:colors.muted}}>{r.original}</Text>
                  <Text numberOfLines={2} style={{color:colors.ink,fontFamily:fonts.sansBold}}>{r.translation}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}
        <View style={row}>
          {selector("from",source)}
          <Pressable disabled={locked || source === "auto"} onPress={swap} accessibilityRole="button" accessibilityLabel="Swap languages"
            style={{ width: 46, height:46, borderRadius:23, alignItems:"center", justifyContent:"center", backgroundColor:colors.surface }}>
            <Icon name="swap-horizontal" size={22} color={source === "auto" ? colors.line : colors.brand} />
          </Pressable>
          {selector("to",target)}
        </View>
        {picking && <View style={{...row,flexWrap:"wrap",justifyContent:"center"}}>
          {(picking === "from" ? languages : MEETING_LANGUAGES).map(l =>
            <Pressable accessibilityRole="radio" accessibilityState={{checked:l.code === (picking === "from" ? source : target)}}
              key={l.code} disabled={locked} onPress={() => choose(l.code)} style={{paddingHorizontal:8,minHeight:44,justifyContent:"center"}}>
              <Text style={link}>{l.native}</Text>
            </Pressable>)}
        </View>}
        {error || t.error ? <Banner tone="danger">{error || t.error}</Banner> : null}
        <View style={{ minHeight: 194, justifyContent: "center", alignItems: "center", paddingVertical: 18 }}>
          <View style={{ ...row, justifyContent:"center" }}>
            {!answer && <Wave color="#16a58b" levels={t.recording ? t.levels : []} />}
            <AstaBot active={locked} />
            {!answer && <Wave color="#7165df" levels={t.recording ? [...t.levels].reverse() : []} />}
          </View>
          <Text selectable accessibilityLiveRegion="polite" style={{ fontSize:answer ? 23 : 19, color:colors.ink, textAlign:"center",fontFamily:fonts.sansBold,marginTop:10 }}>
            {answer || (t.busy || busy ? "Translating…" : t.opening ? "Opening microphone…" : t.recording ? "Listening · " + seconds + "s / 30s" : source === "auto" ? "Speak to detect your language" : "What would you like to say?")}
          </Text>
          {answer && result && <View style={{...row,gap:24}}>
            <Pressable accessibilityRole="button" style={{...row,minHeight:44}} disabled={locked} onPress={() => void listen(result)}>
              <Icon name="volume-high-outline" color={colors.brand} size={20}/><Text style={link}>{busy ? "Preparing…" : "Listen"}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={{...row,minHeight:44}} onPress={async () => {
              try { await Clipboard.setStringAsync(result.translation); setCopied(true); }
              catch { setError("Copy failed. Select the translation to copy it."); }
            }}>
              <Icon name="copy-outline" color={colors.brand} size={18}/><Text style={link}>{copied ? "Copied" : "Copy"}</Text>
            </Pressable>
          </View>}
        </View>
        <View style={{ backgroundColor:colors.surface,borderRadius:24,padding:14,borderWidth:1,borderColor:colors.line }}>
          <TextInput value={text} editable={!locked} accessibilityLabel="Text to translate"
            onChangeText={v => {reset();setText(v);}} onFocus={() => setPicking(null)}
            placeholder="Type a phrase…" placeholderTextColor={colors.muted} multiline maxLength={1000}
            style={{ minHeight:88,maxHeight:190,fontSize:19,color:colors.ink,textAlignVertical:"top" }}/>
          <View style={{ ...row, justifyContent:"space-between", flexWrap:"wrap" }}>
            <Pressable disabled={working} accessibilityRole="button" onPress={() => {
              if (t.recording) return void finish();
              Keyboard.dismiss(); setError(""); setSeconds(0); setPicking(null); setShowHistory(false);
              void t.start("mic", () => void finish());
            }} style={{ ...row,backgroundColor:t.recording ? colors.danger : colors.brandSoft,paddingHorizontal:13,minHeight:46,borderRadius:24 }}>
              <Icon name={t.recording ? "stop" : "mic"} size={19} color={t.recording ? "#fff" : colors.brand}/>
              <Text style={{...link,color:t.recording ? "#fff" : colors.brand}}>{t.recording ? "Stop" : "Speak"}</Text>
            </Pressable>
            {!!text && <Pressable disabled={locked} accessibilityRole="button" accessibilityLabel="Clear" onPress={() => {reset();setText("");}} style={{width:44,minHeight:44,alignItems:"center",justifyContent:"center"}}>
              <Icon name="trash-outline" size={19} color={colors.muted}/>
            </Pressable>}
            <Pressable disabled={!canTranslate} accessibilityRole="button" onPress={() => void translateText()}
              style={{ ...row,backgroundColor:colors.brand,paddingHorizontal:14,minHeight:46,borderRadius:24,opacity:canTranslate ? 1 : .55 }}>
              <Text style={{...link,color:"#fff"}}>Translate</Text><Icon name="arrow-forward" size={17} color="#fff"/>
            </Pressable>
          </View>
        </View>
        {source === "auto" && !!text && <Muted>Select a From language for typed text.</Muted>}
        {!text && !locked && <View style={{...row,justifyContent:"center",gap:18,flexWrap:"wrap"}}>
          {examples[source]?.map(sample => <Pressable accessibilityRole="button" key={sample} onPress={() => { reset(); setText(sample); }} style={{minHeight:48,justifyContent:"center"}}><Text style={link}>{sample}</Text></Pressable>)}
        </View>}
      </ScrollView>
    </Screen>
  );
}
