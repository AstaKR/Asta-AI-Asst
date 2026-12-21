import { describe, expect, it } from "vitest";

import { needsMobileNumber } from "./numberGate";

describe("mobile number gate", () => {
  it("sends a signed-in user with no number to Settings", () => {
    expect(needsMobileNumber({ phone_number: null }, "/dial")).toBe(true);
    expect(needsMobileNumber({ phone_number: "" }, "/meetings")).toBe(true);
  });
  it("lets users with a number through", () => {
    expect(needsMobileNumber({ phone_number: "+919876543210" }, "/dial")).toBe(false);
  });
  it("lets the Settings page open so the number can be added", () => {
    expect(needsMobileNumber({ phone_number: null }, "/settings")).toBe(false);
  });
});
