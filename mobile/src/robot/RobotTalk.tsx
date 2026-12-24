import { Pressable, Text, View } from "react-native";

import { Banner, Icon, Muted, colors, fonts } from "../components/ui";
import { NATIVE_NAMES } from "../lib/languages";
import type { RobotMood } from "../scene/Scene3D";
import { useRobot } from "./RobotProvider";

export const MOOD_TEXT: Record<RobotMood, string> = {
  idle: "Tap and tell me what to do",
  listening: "Listening… tap when you finish",
  thinking: "Thinking…",
  talking: "Speaking…",
  happy: "On it!",
};

/** What was heard, what the robot answered, and the people to choose from when a name matches several. */
export function RobotTalk() {
  const { heard, said, choices, error, choose } = useRobot();
  return (
    <View style={{ gap: 8 }} accessibilityLiveRegion="polite">
      {heard ? <Muted style={{ fontSize: 13 }}>“{heard}”</Muted> : null}
      {said ? <Text style={{ fontFamily: fonts.sansBold, fontSize: 16, lineHeight: 23, color: colors.ink }}>{said}</Text> : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {choices.map((c) => (
        <Pressable
          key={c.contact?.id ?? c.to}
          onPress={() => choose(c)}
          accessibilityRole="button"
          style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, paddingHorizontal: 14, borderWidth: 2, borderColor: colors.ink, borderRadius: 999, backgroundColor: colors.saffron }}
        >
          <Icon name={c.video ? "videocam" : "call"} size={18} />
          <Text numberOfLines={1} style={{ flex: 1, fontFamily: fonts.sansBold, color: colors.ink }}>
            {c.contact?.name ?? c.to}
          </Text>
          <Text style={{ fontSize: 12, fontFamily: fonts.sans, color: colors.ink }}>
            {NATIVE_NAMES[c.spoken_language]} → {NATIVE_NAMES[c.listen_language]}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** The robot's face without 3D, for phones that cannot draw it. */
export function FlatRobot({ size }: { size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2.5, borderColor: colors.ink, backgroundColor: colors.saffron, alignItems: "center", justifyContent: "center" }}>
      <Icon name="happy" size={size * 0.62} />
    </View>
  );
}
