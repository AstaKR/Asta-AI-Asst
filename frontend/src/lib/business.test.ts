import { describe, expect, it } from "vitest";
import { minutesBar, statusNote } from "./business";

describe("minutesBar", () => {
  it("is ok below the plan's minutes", () => {
    expect(minutesBar(150, 300)).toEqual({ percent: 50, tone: "ok" });
  });
  it("turns soft at 100% and hard at 150%", () => {
    expect(minutesBar(300, 300)).toEqual({ percent: 100, tone: "soft" });
    expect(minutesBar(449, 300).tone).toBe("soft");
    expect(minutesBar(450, 300)).toEqual({ percent: 150, tone: "hard" });
  });
  it("handles a plan with no minutes", () => {
    expect(minutesBar(10, 0)).toEqual({ percent: 0, tone: "ok" });
  });
});

describe("statusNote", () => {
  const day = 86_400_000;
  const now = Date.parse("2026-12-20T10:00:00Z");
  it("counts down the trial", () => {
    expect(statusNote({ status: "trial", trial_ends_at: new Date(now + 3 * day).toISOString(), period_end: null, grace_until: null }, now)).toBe("Trial: 3 days left");
  });
  it("warns during grace", () => {
    expect(statusNote({ status: "grace", trial_ends_at: "", period_end: null, grace_until: new Date(now + 2 * day).toISOString() }, now)).toBe("Payment failed. Counters stop in 2 days unless you pay.");
  });
  it("explains a locked business", () => {
    expect(statusNote({ status: "locked", trial_ends_at: "", period_end: null, grace_until: null }, now)).toBe("Counters are paused. Subscribe to start them again.");
  });
  it("shows the renewal date when active", () => {
    expect(statusNote({ status: "active", trial_ends_at: "", period_end: "2027-01-15T00:00:00Z", grace_until: null }, now)).toBe("Active until 15 Jan 2027");
  });
});
