import { describe, expect, it } from "vitest";

import { delayBreakdown, delayTone, liveStage, STAGES } from "./pipeline";

describe("liveStage", () => {
  it("maps the worker's states onto the four stages", () => {
    expect(STAGES.map((s) => s.key)).toEqual(["listening", "transcribing", "translating", "speaking"]);
    expect(liveStage("listening")).toBe(0);
    expect(liveStage("transcribing")).toBe(1);
    expect(liveStage("translating")).toBe(2);
    expect(liveStage("speaking")).toBe(3);
  });

  it("is -1 when nothing is happening or the state is not part of the flow", () => {
    for (const s of [undefined, "", "idle", "interrupted", "error", "limit", "reconnecting"]) expect(liveStage(s)).toBe(-1);
  });

  it("shows the furthest stage when two people are active at once", () => {
    expect(liveStage("listening", "speaking")).toBe(3);
    expect(liveStage(undefined, "translating", "idle")).toBe(2);
  });
});

describe("delayBreakdown", () => {
  it("splits the last delay into hear / translate / voice and totals it", () => {
    const b = delayBreakdown({ type: "metrics", utterance_id: "1", speaker: "a", end_to_audio_ms: 2400, first_transcript_ms: 900, translation_ms: 500, tts_first_chunk_ms: 700 });
    expect(b?.totalMs).toBe(2400);
    expect(b?.parts.map((p) => [p.key, p.ms])).toEqual([
      ["hear", 900],
      ["translate", 500],
      ["voice", 700],
    ]);
  });

  it("is null without a measured total, and skips parts that were not measured", () => {
    expect(delayBreakdown(undefined)).toBeNull();
    expect(delayBreakdown({ type: "metrics", utterance_id: "1", speaker: "a" })).toBeNull();
    const b = delayBreakdown({ type: "metrics", utterance_id: "1", speaker: "a", end_to_audio_ms: 1800, translation_ms: 600 });
    expect(b?.parts.map((p) => p.key)).toEqual(["translate"]);
  });
});

describe("delayTone", () => {
  it("calls under two seconds fast, under four okay, longer slow", () => {
    expect(delayTone(1200)).toBe("fast");
    expect(delayTone(2000)).toBe("ok");
    expect(delayTone(3999)).toBe("ok");
    expect(delayTone(4000)).toBe("slow");
  });
});
