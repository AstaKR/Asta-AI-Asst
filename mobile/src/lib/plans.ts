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

/** The paid plans. Always shown, also while they cannot be bought. */
export const paidPlans = (data: MyPlan): Plan[] => data.plans.filter((p) => p.price_inr_month > 0);

/** Why the paid plans cannot be bought now, or null when they can. */
export function whyNotBuyable(data: MyPlan): { text: string; needsKeys: boolean } | null {
  if (data.buyable?.length) return null; // an older server sends no list
  if (data.payments) return { text: "Your administrator gave you this plan without an end date. Ask them to change it.", needsKeys: false };
  if (data.unlimited) return { text: "Not on sale yet: the Razorpay key ID and key secret are missing. Only administrators see this note.", needsKeys: true };
  return { text: "Online payment is not open yet. To change plan, contact your administrator.", needsKeys: false };
}
