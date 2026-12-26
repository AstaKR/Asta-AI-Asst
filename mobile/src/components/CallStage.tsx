import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Text, View } from "react-native";

import { NATIVE_NAMES, languageName } from "../lib/languages";
import { Icon, fonts } from "./ui";

export const NIGHT = { bg: "#0c1323", panel: "#192339", line: "#34445e", ink: "#f6f8ff", muted: "#bac5de", mine: "#c5cbff", mineInk: "#10213f", theirs: "#2a3852", theirsInk: "#f4f7ff" };
const BARS = 9;

/** Nine bars: still when quiet, dancing while someone speaks or a translation plays. */
export function Wave({ live }: { live: boolean }) {
  const [values] = useState(() => Array.from({ length: BARS }, () => new Animated.Value(0.3)));
  // People who turned on "reduce motion" get still bars: taller while someone speaks, no dancing.
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!live || reduceMotion) {
      values.forEach((v) => v.setValue(live ? 0.7 : 0.3));
      return;
    }
    const loops = values.map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 90),
          Animated.timing(v, { toValue: 1, duration: 450, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(v, { toValue: 0.3, duration: 450, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [live, reduceMotion, values]);

  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, height: 52, width: 84 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {values.map((v, i) => (
        <Animated.View key={i} style={{ width: 5, height: 46, borderRadius: 3, backgroundColor: i < 4 ? "#b0adff" : "#7edac9", transform: [{ scaleY: v }] }} />
      ))}
    </View>
  );
}

export function Person({ name, initial, lang, muted, tint, speaking }: { speaking?: boolean; name: string; initial: string; lang?: string; muted?: boolean; tint: string }) {
  return (
    <View style={{ flex: 1, alignItems: "center", gap: 6 }}>
      <View>
        <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: tint, borderWidth: 3, borderColor: speaking ? "#42d9ad" : NIGHT.line, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontFamily: fonts.displayBlack, fontSize: 32, color: "#1c1712" }}>{initial}</Text>
        </View>
        {muted ? (
          <View style={{ position: "absolute", right: -4, bottom: -2, width: 26, height: 26, borderRadius: 13, backgroundColor: "#b3301c", borderWidth: 2, borderColor: NIGHT.line, alignItems: "center", justifyContent: "center" }}>
            <Icon name="mic-off" size={14} color="#fff" />
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} style={{ fontFamily: fonts.sansBold, fontSize: 15, color: NIGHT.ink, maxWidth: 110 }}>
        {name}
      </Text>
      {lang ? (
        <Text style={{ fontSize: 13, color: NIGHT.muted, paddingHorizontal: 10, paddingVertical: 1 }}>{NATIVE_NAMES[lang] ?? languageName(lang)}</Text>
      ) : null}
    </View>
  );
}

/** The two callers facing each other on a deep-blue panel, with a sound wave between them. */
export function CallStage(props: { meSpeaking: boolean; otherSpeaking: boolean; meName: string; meInitial: string; meLang?: string; meMuted: boolean; otherName: string; otherInitial: string; otherLang?: string; live: boolean; clock: string }) {
  return (
    <View style={{ width:"100%", paddingVertical: 8, paddingHorizontal: 6 }} accessibilityLabel={`Call with ${props.otherName}, ${props.clock}`}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Person name={props.meName} initial={props.meInitial} lang={props.meLang} muted={props.meMuted} tint="#cdcaff" speaking={props.meSpeaking} />
        <Wave live={props.live || props.meSpeaking || props.otherSpeaking} />
        <Person name={props.otherName} initial={props.otherInitial} lang={props.otherLang} tint="#a8f0dd" speaking={props.otherSpeaking} />
      </View>
    </View>
  );
}
