import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { ApiError, planApi } from "../api";
import { carryOver, paidPlans, planEnd, planPoints, whyNotBuyable } from "../lib/plans";
import type { MyPlan } from "../types";
import { Meter } from "./admin/Stats";
import { CheckIcon } from "./Icons";
import { ErrorBanner } from "./Layout";

/** The user's plan, today's usage against it, and 30 days of a bigger one through Razorpay. */
export function PlanCard() {
  const [data, setData] = useState<MyPlan | null>(null);
  const [buying, setBuying] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    planApi.mine().then(setData).catch(() => undefined);
    // Coming back from the payment page with the Back button restores this page as it was left.
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      setBuying("");
      planApi.check().then(setData).catch(() => undefined);
    };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  if (!data?.plan) return null;
  const { plan, usage } = data;
  const end = planEnd(data);
  const offers = paidPlans(data);
  const blocked = whyNotBuyable(data);

  async function buy(code: string) {
    setBuying(code);
    setError("");
    try {
      window.location.assign((await planApi.checkout(code)).url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not open the payment page");
      setBuying("");
    }
  }

  return (
    <section className="pb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Your plan</p>
          <h2 className="page-title mt-1 text-[1.35rem]">
            {plan.name} <span className="text-sm font-normal text-muted">· ₹{plan.price_inr_month}/month</span>
          </h2>
          {plan.description && <p className="text-sm text-muted">{plan.description}</p>}
          {end && <p className={`mt-1 text-sm font-medium ${end.soon ? "text-warn" : "text-ink"}`}>{end.text}</p>}
        </div>
        {data.unlimited && <span className="chip bg-brand-soft text-brand">Administrator — no limits</span>}
      </div>
      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <Meter label="Call minutes today" used={usage.call_minutes_today} limit={plan.daily_call_minutes} unit="min" />
        <Meter label="Assistant today" used={usage.assistant_requests_today} limit={plan.daily_assistant_requests} unit="requests" />
        <Meter label="Meetings this month" used={usage.meeting_minutes_this_month} limit={plan.monthly_meeting_minutes} unit="min" />
        {plan.phone_calls && <Meter label="Phone calls today" used={usage.phone_calls_today} limit={plan.daily_phone_calls} unit="calls" />}
      </div>

      {offers.length > 0 && (
        <div className="mt-8">
          <h3 className="font-semibold text-ink">{data.expires_at ? "Renew or change plan" : "Upgrade"}</h3>
          <p className="text-sm text-muted">One payment gives {data.plan_days} days. Nothing is charged again by itself.</p>
          {blocked && (
            <p className="mt-3 rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn">
              {blocked.text}{" "}
              {blocked.needsKeys && <Link to="/admin/keys" className="font-semibold underline">Add the keys</Link>}
            </p>
          )}
          {data.payments_test && (
            <p className="mt-3 rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn">Test mode: no real money moves. On the live site only administrators see this.</p>
          )}
          {error && <div className="mt-3"><ErrorBanner message={error} onDismiss={() => setError("")} /></div>}
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {offers.map((p) => {
              const current = p.code === plan.code;
              return (
                <div key={p.code} className={`card flex flex-col p-5 ${current ? "ring-2 ring-brand/30" : ""}`}>
                  <p className="font-semibold text-ink">{p.name}</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                    ₹{p.price_inr_month} <span className="text-sm font-normal text-muted">for {data.plan_days} days</span>
                  </p>
                  <ul className="mt-3 mb-4 space-y-1.5 text-sm text-ink">
                    {planPoints(p).map((t) => (
                      <li key={t} className="flex items-center gap-2">
                        <CheckIcon width={16} height={16} className="shrink-0 text-accent" aria-hidden />
                        {t}
                      </li>
                    ))}
                  </ul>
                  <button className={`${current ? "btn-secondary" : "btn-primary"} mt-auto`} disabled={Boolean(buying || blocked)} onClick={() => void buy(p.code)}>
                    {buying === p.code ? "Opening Razorpay…" : current ? `Add ${data.plan_days} days` : `Get ${p.name}`}
                  </button>
                  {!blocked && carryOver(data, p) && <p className="mt-2 text-xs text-muted">{carryOver(data, p)}</p>}
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-muted">You pay on Razorpay's own page by UPI, card or net banking. Asta Talk never sees your card or UPI PIN.</p>
        </div>
      )}
    </section>
  );
}
