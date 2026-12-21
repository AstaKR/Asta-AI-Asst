import { delayBreakdown, delayTone, liveStage, STAGES } from "../../lib/pipeline";
import type { MetricsMessage } from "../../lib/translatorEvents";

const TONE = {
  fast: { text: "Fast", cls: "border-accent bg-accent-soft text-accent" },
  ok: { text: "Normal", cls: "border-warn bg-warn-soft text-warn" },
  slow: { text: "Slow", cls: "border-danger bg-danger-soft text-danger" },
} as const;

/** What is happening to the current sentence right now, and how long the last one took. */
export function LivePipeline({ states, metrics }: { states: (string | undefined)[]; metrics: MetricsMessage | undefined }) {
  const active = liveStage(...states);
  const delay = delayBreakdown(metrics);
  const tone = delay ? TONE[delayTone(delay.totalMs)] : null;

  return (
    <div className="card space-y-3 p-4 text-sm" aria-label="Translation progress">
      <ol className="grid grid-cols-4 gap-1.5" aria-live="polite">
        {STAGES.map((s, i) => {
          const on = active === i;
          const done = active > i;
          return (
            <li
              key={s.key}
              aria-current={on ? "step" : undefined}
              className={`rounded-xl border-2 px-1.5 py-1.5 text-center text-[0.72rem] font-bold leading-tight transition duration-200 ${
                on ? "border-edge bg-saffron text-[#1c1712] shadow-[2px_2px_0_var(--color-shadow)]" : done ? "border-edge bg-butter text-[#1c1712]" : "border-line text-muted"
              }`}
            >
              {s.label}
            </li>
          );
        })}
      </ol>
      {delay && tone ? (
        <div className="space-y-1.5">
          <p className="flex items-center justify-between gap-2 text-xs">
            <span className="text-muted">Last sentence took</span>
            <span className="flex items-center gap-2">
              <strong className="text-base">{(delay.totalMs / 1000).toFixed(1)} s</strong>
              <span className={`rounded-full border-2 px-2 py-px text-[0.7rem] font-bold ${tone.cls}`}>{tone.text}</span>
            </span>
          </p>
          {delay.parts.length > 0 && (
            <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-[0.72rem] text-muted">
              {delay.parts.map((p) => (
                <li key={p.key}>
                  {p.label} <strong className="text-ink">{(p.ms / 1000).toFixed(1)} s</strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted">The delay for each sentence shows here after the first translation.</p>
      )}
    </div>
  );
}
