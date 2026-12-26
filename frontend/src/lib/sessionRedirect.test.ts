import { describe, expect, it } from "vitest";
import { sessionRedirect } from "./sessionRedirect";

describe("signed-in navigation", () => {
  it.each(["/start", "/dial", "/translate", "/face", "/meetings", "/settings", "/new", "/settings#preferences"])(
    "opens %s with or without a phone number", path => {
      for (const phone_number of [null, "", "+919876543210"]) {
        expect(sessionRedirect({ phone_number }, path)).toBeNull();
      }
    }
  );
  it("recovers from the old forced settings URL", () => {
    expect(sessionRedirect({}, "/settings?needNumber=1")).toBe("/start");
  });
  it("preserves the destination for sign-in", () => {
    expect(sessionRedirect(null, "/dial?tab=recent#calls")).toBe("/login?next=%2Fdial%3Ftab%3Drecent%23calls");
  });
});
