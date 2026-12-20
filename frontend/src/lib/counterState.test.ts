import { afterEach, describe, expect, it, vi } from "vitest";
import { counterReducer, createSessionGuard, type CounterState, type Line } from "./counterState";

const line = (id: number, side: Line["side"] = "customer"): Line => ({ id, side, original: "வணக்கம்", translated: "Hello" });

function run(state: CounterState, ...actions: Parameters<typeof counterReducer>[1][]): CounterState {
  return actions.reduce(counterReducer, state);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("counterReducer", () => {
  it("reset clears lines and language", () => {
    const s = run({ phase: "idle" }, { type: "pickLanguage", code: "ta" }, { type: "addLine", line: line(1) }, { type: "reset" });
    expect(s).toEqual({ phase: "idle" });
  });

  it("pickLanguage opens a conversation and addLine appends in order", () => {
    const s = run({ phase: "idle" }, { type: "pickLanguage", code: "hi" }, { type: "addLine", line: line(1) }, { type: "addLine", line: line(2, "staff") });
    expect(s.phase === "conversation" && s.language === "hi" && s.lines.map((l) => l.id)).toEqual([1, 2]);
  });

  it("addLine without a conversation is ignored", () => {
    expect(run({ phase: "idle" }, { type: "addLine", line: line(1) })).toEqual({ phase: "idle" });
  });

  it("locked blocks pickLanguage until unlocked", () => {
    const locked = run({ phase: "idle" }, { type: "locked" });
    expect(run(locked, { type: "pickLanguage", code: "ta" })).toEqual({ phase: "locked" });
    expect(run(locked, { type: "unlocked" })).toEqual({ phase: "idle" });
  });

  it("locking mid-conversation drops the lines", () => {
    const s = run({ phase: "idle" }, { type: "pickLanguage", code: "ta" }, { type: "addLine", line: line(1) }, { type: "locked" });
    expect(s).toEqual({ phase: "locked" });
  });

  it("unpaired clears everything, from any phase", () => {
    const s = run({ phase: "idle" }, { type: "pickLanguage", code: "ta" }, { type: "addLine", line: line(1) }, { type: "unpaired" });
    expect(s).toEqual({ phase: "unpaired" });
    expect(run({ phase: "locked" }, { type: "unpaired" })).toEqual({ phase: "unpaired" });
  });

  it("paired moves an unpaired tablet to idle", () => {
    expect(run({ phase: "unpaired" }, { type: "paired" })).toEqual({ phase: "idle" });
  });

  it("never writes conversation text to browser storage", () => {
    const set = vi.fn();
    vi.stubGlobal("localStorage", { setItem: set, getItem: vi.fn(), removeItem: vi.fn() });
    vi.stubGlobal("sessionStorage", { setItem: set, getItem: vi.fn(), removeItem: vi.fn() });
    run({ phase: "idle" }, { type: "pickLanguage", code: "ta" }, { type: "addLine", line: line(1) }, { type: "reset" });
    expect(set).not.toHaveBeenCalled();
  });
});

describe("createSessionGuard", () => {
  it("drops work that started before a reset, lock or new customer", () => {
    const guard = createSessionGuard();
    const started = guard.current();
    expect(guard.isCurrent(started)).toBe(true);
    guard.bump();
    expect(guard.isCurrent(started)).toBe(false);
    expect(guard.isCurrent(guard.current())).toBe(true);
  });
});
