import { useIsSpeaking } from "@livekit/components-react";
import type { Participant } from "livekit-client";

import { languageName, NATIVE_NAMES } from "../../lib/languages";
import { MicOffIcon } from "../Icons";
import { scriptFont } from "./TableArt";

const BARS = 9;

function Person({ participant, name, initial, language, muted, tone }: { participant?: Participant; name: string; initial: string; language?: string; muted?: boolean; tone: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
      <Avatar participant={participant} initial={initial} muted={muted} tone={tone} />
      <div className="max-w-full truncate text-lg font-bold leading-tight">{name}</div>
      {language && (
        <span className={`rounded-full border-2 border-edge px-2.5 py-0.5 text-[0.9rem] ${scriptFont(language)}`}>{NATIVE_NAMES[language] ?? languageName(language)}</span>
      )}
    </div>
  );
}

function Avatar({ participant, initial, muted, tone }: { participant?: Participant; initial: string; muted?: boolean; tone: string }) {
  // useIsSpeaking needs a participant; an empty seat just shows the initial.
  return participant ? <LiveAvatar participant={participant} initial={initial} muted={muted} tone={tone} /> : <Face initial={initial} speaking={false} muted={muted} tone={tone} />;
}

function LiveAvatar({ participant, initial, muted, tone }: { participant: Participant; initial: string; muted?: boolean; tone: string }) {
  return <Face initial={initial} speaking={useIsSpeaking(participant)} muted={muted} tone={tone} />;
}

function Face({ initial, speaking, muted, tone }: { initial: string; speaking: boolean; muted?: boolean; tone: string }) {
  return (
    <div className="relative grid h-24 w-24 place-items-center sm:h-28 sm:w-28">
      {speaking && (
        <>
          <span className="absolute inset-0 animate-ping rounded-full border-2 border-saffron opacity-60" />
          <span className="absolute -inset-2 animate-ping rounded-full border border-saffron/70 [animation-delay:300ms]" />
        </>
      )}
      <span
        className={`relative grid h-full w-full place-items-center rounded-full border-[3px] text-[2.6rem] font-extrabold text-[#1c1712] transition ${speaking ? "border-saffron" : "border-edge"} ${tone}`}
        style={{ fontFamily: "var(--font-display)" }}
        aria-hidden="true"
      >
        {initial}
      </span>
      {muted && (
        <span className="absolute -right-1 -bottom-1 grid h-8 w-8 place-items-center rounded-full border-2 border-edge bg-[#b3301c] text-white" title="Muted">
          <MicOffIcon width={16} height={16} />
        </span>
      )}
    </div>
  );
}

/** The two callers facing each other with a sound wave between them (the new call-screen hero). */
export function CallStage(props: {
  me: { participant: Participant; name: string; initial: string; language?: string; muted: boolean };
  other?: { participant?: Participant; name: string; initial: string; language?: string; status?: string };
  live: boolean;
  clock: string;
}) {
  return (
    <section className="rounded-[28px] border-[2.5px] border-edge bg-surface/70 px-4 py-6 shadow-[var(--shadow-card)] sm:px-8" aria-label="Who is on the call">
      <p className="mb-4 flex items-center justify-center gap-2 text-sm font-semibold text-muted" role="timer" aria-label="Call time">
        <span className="h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
        <span className="font-mono text-base text-ink">{props.clock}</span>
      </p>
      <div className="flex items-center justify-center gap-3 sm:gap-8">
        <Person participant={props.me.participant} name={props.me.name} initial={props.me.initial} language={props.me.language} muted={props.me.muted} tone="bg-butter" />
        <div className={`call-wave flex h-14 w-24 shrink-0 items-center justify-center gap-1 sm:w-36`} data-live={props.live ? "" : undefined} aria-hidden="true">
          {Array.from({ length: BARS }, (_, i) => (
            <span key={i} style={{ ["--i" as string]: i }} />
          ))}
        </div>
        <Person
          participant={props.other?.participant}
          name={props.other?.name ?? "Waiting…"}
          initial={props.other?.initial ?? "?"}
          language={props.other?.language}
          tone="bg-mist"
        />
      </div>
      {props.other?.status && <p className="mt-3 text-center text-sm text-muted">{props.other.status}</p>}
    </section>
  );
}
