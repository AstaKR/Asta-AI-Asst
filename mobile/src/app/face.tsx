import { router } from "expo-router";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { quickSpeakApi } from "../api";
import { Banner, colors, Icon } from "../components/ui";
import { useHandsFree } from "../hooks/useHandsFree";
import { useQuickTranslate } from "../hooks/useQuickTranslate";
import { MEETING_LANGUAGES } from "../lib/meetings";
import type { QuickResult } from "../types";

type Side = "top" | "bottom";
const other = (s: Side): Side => (s === "top" ? "bottom" : "top");
const ACCENT: Record<Side, string> = { top: colors.brand, bottom: colors.accent };

const portraits = {
  top: require("../../assets/partner-1.png"),
  bottom: require("../../assets/partner-0.png"),
};

function Partner({ side, active }: { side: Side; active: boolean }) {
  const { height, width } = useWindowDimensions();
  const size = Math.max(72, Math.min(158, height * .16, width * .32));
  const [motion, setMotion] = useState(false);
  const [lift] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) setMotion(!value); });
    const event = AccessibilityInfo.addEventListener("reduceMotionChanged", value => setMotion(!value));
    return () => { mounted = false; event.remove(); };
  }, []);
  useEffect(() => {
    lift.setValue(0);
    if (!motion) return;
    const step = (toValue: number) => Animated.timing(lift, {
      toValue, duration: active ? 340 : 1900, useNativeDriver: true, isInteraction: false,
    });
    const loop = Animated.loop(Animated.sequence([step(1), step(0)]));
    loop.start();
    return () => loop.stop();
  }, [active, lift, motion]);
  return (
    <Animated.Image source={portraits[side]} accessible={false}
      style={{ width: size, height: size, transform: [
        { translateY: lift.interpolate({inputRange:[0,1], outputRange:[0,active ? -6 : -3]}) },
        { scale: lift.interpolate({inputRange:[0,1], outputRange:[1,active ? 1.05 : 1]}) },
      ] }} />
  );
}

