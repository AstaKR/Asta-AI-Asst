import { describe, expect, it } from "vitest";

import type { RobotCall } from "../types";
import { robotStep } from "./robot";

const call: RobotCall = { to: "ravi", contact: null, spoken_language: "ta-IN", listen_language: "ta-IN", video: false };

describe("robotStep", () => {
  it("fills in Dial and waits for a click unless calling without asking is on", () => {
    expect(robotStep({ action: "call", say: "Ready", call, auto_call: false }, "en")).toEqual({
      say: "Ready",
      go: { to: "/dial", robot: { kind: "call", call } },
    });
    expect(robotStep({ action: "call", say: "Calling", call, auto_call: true }, "en")).toEqual({ say: "Calling", dial: call });
  });

  it("asks which person when several match, and never dials by itself", () => {
    const step = robotStep({ action: "choose", say: "Which one?", choices: [call, call], auto_call: true }, "en");
    expect(step.choices).toHaveLength(2);
    expect(step.dial).toBeUndefined();
    expect(step.go).toBeUndefined();
  });

  it("hands the words and both languages to Translate", () => {
    const step = robotStep({ action: "translate", say: "", text: "Thank you", source_language: "en", target_language: "hi" }, "en");
    expect(step.go).toEqual({ to: "/translate", robot: { kind: "translate", text: "Thank you", source: "en", target: "hi" } });
  });

  it("opens website pages, and says so when a screen is only in the mobile app", () => {
    expect(robotStep({ action: "open", say: "Here", screen: "contacts" }, "en").go).toEqual({ to: "/dial?tab=contacts" });
    expect(robotStep({ action: "open", say: "Here", screen: "home" }, "en").go).toBeUndefined();
    const photo = robotStep({ action: "open", say: "Take a photo", screen: "photo" }, "ta");
    expect(photo.go).toBeUndefined();
    expect(photo.say).toContain("mobile app");
  });

  it("just answers otherwise", () => {
    expect(robotStep({ action: "answer", say: "Hello" }, "en")).toEqual({ say: "Hello" });
  });
});
