import type { MyPlan, Plan } from "../types";

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** "Until 25 Jan 2027", with a nudge in the last five days. */
export function planEnd(data: Pick<MyPlan, "expires_at">, now = Date.now()): { text: string; soon: boolean } | null {
  if (!data.expires_at) return null;
  const days = Math.ceil((Date.parse(data.expires_at) - now) / 86_400_000);
  if (days > 5) return { text: `Until ${date(data.expires_at)}`, soon: false };
  return { text: days <= 1 ? `Ends within a day (${date(data.expires_at)})` : `Ends in ${days} days (${date(data.expires_at)})`, soon: true };
}

/** What a plan gives, in words. */
export function planPoints(p: Plan): string[] {
  return [
    `${p.daily_call_minutes} call minutes a day`,
    `${p.daily_assistant_requests} assistant requests a day`,
    `${p.monthly_meeting_minutes} meeting minutes a month`,
    p.phone_calls ? `${p.daily_phone_calls} phone calls a day` : "",
  ].filter(Boolean);
}

/** The line under the buy button about days that are left, or "". */
export function carryOver(data: MyPlan, target: Plan): string {
  if (!data.expires_at || !data.plan) return "";
  return data.plan.code === target.code
    ? "Your remaining days are added."
    : `Starts at once and replaces ${data.plan.name}. Your remaining days are converted by price.`;
}
