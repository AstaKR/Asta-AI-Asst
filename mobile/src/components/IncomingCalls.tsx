import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Text, Vibration, View } from "react-native";

import { ApiError, api, directApi, phoneApi, type LanguageSelection } from "../api";
import { useAuth } from "../auth";
import { NATIVE_NAMES } from "../lib/languages";
import type { DirectCall, PhoneCall } from "../types";
import { LanguagePair, OriginalVoicePicker, useOriginalVoice } from "./CallOptions";
import { Avatar, Banner, Button, Muted, colors, styles, Icon } from "./ui";

const POLL_MS = 3000;

type Ringing = { kind: "phone"; call: PhoneCall } | { kind: "app"; call: DirectCall };

/**
 * Ringing incoming calls: app-to-app calls from other users, and (when telephony is on) normal phone
 * calls bridged by LiveKit SIP. Polls while the screen is focused; ringing in the background needs
 * push notifications, which are a later step.
 */
export function IncomingCalls({ phoneEnabled }: { phoneEnabled: boolean }) {
  const { user, updatePreferences } = useAuth();
  const [volume, setVolume] = useOriginalVoice();
  const [choice, setChoice] = useState<LanguageSelection | null>(null); // null = my saved languages
  const [ringing, setRinging] = useState<Ringing[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useFocusEffect(
    useCallback(() => {
      if (pending) return;
      let alive = true;
      let wasRinging = false;
      const tick = async () => {
        const [app, phone] = await Promise.all([
          directApi.incoming().catch(() => [] as DirectCall[]),
          phoneEnabled ? phoneApi.incoming().catch(() => [] as PhoneCall[]) : Promise.resolve([] as PhoneCall[]),
        ]);
        if (!alive) return;
        const next: Ringing[] = [...app.map((call) => ({ kind: "app" as const, call })), ...phone.map((call) => ({ kind: "phone" as const, call }))];
        if (next.length && !wasRinging) Vibration.vibrate([0, 400, 300, 400]);
        wasRinging = next.length > 0;
        setRinging(next);
      };
      void tick();
      const id = setInterval(() => void tick(), POLL_MS);
      return () => {
        alive = false;
        clearInterval(id);
        Vibration.cancel();
      };
    }, [phoneEnabled, pending]),
  );

  const mine: LanguageSelection = choice ?? {
    spoken_language: user?.preferences.spoken_language ?? "ta-IN",
    listen_language: user?.preferences.listen_language ?? "ta-IN",
  };

  async function answer(r: Ringing) {
    setPending(true);
    setError("");
    try {
      if (r.kind === "app") {
        await directApi.answer(r.call.id, mine);
      } else {
        await phoneApi.answer(r.call.id);
        // The server put me in this room when it started ringing, with my saved languages.
        if (choice) await api.changeLanguages(r.call.room_code, mine).catch(() => undefined);
      }
      if (choice) void updatePreferences(mine).catch(() => undefined); // start from these next time
      setChoice(null);
      setRinging((list) => list.filter((x) => x.call.id !== r.call.id));
      router.push(`/call/${r.call.room_code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not answer");
    } finally {
      setPending(false);
    }
  }

  async function decline(r: Ringing) {
    setPending(true);
    setError("");
    try {
      await (r.kind === "app" ? directApi.decline(r.call.id) : phoneApi.decline(r.call.id));
      setRinging(list => list.filter(x => x.call.id !== r.call.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not decline. Try again.");
    } finally {
      setPending(false);
    }
  }

  if (!ringing.length && !error) return null;
  return (
    <View>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {ringing.map((r) => (
        <View key={r.call.id} accessibilityLiveRegion="polite" style={{alignItems:"center",paddingVertical:22,marginBottom:14,borderBottomWidth:1,borderColor:colors.line}}>
          <View style={{borderRadius:48,backgroundColor:colors.accentSoft,padding:9,marginBottom:12}}>
            <Avatar name={r.kind === "app" ? r.call.other_name : r.call.remote_number || "?"} size={64}/>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 }}>
            <Icon name={r.kind === "app" && r.call.video ? "videocam" : "call"} size={18} color={colors.accent} />
            <Text style={[styles.label, { color: colors.accent, marginBottom: 0 }]}>
              Incoming {r.kind === "app" && r.call.video ? "video " : ""}call
            </Text>
          </View>
          {r.kind === "app" ? (
            <>
              <Text style={{ fontSize: 22, fontWeight: "700", color: colors.ink }}>{r.call.other_name}</Text>
              <Muted>
                @{r.call.other_username}
                {r.call.other_language ? ` · speaks ${NATIVE_NAMES[r.call.other_language] ?? r.call.other_language}` : ""}
              </Muted>
            </>
          ) : (
            <>
              <Text style={{ fontSize: 22, fontWeight: "700", color: colors.ink }}>{r.call.remote_number || "Unknown number"}</Text>
              <Muted>{r.call.line_number ? `To ${r.call.line_number} · ` : ""}translated by AI when you answer</Muted>
            </>
          )}
          <View style={{ marginTop: 12, gap: 8, alignSelf: "stretch" }}>
            <LanguagePair value={mine} onChange={setChoice} />
            {r.kind === "app" && r.call.other_language && r.call.other_language === mine.listen_language ? (
              <Muted style={{ fontSize: 12, textAlign: "center" }}>They already speak {NATIVE_NAMES[mine.listen_language] ?? mine.listen_language}, so you hear their own voice without translation.</Muted>
            ) : null}
            <OriginalVoicePicker value={volume} onChange={setVolume} />
          </View>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 16, alignSelf:"stretch" }}>
            <Button disabled={pending} label="Decline" icon="close" variant="danger" onPress={() => void decline(r)} style={{ flex: 1 }} />
            <Button disabled={pending} label="Answer" icon={r.kind === "app" && r.call.video ? "videocam" : "call"} onPress={() => void answer(r)} style={{ flex: 1 }} />
          </View>
        </View>
      ))}
    </View>
  );
}
