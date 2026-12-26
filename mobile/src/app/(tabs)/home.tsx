import { Redirect, router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";

import { ApiError, api, phoneApi, type LanguageSelection } from "../../api";
import { useAuth } from "../../auth";
import { AstaBot } from "../../components/AstaBot";
import { IncomingCalls } from "../../components/IncomingCalls";
import { LanguagePicker } from "../../components/LanguagePicker";
import { Banner, Button, Field, ListItem, Muted, Icon, Screen, SectionHeader, colors, fonts } from "../../components/ui";
import { languageName } from "../../lib/languages";
import type { Room } from "../../types";

export default function Home() {
  const { user, updatePreferences } = useAuth();
  const prefs = user?.preferences;
  const defaults: LanguageSelection = {
    spoken_language: prefs?.spoken_language ?? "ta-IN",
    listen_language: prefs?.listen_language ?? "ta-IN",
    voice: prefs?.voice ?? "",
  };
  const [override, setOverride] = useState<{source: typeof prefs; value: LanguageSelection}>();
  const sel = override && override.source === prefs ? override.value : defaults;
  const [languagesOpen, setLanguagesOpen] = useState(false);
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");
  const [rooms, setRooms] = useState<Room[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [phoneEnabled, setPhoneEnabled] = useState(false);

  useFocusEffect(
    useCallback(() => {
      api.rooms().then(setRooms).catch(() => undefined);
      phoneApi.config().then((c) => setPhoneEnabled(c.enabled)).catch(() => undefined);
    }, []),
  );

  if (!user) return <Redirect href="/login" />;

  async function start(video = false) {
    setBusy(true);
    setError("");
    try {
      const room = await api.createRoom(sel, video);
      void updatePreferences({ spoken_language: sel.spoken_language, listen_language: sel.listen_language }).catch(() => undefined);
      router.push(`/call/${room.code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the call");
    } finally {
      setBusy(false);
    }
  }

  async function join() {
    const clean = code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (!clean) return;
    setBusy(true);
    setError("");
    try {
      await api.joinRoom(clean, sel);
      router.push(`/call/${clean}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not join the call");
    } finally {
      setBusy(false);
    }
  }

  const name = user.preferences.display_name || user.username;
  const greeting = sel.spoken_language === "ta-IN" ? "வணக்கம்" : sel.spoken_language === "hi-IN" ? "नमस्ते" : "Hello";
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Open Asta assistant" onPress={() => router.push("/assistant" as never)}
          style={{ flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 20 }}>
          <AstaBot />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 24, fontFamily: fonts.display, color: colors.ink }}>{greeting}{name ? `, ${name.split(" ")[0]}` : ""}</Text>
            <Muted>Open Asta assistant</Muted>
          </View>
          <Icon name="arrow-forward" color={colors.brand} />
        </Pressable>
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <IncomingCalls phoneEnabled={phoneEnabled} />

        <View style={{marginBottom:20}}>
          <View style={{ flexDirection: "row", padding: 4, backgroundColor: colors.subtle, borderRadius: 14, marginBottom: 18 }}>
            {["New call", "Join with code"].map((label, index) => {
              const active = joining === (index === 1);
              return (
                <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected: active }}
                  disabled={busy} onPress={() => { setJoining(index === 1); setError(""); }}
                  style={{ flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 11, backgroundColor: active ? colors.surface : "transparent" }}>
                  <Text style={{ fontFamily: fonts.sansBold, color: active ? colors.brand : colors.muted }}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{expanded:languagesOpen}} disabled={busy}
            onPress={() => setLanguagesOpen(!languagesOpen)}
            style={{flexDirection:"row",alignItems:"center",minHeight:48,gap:8}}>
            <Icon name="language" color={colors.brand} size={22} />
            <Text style={{flex:1,color:colors.ink,fontFamily:fonts.sansBold}}>
              {languageName(sel.spoken_language)}{sel.listen_language !== sel.spoken_language ? " → " + languageName(sel.listen_language) : ""}
            </Text>
            <Text style={{color:colors.brand}}>{languagesOpen ? "Done" : "Change language"}</Text>
            <Icon name={languagesOpen ? "chevron-up" : "chevron-down"} color={colors.brand} size={16} />
          </Pressable>
          {languagesOpen && <LanguagePicker value={sel} onChange={value => { setOverride({source:prefs, value}); setLanguagesOpen(false); }} />}
          {!joining ? (
            <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
              <Button label="Voice call" icon="call" onPress={() => void start()} busy={busy} style={{ flex: 1 }} />
              <Button label="Video call" icon="videocam" variant="secondary" onPress={() => void start(true)} disabled={busy} style={{ flex: 1 }} />
            </View>
          ) : (
            <View style={{ marginTop: 14 }}>
              <Field
                label="Join with an invite code"
                placeholder="ABCD2345"
                autoCapitalize="characters"
                value={code}
                onChangeText={setCode}
                maxLength={12}
                style={{ letterSpacing: 3, fontFamily: fonts.sansBold }}
              />
              <Button label="Join call" icon="enter-outline" onPress={join} disabled={!/[a-z0-9]/i.test(code)} busy={busy} />
            </View>
          )}
        </View>

        <View style={{ flexDirection: "row", marginBottom: 14 }}>
          {([
            ["keypad", "Dial", "/dial", "#e1e8ff", "#364dc6"], ["people", "Face to face", "/face", "#ffe4d3", "#ae4623"],
            ["language", "Translate", "/translate", "#cdf3ea", "#126557"], ["camera", "Photo", "/photo", "#ede4ff", "#6a38b0"],
          ] as const).map(([icon, label, path, fill, ink]) => (
            <Pressable key={path} accessibilityRole="button" onPress={() => router.push(path)}
              style={{ flex: 1, alignItems: "center", gap: 7, paddingVertical: 8 }}>
              <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: fill }}>
                <Icon name={icon} size={22} color={ink} />
              </View>
              <Text style={{ fontSize: 13, textAlign:"center", color: colors.ink, fontFamily: fonts.sansBold }}>{label}</Text>
            </Pressable>
          ))}
        </View>


        {rooms.length > 0 && (
          <>
            <SectionHeader>Recent calls</SectionHeader>
            <View style={{ paddingVertical: 4 }}>
              {rooms.slice(0, 8).map((room, i, list) => {
                const other = room.participants.find((p) => !p.is_you);
                const ended = room.status === "ended";
                return (
                  <ListItem
                    key={room.code}
                    icon={room.phone ? "call" : room.video_enabled ? "videocam" : "person"}
                    tone={ended ? "muted" : "accent"}
                    title={room.phone?.remote_number || (other ? other.display_name : "Waiting for someone")}
                    subtitle={`${new Date(room.created_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · ${room.participants
                      .map((p) => languageName(p.spoken_language))
                      .join(" ↔ ")}`}
                    trailing={ended ? "Summary" : "Rejoin"}
                    onPress={() => router.push(ended ? `/summary/${room.code}` : `/call/${room.code}`)}
                    last={i === list.length - 1}
                  />
                );
              })}
            </View>
          </>
        )}
        {user.phone_verification_enabled && !user.phone_number && <ListItem icon="call-outline" title="Verify your mobile number" subtitle="Let friends find you by number" onPress={() => router.push("/settings")} />}
        <ListItem icon="help-circle-outline" title="How it works" onPress={() => router.push("/how-it-works" as never)} />
      </ScrollView>
    </Screen>
  );
}
