import { useEffect, useState } from "react";
import { Animated, Easing, Text, View } from "react-native";

import { NATIVE_NAMES, languageName } from "../lib/languages";
import { Icon, colors, fonts } from "./ui";

export const NIGHT = { bg: "#0d1838", panel: "#17244d", line: "rgba(244,239,228,0.28)", ink: "#f4efe4", muted: "#aab6d8", mine: "#cfe3fb", mineInk: "#10213f", theirs: "#fdf1d3", theirsInk: "#2a2012" };
const BARS = 9;

/** Nine bars: still when quiet, dancing while someone speaks or a translation plays. */
export function Wave({ live }: { live: boolean }) {
  const [values] = useState(() => Array.from({ length: BARS }, () => new Animated.Value(0.3)));
  useEffect(() => {
    if (!live) {
      values.forEach((v) => v.setValue(0.3));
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
  }, [live, values]);

  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, height: 52, width: 84 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {values.map((v, i) => (
        <Animated.View key={i} style={{ width: 5, height: 46, borderRadius: 3, backgroundColor: colors.saffron, transform: [{ scaleY: v }] }} />
      ))}
    </View>
  );
}

export function Person({ name, initial, lang, muted, tint }: { name: string; initial: string; lang?: string; muted?: boolean; tint: string }) {
  return (
    <View style={{ flex: 1, alignItems: "center", gap: 6 }}>
      <View>
        <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: tint, borderWidth: 3, borderColor: NIGHT.line, alignItems: "center", justifyContent: "center" }}>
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
        <Text style={{ fontSize: 13, color: NIGHT.muted, borderWidth: 1.5, borderColor: NIGHT.line, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 1 }}>{NATIVE_NAMES[lang] ?? languageName(lang)}</Text>
      ) : null}
    </View>
  );
}

/** The two callers facing each other on a deep-blue panel, with a sound wave between them. */
export function CallStage(props: { meName: string; meInitial: string; meLang?: string; meMuted: boolean; otherName: string; otherInitial: string; otherLang?: string; live: boolean; clock: string }) {
  return (
    <View style={{ backgroundColor: NIGHT.bg, borderRadius: 26, borderWidth: 2.5, borderColor: colors.ink, paddingVertical: 16, paddingHorizontal: 10, marginBottom: 14 }} accessibilityLabel={`Call with ${props.otherName}, ${props.clock}`}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginBottom: 12 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: "#5fd3b5" }} />
        <Text style={{ fontFamily: fonts.sansBold, color: NIGHT.ink, fontSize: 15 }}>{props.clock}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Person name={props.meName} initial={props.meInitial} lang={props.meLang} muted={props.meMuted} tint="#fbe2a0" />
        <Wave live={props.live} />
        <Person name={props.otherName} initial={props.otherInitial} lang={props.otherLang} tint="#cfd6f1" />
      </View>
    </View>
  );
}
