/**
 * Idle auto-reset for the shared counter tablet: after `idleMs` without a touch a short countdown
 * starts, and at zero `onReset` clears the previous customer's conversation.
 */
export interface IdleTimerOptions {
  idleMs: number;
  countdownMs: number;
  /** Seconds left while counting down, or null when the countdown is cancelled. */
  onCountdown: (secondsLeft: number | null) => void;
  onReset: () => void;
}

export function createIdleTimer(opts: IdleTimerOptions): { poke(): void; stop(): void } {
  let idle: ReturnType<typeof setTimeout> | null = null;
  let tick: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  const clear = () => {
    if (idle) clearTimeout(idle);
    if (tick) clearInterval(tick);
    idle = tick = null;
  };

  const arm = () => {
    clear();
    idle = setTimeout(() => {
      const end = Date.now() + opts.countdownMs;
      opts.onCountdown(Math.ceil(opts.countdownMs / 1000));
      tick = setInterval(() => {
        const left = end - Date.now();
        if (left <= 0) {
          clear();
          opts.onCountdown(null);
          opts.onReset();
          arm();
        } else {
          opts.onCountdown(Math.ceil(left / 1000));
        }
      }, 1000);
    }, opts.idleMs);
  };

  arm();
  return {
    poke() {
      if (stopped) return;
      const counting = tick !== null;
      arm();
      if (counting) opts.onCountdown(null);
    },
    stop() {
      stopped = true;
      clear();
    },
  };
}