/** Opposite orientations let both people read from a shared phone. */
export default function FaceToFaceScreen() {
  const insets = useSafeAreaInsets();
  const [lang, setLang] = useState<Record<Side, string>>({ top: "hi", bottom: "ta" });
  const [last, setLast] = useState<{ speaker: Side; result: QuickResult } | null>(null);
  const [speak, setSpeak] = useState(true);
  const [handsFree, setHandsFree] = useState(false);
  const [picking, setPicking] = useState<Side | null>(null);
  const t = useQuickTranslate();
  const auto = useHandsFree((r) => setLast({ speaker: lang.top === r.source_language ? "top" : "bottom", result: r }));
  const locked = Boolean(t.recording || t.busy || auto.listening);

  async function toggleHandsFree(on: boolean) {
    setPicking(null);
    if (!on) await auto.stop();
    setHandsFree(on);
  }

  async function finish(side: Side) {
    const result = await t.stop({ source_language: lang[side], target_language: lang[other(side)], speak });
    if (result) setLast({ speaker: side, result });
  }

  function replay(r: QuickResult) {
    quickSpeakApi
      .speak({ text: r.translation, language: r.target_language })
      .then((v) => t.play({ ...r, ...v }))
      .catch(() => undefined);
  }

  function exit() {
    void auto.stop();
    router.back();
  }

  const panel = (side: Side) => {
    const accent = ACCENT[side];
    const mine = last?.speaker === side;
    const text = last ? (mine ? last.result.original : last.result.translation) : "";
    const isRec = t.recording === side;
    const isBusy = t.busy === side;
    const langName = MEETING_LANGUAGES.find((l) => l.code === lang[side]);
    const micDisabled = Boolean((t.recording && !isRec) || t.busy);
    const greeting = lang[side] === "ta" ? "வணக்கம்!" : lang[side] === "hi" ? "नमस्ते!" : "Hello!";
    const avatar = <Partner side={side} active={isRec || auto.hearing} />;

    return (
      <View style={{ flex: 1, transform: side === "top" ? [{rotate:"180deg"}] : [] }}>
        <ScrollView contentContainerStyle={{ flexGrow:1, justifyContent:"center", padding:16 }}>
          <View style={{ flexDirection:"row", alignItems:"center", gap:14 }}>
            {handsFree ? avatar : (
              <Pressable onPress={() => {
                setPicking(null);
                if (isRec) void finish(side);
                else void t.start(side, () => void finish(side));
              }}
                disabled={micDisabled}
                accessibilityRole="button"
                accessibilityLabel={isRec ? "Stop and translate" : "Tap to speak " + langName?.name}
                style={({pressed}) => ({alignItems:"center", gap:8, opacity:pressed ? .7 : 1})}>
                {avatar}
                <Text style={{ color:isRec ? colors.danger : accent, fontWeight:"700", fontSize:14 }}>
                  {isRec ? "Tap to translate" : isBusy ? "Translating…" : micDisabled ? "Please wait" : "Tap to talk"}
                </Text>
              </Pressable>
            )}
            <View style={{flex:1, alignItems:"center", gap:8}}>
              <View style={{paddingHorizontal:16, paddingVertical:10, borderRadius:22, backgroundColor:colors.surface, alignItems:"center"}}>
                <Text accessibilityLiveRegion="polite" style={{color:colors.ink, fontWeight:"600", fontSize:22, textAlign:"center"}}>
                  {isRec ? "Listening…" : text || greeting}
                </Text>
                {!mine && last && (
                  <Pressable onPress={() => replay(last.result)} disabled={locked}
                    accessibilityRole="button" accessibilityLabel="Play translation again"
                    style={{minHeight:44, minWidth:44, alignItems:"center", justifyContent:"center", opacity:locked ? .45 : 1}}>
                    <Icon name="volume-high" color={accent} size={22} />
                  </Pressable>
                )}
              </View>
              <Pressable disabled={locked} accessibilityRole="button"
                accessibilityLabel={"Change language, " + langName?.name}
                accessibilityState={{expanded:picking === side}}
                onPress={() => setPicking(picking === side ? null : side)}
                style={{minHeight:44, flexDirection:"row", alignItems:"center", gap:6}}>
                <Text style={{fontSize:17, fontWeight:"700", color:colors.ink}}>{langName?.native}</Text>
                <Icon name="chevron-down" size={16} color={colors.muted} />
              </Pressable>
            </View>
          </View>
          {picking === side && !locked && (
            <View style={{flexDirection:"row", flexWrap:"wrap", justifyContent:"center"}}>
              {MEETING_LANGUAGES.map(l => (
                <Pressable key={l.code} accessibilityRole="radio"
                  accessibilityState={{selected:l.code === lang[side], disabled:l.code === lang[other(side)]}}
                  disabled={l.code === lang[other(side)]}
                  onPress={() => {
                    if (lang[side] !== l.code) setLast(null);
                    setLang({...lang, [side]:l.code});
                    setPicking(null);
                  }}
                  style={{minHeight:44, justifyContent:"center", paddingHorizontal:12}}>
                  <Text style={{fontWeight:"700", color:l.code === lang[side] ? accent : colors.ink, opacity:l.code === lang[other(side)] ? .35 : 1}}>{l.native}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </ScrollView>
      </View>
    );
  };

  const pill = (label: string, on: boolean, icon: "volume-high" | "radio", onPress: () => void, disabled?: boolean) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: on, disabled }}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 12,
        minHeight: 44,
        borderRadius: 999,
        backgroundColor: on ? colors.brandSoft : "transparent",
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Icon name={icon} size={15} color={on ? colors.brand : colors.muted} />
      <Text style={{ color: on ? colors.ink : colors.muted, fontWeight: "600", fontSize: 13 }}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas, paddingTop: insets.top, paddingBottom: insets.bottom }}>
      {panel("top")}
      <View style={{ paddingVertical: 4, paddingHorizontal: 12, gap: 8, alignItems: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          <Pressable onPress={exit} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6, paddingHorizontal: 8 }}>
            <Icon name="exit-outline" size={20} color={colors.ink} />
            <Text style={{ color: colors.ink, fontWeight: "700", fontSize: 15 }}>Exit</Text>
          </Pressable>
          {pill("Voice", speak, "volume-high", () => setSpeak(!speak), auto.listening)}
          {pill("Hands-free", handsFree, "radio", () => void toggleHandsFree(!handsFree), Boolean(t.recording || t.busy))}
        </View>
        {handsFree ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, alignSelf: "stretch" }}>
            <Pressable
              onPress={() => void (auto.listening ? auto.stop() : auto.start(`${lang.bottom},${lang.top}`, speak))}
              accessibilityRole="button"
              style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: auto.listening ? colors.danger : colors.brand }}
            >
              <Icon name={auto.listening ? "stop" : "mic"} size={18} color="#fff" />
              <Text style={{ color: "#fff", fontWeight: "700" }}>{auto.listening ? "Stop" : "Start listening"}</Text>
            </Pressable>
            <View style={{ flex: 1 }}>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.subtle, overflow: "hidden" }}>
                <View style={{ height: 6, width: `${Math.max(0, Math.min(100, (auto.level + 60) * 1.7))}%`, backgroundColor: auto.hearing ? colors.danger : colors.accent }} />
              </View>
              <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }} accessibilityLiveRegion="polite">
                {!auto.listening ? "One person at a time, pause when done" : auto.busy ? "Translating…" : auto.hearing ? "Hearing someone…" : "Listening…"}
              </Text>
            </View>
          </View>
        ) : null}
        {t.error || auto.error ? <Banner tone="danger">{t.error || auto.error}</Banner> : null}
      </View>
      {panel("bottom")}
    </View>
  );
}
