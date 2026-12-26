import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Linking, Text, View } from "react-native";

import { planApi } from "../api";
import { carryOver, paidPlans, planEnd, planPoints, whyNotBuyable } from "../lib/plans";
import type { MyPlan } from "../types";
import { Button, Card, Chip, Muted, colors, styles } from "./ui";

function Meter({ label, used, limit, unit }: { label: string; used: number; limit: number; unit: string }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  const state = pct >= 100 ? "Limit reached" : pct >= 80 ? "Almost used" : "";
  const bar = pct >= 100 ? colors.danger : pct >= 80 ? colors.warn : colors.brand;
  return (
    <View style={{ marginTop: 12 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ fontSize: 14, fontWeight: "600", color: colors.ink }}>{label}</Text>
        <Muted style={{ fontSize: 13 }}>
          {Math.round(used * 10) / 10} / {limit} {unit}
        </Muted>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.subtle, marginTop: 6, overflow: "hidden" }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}>
        <View style={{ height: 6, width: `${pct}%`, backgroundColor: bar }} />
      </View>
      {state ? <Text style={{ fontSize: 12, color: bar, marginTop: 3 }}>{state}</Text> : null}
    </View>
  );
}

/** The user's plan, today's usage against it, and 30 days of a bigger one, paid on Razorpay's page in the browser. */
export function PlanCard() {
  const [data, setData] = useState<MyPlan | null>(null);
  const [buying, setBuying] = useState("");
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const paying = useRef(false);
  useFocusEffect(
    useCallback(() => {
      planApi.mine().then(setData).catch(() => undefined);
    }, []),
  );
  // Back from the browser: the server asks Razorpay whether the payment came in.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active" || !paying.current) return;
      planApi
        .check()
        .then((res) => {
          setData(res);
          if (res.paid) paying.current = false;
          setMessage(
            res.paid
              ? { text: `Payment received. Your plan is ${res.plan?.name}.`, ok: true }
              : { text: "No payment received yet. If you paid, your plan starts by itself as soon as Razorpay confirms it.", ok: false },
          );
        })
        .catch(() => setMessage({ text: "Could not check the payment. If you paid, your plan starts by itself.", ok: false }));
    });
    return () => sub.remove();
  }, []);

  async function buy(code: string) {
    setBuying(code);
    setMessage(null);
    try {
      const { url } = await planApi.checkout(code);
      paying.current = true;
      await Linking.openURL(url);
    } catch (err) {
      paying.current = false;
      setMessage({ text: err instanceof Error ? err.message : "Could not open the payment page", ok: false });
    } finally {
      setBuying("");
    }
  }

  if (!data?.plan) return null;
  const { plan, usage } = data;
  const end = planEnd(data);
  const offers = paidPlans(data);
  const blocked = whyNotBuyable(data);
  return (
    <Card>
      <Text style={styles.eyebrow}>Your plan</Text>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ fontSize: 20, fontWeight: "800", color: colors.ink }}>
          {plan.name} <Text style={{ fontSize: 14, fontWeight: "500", color: colors.muted }}>₹{plan.price_inr_month}/month</Text>
        </Text>
        {data.unlimited ? <Chip label="Admin · no limits" tone="brand" /> : null}
      </View>
      {end ? <Text style={{ fontSize: 14, fontWeight: "600", color: end.soon ? colors.warn : colors.ink, marginTop: 4 }}>{end.text}</Text> : null}
      <Meter label="Call minutes today" used={usage.call_minutes_today} limit={plan.daily_call_minutes} unit="min" />
      <Meter label="Assistant today" used={usage.assistant_requests_today} limit={plan.daily_assistant_requests} unit="" />
      <Meter label="Meetings this month" used={usage.meeting_minutes_this_month} limit={plan.monthly_meeting_minutes} unit="min" />
      {plan.phone_calls ? <Meter label="Phone calls today" used={usage.phone_calls_today} limit={plan.daily_phone_calls} unit="" /> : null}
      {offers.length > 0 ? (
        <View style={{ marginTop: 20, gap: 12 }}>
          <View>
            <Text style={{ fontSize: 16, fontWeight: "700", color: colors.ink }}>{data.expires_at ? "Renew or change plan" : "Upgrade"}</Text>
            <Muted style={{ fontSize: 13 }}>One payment gives {data.plan_days ?? 30} days. Nothing is charged again by itself.</Muted>
          </View>
          {blocked ? <Text style={{ fontSize: 13, color: colors.warn }}>{blocked.needsKeys ? `${blocked.text} Add them on the website under Admin, API keys.` : blocked.text}</Text> : null}
          {data.payments_test ? <Text style={{ fontSize: 13, color: colors.warn }}>Test mode: no real money moves. On the live site only administrators see this.</Text> : null}
          {offers.map((p) => (
            <View key={p.code} style={{ borderWidth: 1, borderColor: p.code === plan.code ? colors.brand : colors.line, borderRadius: 14, padding: 14, gap: 8 }}>
              <Text style={{ fontSize: 16, fontWeight: "700", color: colors.ink }}>
                {p.name} · ₹{p.price_inr_month} <Text style={{ fontSize: 13, fontWeight: "500", color: colors.muted }}>for {data.plan_days ?? 30} days</Text>
              </Text>
              {planPoints(p).map((t) => (
                <Muted key={t} style={{ fontSize: 13 }}>
                  {t}
                </Muted>
              ))}
              <Button
                label={p.code === plan.code ? `Add ${data.plan_days ?? 30} days` : `Get ${p.name}`}
                variant={p.code === plan.code ? "secondary" : "primary"}
                busy={buying === p.code}
                disabled={Boolean(buying || blocked)}
                onPress={() => void buy(p.code)}
              />
              {!blocked && carryOver(data, p) ? <Muted style={{ fontSize: 12 }}>{carryOver(data, p)}</Muted> : null}
            </View>
          ))}
          <Muted style={{ fontSize: 12 }}>You pay on Razorpay&apos;s own page by UPI, card or net banking.</Muted>
        </View>
      ) : null}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={{ fontSize: 14, color: message.ok ? colors.accent : colors.warn, marginTop: 12 }}>
          {message.text}
        </Text>
      ) : null}
    </Card>
  );
}
