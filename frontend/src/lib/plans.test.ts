import { describe, expect, it } from "vitest";

import type { MyPlan, Plan } from "../types";
import { carryOver, paidPlans, planEnd, planPoints, whyNotBuyable } from "./plans";

const now = Date.parse("2027-01-01T00:00:00Z");
const plan = (code: string, extra: Partial<Plan> = {}): Plan => ({
  code, name: code.toUpperCase(), description: "", price_inr_month: 499, daily_call_minutes: 180, daily_assistant_requests: 100,
  monthly_meeting_minutes: 600, video_calls: true, phone_calls: false, daily_phone_calls: 0, ...extra,
});
const mine = (extra: Partial<MyPlan>) => ({ plan: plan("pro"), expires_at: "2027-01-20T00:00:00Z", ...extra }) as MyPlan;

describe("plans", () => {
  it("warns only in the last five days", () => {
    expect(planEnd({ expires_at: null }, now)).toBeNull();
    expect(planEnd({ expires_at: "2027-01-20T00:00:00Z" }, now)?.soon).toBe(false);
    expect(planEnd({ expires_at: "2027-01-04T00:00:00Z" }, now)).toMatchObject({ soon: true, text: expect.stringContaining("3 days") });
    expect(planEnd({ expires_at: "2027-01-01T05:00:00Z" }, now)?.text).toContain("within a day");
  });
  it("says what happens to the days that are left", () => {
    expect(carryOver(mine({ expires_at: null }), plan("pro"))).toBe("");
    expect(carryOver(mine({}), plan("pro"))).toContain("added");
    expect(carryOver(mine({}), plan("business"))).toContain("replaces PRO");
  });
  it("always shows the paid plans and says why they cannot be bought", () => {
    const base = { plans: [plan("free", { price_inr_month: 0 }), plan("pro"), plan("business")], buyable: [] as string[], payments: false, unlimited: false };
    expect(paidPlans(mine(base)).map((p) => p.code)).toEqual(["pro", "business"]);
    expect(whyNotBuyable(mine({ ...base, payments: true, buyable: ["pro"] }))).toBeNull();
    expect(whyNotBuyable(mine({ ...base, unlimited: true }))?.needsKeys).toBe(true);
    expect(whyNotBuyable(mine(base))).toMatchObject({ needsKeys: false, text: expect.stringContaining("not open yet") });
    expect(whyNotBuyable(mine({ ...base, payments: true }))?.text).toContain("without an end date");
  });
  it("lists phone calls only when the plan has them", () => {
    expect(planPoints(plan("pro"))).toHaveLength(3);
    expect(planPoints(plan("pro", { phone_calls: true, daily_phone_calls: 20 }))).toContain("20 phone calls a day");
  });
});
