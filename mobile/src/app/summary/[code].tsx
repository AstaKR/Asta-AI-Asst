import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { api, isMemberView } from "../../api";
import { NIGHT, Person, Wave } from "../../components/CallStage";
import { Banner, Button, Card, Muted, Screen, TILE_COLORS, colors, fonts, styles } from "../../components/ui";
import { languageName } from "../../lib/languages";
import { delayTone } from "../../lib/pipeline";
import type { Room } from "../../types";

const REASONS: Record<string, string> = {
  ended_by_participant: "Ended by a participant",
  max_call_duration: "Maximum call duration reached",
  declined: "Declined",
  not_answered: "Not answered",
  cancelled: "Cancelled before it was answered",
};

const DELAY = { fast: ["Fast", "#0f6b5c"], ok: ["Normal", "#8a4b06"], slow: ["Slow", "#a8231b"] } as const;

function StatTile({ bg, label, value }: { bg: string; label: string; value: string }) {
  return (
    <View style={{ width: "48%", backgroundColor: bg, borderRadius: 16, borderWidth: 2, borderColor: colors.ink, padding: 10 }}>
      <Text style={{ fontSize: 11, fontFamily: fonts.sansBold, color: colors.ink, opacity: 0.75, textTransform: "uppercase" }}>{label}</Text>
      <Text style={{ fontSize: 17, fontFamily: fonts.sansBold, color: colors.ink, marginTop: 2 }}>{value}</Text>
    </View>
  );
}

export default function Summary() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let tries = 0;
    const load = () =>
      api
        .room(code)
        .then((r) => {
          if (!isMemberView(r)) throw new Error("You were not part of this call.");
          setRoom(r);
          if (r.usage && !r.usage.finalized && tries++ < 3) setTimeout(load, 2000);
        })
        .catch((err) => setError(err.message));
    load();
  }, [code]);

  const usage = room?.usage;
  const e2e = usage?.latency?.end_to_audio_ms;
  const me = room?.participants.find((p) => p.is_you);
  const other = room?.participants.find((p) => !p.is_you);
  const [delayText, delayDot] = e2e ? DELAY[delayTone(e2e.p50)] : ["", ""];

  return (
    <Screen>
      <ScrollView>
        {error ? <Banner tone="danger">{error}</Banner> : null}
        {room && (
          <>
            <View style={{ backgroundColor: NIGHT.bg, borderRadius: 26, borderWidth: 2.5, borderColor: colors.ink, paddingVertical: 16, paddingHorizontal: 10, marginBottom: 14 }}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Person name={me?.display_name ?? "You"} initial={(me?.display_name ?? "Y").slice(0, 1).toUpperCase()} lang={me?.spoken_language} tint="#fbe2a0" />
                <View style={{ alignItems: "center", gap: 4 }}>
                  <Wave live={false} />
                  <Text style={{ fontFamily: fonts.displayBlack, fontSize: 22, color: NIGHT.ink }}>
                    {Math.floor(room.duration_seconds / 60)}:{String(room.duration_seconds % 60).padStart(2, "0")}
                  </Text>
                </View>
                <Person name={other?.display_name ?? "Nobody joined"} initial={(other?.display_name ?? "?").slice(0, 1).toUpperCase()} lang={other?.spoken_language} tint="#cfd6f1" />
              </View>
              <Text style={{ textAlign: "center", color: NIGHT.muted, fontSize: 13, marginTop: 12 }}>
                {room.status === "ended" ? REASONS[room.end_reason] ?? "Ended" : "Still active"}
              </Text>
            </View>

            {usage && (
              <>
                {e2e ? (
                  <View style={{ backgroundColor: colors.saffron, borderRadius: 18, borderWidth: 2.5, borderColor: colors.ink, padding: 14, marginBottom: 12 }}>
                    <Text style={{ fontSize: 11, fontFamily: fonts.sansBold, color: colors.ink, textTransform: "uppercase" }}>Typical translation delay</Text>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 2 }}>
                      <Text style={{ fontSize: 32, fontFamily: fonts.displayBlack, color: colors.ink }}>{(e2e.p50 / 1000).toFixed(1)} s</Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.surface, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, paddingHorizontal: 10, paddingVertical: 2 }}>
                        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: delayDot }} />
                        <Text style={{ fontFamily: fonts.sansBold, color: colors.ink }}>{delayText}</Text>
                      </View>
                    </View>
                    <Text style={{ color: colors.ink, marginTop: 4, fontSize: 13 }}>
                      From when you stop speaking to the first translated sound. Slowest sentence {(e2e.max / 1000).toFixed(1)} s. Lower is better.
                    </Text>
                  </View>
                ) : null}
                <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10, marginBottom: 12 }}>
                  <StatTile bg={TILE_COLORS.blush} label="Speech recognised" value={`${Math.round(usage.stt_seconds)} s`} />
                  <StatTile bg={TILE_COLORS.butter} label="Translated" value={`${usage.translate_chars} chars`} />
                  <StatTile bg={TILE_COLORS.mist} label="Spoken" value={`${usage.tts_chars} chars`} />
                  <StatTile bg={colors.surface} label="Sentences" value={`${usage.utterances}`} />
                </View>
              </>
            )}
            <Card>
              <Text style={styles.label}>Who spoke what</Text>
              <Muted>{room.participants.map((p) => `${p.display_name}${p.is_you ? " (you)" : ""} — speaks ${languageName(p.spoken_language)}, hears ${languageName(p.listen_language)}`).join("\n")}</Muted>
            </Card>
          </>
        )}
        <Button label="Back to home" onPress={() => router.replace("/home")} />
      </ScrollView>
    </Screen>
  );
}
