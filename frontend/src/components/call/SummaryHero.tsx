import { languageName, NATIVE_NAMES } from "../../lib/languages";
import { scriptFont } from "./TableArt";

interface Side {
  name: string;
  language?: string;
}

function Face({ side, tone }: { side: Side; tone: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
      <span
        className={`grid h-20 w-20 place-items-center rounded-full border-[3px] border-edge text-[2.2rem] font-extrabold text-[#1c1712] sm:h-24 sm:w-24 ${tone}`}
        style={{ fontFamily: "var(--font-display)" }}
        aria-hidden="true"
      >
        {side.name.slice(0, 1).toUpperCase() || "?"}
      </span>
      <span className="max-w-full truncate font-bold">{side.name}</span>
      {side.language && (
        <span className={`rounded-full border-2 border-edge px-2.5 py-0.5 text-[0.9rem] ${scriptFont(side.language)}`}>
          {NATIVE_NAMES[side.language] ?? languageName(side.language)}
        </span>
      )}
    </div>
  );
}

/** The top of a finished call: both people, a still sound wave, and how long it lasted. */
export function SummaryHero({ me, other, duration, status }: { me: Side; other?: Side; duration: string; status: string }) {
  return (
    <section className="call-night rounded-[28px] border-[2.5px] border-edge bg-canvas px-4 py-6 text-ink shadow-[var(--shadow-card)] sm:px-8" aria-label="Call summary">
      <div className="flex items-center justify-center gap-3 sm:gap-8">
        <Face side={me} tone="bg-butter" />
        <div className="flex shrink-0 flex-col items-center gap-2">
          <div className="call-wave flex h-12 w-24 items-center justify-center gap-1 sm:w-32" aria-hidden="true">
            {Array.from({ length: 9 }, (_, i) => (
              <span key={i} style={{ ["--i" as string]: i }} />
            ))}
          </div>
          <p className="font-mono text-2xl font-bold">{duration}</p>
        </div>
        <Face side={other ?? { name: "Nobody joined" }} tone="bg-mist" />
      </div>
      <p className="mt-4 text-center text-sm text-muted">{status}</p>
    </section>
  );
}
