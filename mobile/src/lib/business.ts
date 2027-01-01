/** Small helpers for the owner's Business page. */

export type BarTone = "ok" | "soft" | "hard";

/** Minutes used against the plan: 100% is the soft cap (a warning), 150% is where the counter stops. */
export function minutesBar(used: number, cap: number): { percent: number; tone: BarTone } {
  if (cap <= 0) return { percent: 0, tone: "ok" };
  const ratio = used / cap; // judged on the exact ratio, so 449 of 300 minutes is still "soft" even though it rounds to 150%
  return { percent: Math.round(ratio * 100), tone: ratio >= 1.5 ? "hard" : ratio >= 1 ? "soft" : "ok" };
}

export interface StatusFields {
  status: "trial" | "active" | "grace" | "locked";
  trial_ends_at: string;
  period_end: string | null;
  grace_until: string | null;
}

const DAY = 86_400_000;
const plural = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
const daysLeft = (iso: string, now: number) => Math.max(0, Math.ceil((Date.parse(iso) - now) / DAY));

export function statusNote(b: StatusFields, now = Date.now()): string {
  switch (b.status) {
    case "trial":
      return `Trial: ${plural(daysLeft(b.trial_ends_at, now))} left`;
    case "grace":
      return `Payment failed. Counters stop in ${plural(daysLeft(b.grace_until ?? "", now))} unless you pay.`;
    case "locked":
      return "Counters are paused. Subscribe to start them again.";
    case "active":
      return b.period_end ? `Active until ${new Date(b.period_end).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}` : "Active";
  }
}
