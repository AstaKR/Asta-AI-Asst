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
        <span className={`text-muted text-[1rem] ${scriptFont(language)}`}>{NATIVE_NAMES[language] ?? languageName(language)}</span>
      )}
    </div>
  );
}

function Avatar({ participant, initial, muted, tone }: { participant?: Participant; initial: string; muted?: boolean; tone: string }) {
  // useIsSpeaking needs a participant; an empty seat just shows the initial.
  return participant ? <LiveAvatar participant={participant} initial={initial} muted={muted} tone={tone} /> : <Face initial={initial} speaking={false} muted={muted} tone={tone} />;
}

function LiveAvatar({ participant, initial, muted, tone }: { participant: Participant; initial: string; muted?: boolean; tone: string }) {
  return <Face initial={initial} speaking={useIsSpeaking(participant) && !muted} muted={muted} tone={tone} />;
}

function Face({ initial, speaking, muted, tone }: { initial: string; speaking: boolean; muted?: boolean; tone: string }) {
  return (
    <div className="voice-avatar" data-speaking={speaking}>
      <span
        className={`relative grid h-full w-full place-items-center rounded-full border-[3px] text-[2.6rem] font-extrabold text-[#1c1712] transition ${speaking ? "border-saffron" : "border-edge"} ${tone}`}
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
}) {
  return (
    <section className="voice-stage" aria-label="Who is on the call">
      <div className="voice-people">
        <Person participant={props.me.participant} name={props.me.name} initial={props.me.initial} language={props.me.language} muted={props.me.muted} tone="bg-[#cdcaff]" />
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
          tone="bg-[#a8f0dd]"
        />
      </div>
      {props.other?.status && <p className="mt-3 text-center text-sm text-muted">{props.other.status}</p>}
    </section>
  );
}
