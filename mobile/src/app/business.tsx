import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, Text, View } from "react-native";

import { ApiError, businessApi } from "../api";
import { Banner, Button, Card, Field, Muted, Screen, colors, styles } from "../components/ui";
import { getApiUrl } from "../config";
import { minutesBar, statusNote } from "../lib/business";
import { downloadAndShare } from "../lib/download";
import type { BusinessInfo, BusinessUsage, BuyablePlan } from "../types";

const LANGS = [["ta", "Tamil"], ["hi", "Hindi"], ["en", "English"]] as const;
const TONE = { ok: colors.brand, soft: colors.warn, hard: colors.danger } as const;

/** Shop counters: the trial or plan, the paired tablets, the staff PIN and the last 30 days. */
export default function Business() {
  const [biz, setBiz] = useState<BusinessInfo | null>(); // undefined = loading, null = none yet
  const [usage, setUsage] = useState<BusinessUsage | null>(null);
  const [plans, setPlans] = useState<BuyablePlan[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [name, setName] = useState("");
  const [tablet, setTablet] = useState("");
  const [lang, setLang] = useState("ta");
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null);
  const [pin, setPin] = useState("");
  const [pinSaved, setPinSaved] = useState(false);

  const load = useCallback(async () => {
    try {
      setBiz(await businessApi.me());
      const [u, p] = await Promise.all([businessApi.usage(), businessApi.plans()]);
      setUsage(u);
      setPlans(p);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setBiz(null);
      else setError(err instanceof ApiError ? err.message : "Could not load your business.");
    }
  }, []);
  useFocusEffect(useCallback(() => void load(), [load]));

  async function run(id: string, fn: () => Promise<void>) {
    setBusy(id);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Something went wrong.");
    } finally {
      setBusy("");
    }
  }

  const owner = biz?.role === "owner";
  const bar = biz ? minutesBar(biz.minutes_used, biz.minutes_cap) : null;
  const online = new Set(usage?.devices.filter((d) => d.online).map((d) => d.id));

  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
        <Muted style={{ marginBottom: 14 }}>Pair a shared tablet at your counter so staff and customers can talk in Tamil, Hindi and English.</Muted>
        {error ? <Banner tone="danger">{error}</Banner> : null}
        {biz === undefined && (error ? <Button label="Try again" variant="secondary" onPress={() => void run("load", load)} /> : <Muted>Loading…</Muted>)}

        {biz === null ? (
          <Card>
            <Text style={styles.label}>Set up your business</Text>
            <Field label="Business name" placeholder="Sri Clinic" value={name} onChangeText={setName} maxLength={120} />
            <Button label="Start 14-day trial" busy={busy === "create"} disabled={!name.trim()} onPress={() => void run("create", async () => { await businessApi.create(name.trim()); await load(); })} />
          </Card>
        ) : null}

        {biz && bar ? (
          <Card>
            <Text style={{ fontSize: 20, fontWeight: "800", color: colors.ink }}>{biz.name}</Text>
            <Muted>{biz.plan?.name ?? "No plan"}</Muted>
            <Text style={{ marginTop: 8, fontWeight: "600", color: biz.status === "grace" || biz.status === "locked" ? colors.danger : colors.ink }}>{statusNote(biz)}</Text>
            <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 14 }}>
              <Muted>Minutes this month</Muted>
              <Muted>{biz.minutes_used} / {biz.minutes_cap}</Muted>
            </View>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.subtle, marginTop: 6, overflow: "hidden" }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.min(100, bar.percent) }}>
              <View style={{ height: 8, width: `${Math.min(100, bar.percent)}%`, backgroundColor: TONE[bar.tone] }} />
            </View>
            {bar.tone === "soft" ? <Muted style={{ marginTop: 6 }}>You have used this month’s minutes. Counters keep working until 150%.</Muted> : null}
            {bar.tone === "hard" ? <Text style={{ marginTop: 6, color: colors.danger }}>Counters have stopped for this month. Upgrade to continue.</Text> : null}
            {owner && plans.length === 0 && (biz.status === "locked" || biz.status === "grace") ? <Muted style={{ marginTop: 10 }}>Online payment is not set up yet. Ask your administrator to switch on a paid plan.</Muted> : null}
            {owner ? plans.map((p) => (
              <View key={p.code} style={{ marginTop: 14 }}>
                <Muted style={{ marginBottom: 6 }}>{p.counter_monthly_minutes} min · {p.counter_devices} tablets · renews each month</Muted>
                <Button label={`${p.name} · ₹${p.price_inr_month}/month`} busy={busy === p.code} disabled={Boolean(busy)} onPress={() => void run(p.code, async () => { await Linking.openURL((await businessApi.subscribe(p.code)).short_url); })} />
              </View>
            )) : null}
          </Card>
        ) : null}

        {biz ? (
          <Card>
            <Text style={styles.label}>Tablets</Text>
            {biz.devices.length === 0 ? <Muted>No tablet is paired yet.</Muted> : null}
            {biz.devices.map((d) => (
              <View key={d.id} style={{ flexDirection: "row", alignItems: "center", minHeight: 48, gap: 10 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: online.has(d.id) ? colors.accent : colors.line }} />
                <Text style={{ flex: 1, color: colors.ink }}>{d.name} <Text style={{ color: colors.muted }}>{online.has(d.id) ? "online" : "offline"}</Text></Text>
                {owner ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${d.name}`} disabled={Boolean(busy)} style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8 }}
                    onPress={() => Alert.alert(`Remove ${d.name}?`, "The tablet stops working until you pair it again.", [
                      { text: "Cancel", style: "cancel" },
                      { text: "Remove", style: "destructive", onPress: () => void run("remove", async () => { await businessApi.revokeDevice(d.id); await load(); }) },
                    ])}>
                    <Text style={{ color: colors.danger, fontWeight: "600" }}>Remove</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
            {owner ? (
              <View style={{ marginTop: 14 }}>
                <Field label="New tablet name" placeholder="Front desk" value={tablet} onChangeText={setTablet} maxLength={80} />
                <Text style={styles.label}>Staff language</Text>
                <View style={{ flexDirection: "row", gap: 8, marginBottom: 14 }}>
                  {LANGS.map(([key, label]) => (
                    <Pressable key={key} accessibilityRole="radio" accessibilityState={{ selected: lang === key }} onPress={() => setLang(key)}
                      style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 14, borderRadius: 22, backgroundColor: lang === key ? colors.brand : colors.subtle }}>
                      <Text style={{ fontWeight: "600", color: lang === key ? "#fff" : colors.ink }}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
                <Button label="Get pairing code" busy={busy === "pair"} disabled={!tablet.trim()} onPress={() => void run("pair", async () => { setCode(await businessApi.pairingCode(tablet.trim(), lang)); setTablet(""); })} />
              </View>
            ) : null}
            {code ? (
              <View accessibilityLiveRegion="polite" style={{ marginTop: 14, padding: 14, borderRadius: 14, backgroundColor: colors.brandSoft, alignItems: "center" }}>
                <Text style={{ color: colors.ink, textAlign: "center" }}>On the tablet, open {getApiUrl()}/counter and type:</Text>
                <Text selectable style={{ fontSize: 34, fontWeight: "800", letterSpacing: 6, color: colors.ink, marginVertical: 6 }}>{code.code}</Text>
                <Muted>Works once, until {new Date(code.expires_at).toLocaleTimeString()}.</Muted>
              </View>
            ) : null}
          </Card>
        ) : null}

        {owner ? (
          <Card>
            <Text style={styles.label}>Staff PIN</Text>
            <Muted style={{ marginBottom: 10 }}>Staff type this on the tablet to open its settings.</Muted>
            <Field label="New PIN (4 to 6 digits)" keyboardType="number-pad" secureTextEntry value={pin} maxLength={6} onChangeText={(v) => { setPin(v.replace(/\D/g, "")); setPinSaved(false); }} />
            <Button label="Save PIN" busy={busy === "pin"} disabled={pin.length < 4} onPress={() => void run("pin", async () => { await businessApi.setPin(pin); setPin(""); setPinSaved(true); })} />
            {pinSaved ? <Text accessibilityLiveRegion="polite" style={{ marginTop: 8, color: colors.accent }}>PIN saved.</Text> : null}
          </Card>
        ) : null}

        {usage ? (
          <Card>
            <Text style={styles.label}>Last 30 days</Text>
            {usage.days.length === 0 ? <Muted>No conversations yet.</Muted> : usage.days.map((d) => (
              <View key={d.date} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 6 }}>
                <Text style={{ color: colors.ink }}>{d.date}</Text>
                <Muted>{d.minutes} min · {d.conversations} talks</Muted>
              </View>
            ))}
            {usage.languages.length ? <Muted style={{ marginTop: 8 }}>{usage.languages.map((l) => `${l.pair} (${l.count})`).join(", ")}</Muted> : null}
            {usage.days.length ? <Button label="Share as CSV" variant="secondary" busy={busy === "csv"} style={{ marginTop: 12 }} onPress={() => void run("csv", () => downloadAndShare(`${getApiUrl()}/api/business/usage.csv`, "usage.csv", "text/csv"))} /> : null}
          </Card>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
