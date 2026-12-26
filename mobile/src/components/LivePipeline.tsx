import { Text, View } from "react-native";

import { delayBreakdown, delayTone, liveStage, STAGES } from "../lib/pipeline";
import type { MetricsMessage } from "../lib/translatorEvents";
import { Card, Muted, colors, fonts } from "./ui";

const TONE = {
  fast: { text: "Fast", fg: colors.accent, bg: colors.accentSoft },
  ok: { text: "Normal", fg: colors.warn, bg: colors.warnSoft },
  slow: { text: "Slow", fg: colors.danger, bg: colors.dangerSoft },
} as const;

/** What is happening to the current sentence right now, and how long the last one took. */
export function LivePipeline({ states, metrics }: { states: (string | undefined)[]; metrics: MetricsMessage | undefined }) {
  const active = liveStage(...states);
  const delay = delayBreakdown(metrics);
  const tone = delay ? TONE[delayTone(delay.totalMs)] : null;

  return (
    <Card>
      <View style={{ flexDirection: "row", gap: 6 }} accessibilityLiveRegion="polite">
        {STAGES.map((s, i) => {
          const on = active === i;
          const done = active > i;
          return (
            <View
              key={s.key}
              accessibilityState={{ selected: on }}
              style={{
                flex: 1,
                paddingVertical: 8,
                paddingHorizontal: 2,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: on || done ? colors.brand : colors.line,
                backgroundColor: on ? colors.brand : done ? colors.brandSoft : "transparent",
              }}
            >
              <Text style={{ textAlign: "center", fontSize: 11, lineHeight: 14, fontFamily: fonts.sansBold, color: on ? "#fff" : done ? colors.brand : colors.muted }}>{s.label}</Text>
            </View>
          );
        })}
      </View>
      {delay && tone ? (
        <View style={{ marginTop: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Muted>Last sentence took</Muted>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ fontSize: 17, fontFamily: fonts.sansBold, color: colors.ink }}>{(delay.totalMs / 1000).toFixed(1)} s</Text>
              <Text style={{ fontSize: 11, fontFamily: fonts.sansBold, color: tone.fg, backgroundColor: tone.bg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, overflow: "hidden" }}>{tone.text}</Text>
            </View>
          </View>
          {delay.parts.length > 0 && (
            <Muted style={{ marginTop: 4, fontSize: 12 }}>{delay.parts.map((p) => `${p.label} ${(p.ms / 1000).toFixed(1)} s`).join("  ·  ")}</Muted>
          )}
        </View>
      ) : (
        <Muted style={{ marginTop: 8, fontSize: 12 }}>The delay for each sentence shows here after the first translation.</Muted>
      )}
    </Card>
  );
}
