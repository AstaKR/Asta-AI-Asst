import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createIdleTimer } from "./counterIdle";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup() {
  const onCountdown = vi.fn();
  const onReset = vi.fn();
  const timer = createIdleTimer({ idleMs: 90_000, countdownMs: 10_000, onCountdown, onReset });
  return { timer, onCountdown, onReset };
}

describe("createIdleTimer", () => {
  it("starts a countdown after the idle time and resets at zero", () => {
    const { onCountdown, onReset } = setup();
    vi.advanceTimersByTime(89_999);
    expect(onCountdown).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onCountdown).toHaveBeenLastCalledWith(10);
    vi.advanceTimersByTime(3_000);
    expect(onCountdown).toHaveBeenLastCalledWith(7);
    expect(onReset).not.toHaveBeenCalled();
    vi.advanceTimersByTime(7_000);
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("poke during the countdown cancels it and restarts the idle time", () => {
    const { timer, onCountdown, onReset } = setup();
    vi.advanceTimersByTime(95_000);
    timer.poke();
    expect(onCountdown).toHaveBeenLastCalledWith(null);
    vi.advanceTimersByTime(89_000);
    expect(onReset).not.toHaveBeenCalled();
    vi.advanceTimersByTime(21_000);
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("stop prevents the reset", () => {
    const { timer, onReset } = setup();
    vi.advanceTimersByTime(95_000);
    timer.stop();
    vi.advanceTimersByTime(200_000);
    expect(onReset).not.toHaveBeenCalled();
  });

  it("poke after stop does not start it again", () => {
    const { timer, onReset } = setup();
    timer.stop();
    timer.poke();
    vi.advanceTimersByTime(200_000);
    expect(onReset).not.toHaveBeenCalled();
  });
});
