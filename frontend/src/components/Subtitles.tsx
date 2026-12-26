import { useEffect, useRef } from "react";

import { languageName } from "../lib/languages";
import type { TranslatorState } from "../lib/translatorEvents";
import { scriptFont } from "./call/TableArt";

interface Props {
  state: TranslatorState;
  myIdentity: string;
  nameOf: (identity: string) => string;
  saving: boolean;
  partialEnabled?: boolean;
}

/** Live subtitles as paper strips: yours in saffron on the right, theirs on the left, each in its own script. */
export function Subtitles({ state, myIdentity, nameOf, saving, partialEnabled = true }: Props) {
  const feed = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  useEffect(() => {
    const el = feed.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [state.lines, state.partialBySpeaker]);

  const partials = partialEnabled ? Object.entries(state.partialBySpeaker) : [];

  return (
    <section className="room-transcript" aria-label="Live subtitles">
      <div className="flex items-center justify-between border-b border-line pb-4 pr-10">
        <h2 className="page-title text-[1.35rem]">Live subtitles</h2>
        <span role="status" className={saving ? "chip text-danger" : "chip text-muted"}>{saving ? "Saving transcript" : "Live only"}</span>
      </div>
      <div ref={feed} onScroll={(event) => {
        const el = event.currentTarget;
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
      }} className="min-h-0 [overflow-wrap:anywhere] flex-1 space-y-4 overflow-y-auto py-4" aria-live="polite">
        {state.lines.length === 0 && partials.length === 0 && (
          <p className="wm-hand py-12 text-center text-[1.15rem] text-muted">Subtitles appear here when someone speaks.</p>
        )}
        {state.lines.map((line) => {
          const mine = line.speaker === myIdentity;
          // For the other person, the translation (into my language) is the main text; for me, my own words are.
          const main = mine ? line.original : line.translation ?? line.original;
          const mainLang = mine ? line.originalLanguage : line.translation ? line.translationLanguage : line.originalLanguage;
          const secondary = mine ? line.translation : line.translation ? line.original : undefined;
          const secondaryLang = mine ? line.translationLanguage : line.originalLanguage;
          return (
            <div key={line.id} className={`wm-pop flex ${mine ? "justify-end" : ""}`}>
              <div
                className={`max-w-[94%] rounded-2xl px-4 py-2.5 ${mine ? "bg-[var(--bubble-mine)] text-[var(--bubble-mine-ink)]" : "bg-[var(--bubble-theirs)] text-[var(--bubble-theirs-ink)]"} ${
                  line.skipped ? "opacity-50" : ""
                }`}
              >
                <div className={`text-[0.7rem] font-extrabold tracking-wider uppercase ${mine ? "opacity-75" : "opacity-70"}`}>
                  {nameOf(line.speaker)}
                  {line.skipped && " · skipped (newer speech)"}
                  {!line.translation && !line.skipped && " · translating…"}
                </div>
                <div lang={mainLang} className={`mt-0.5 text-[1.2rem] leading-relaxed ${scriptFont(mainLang)}`}>{main}</div>
                {secondary && (
                  <div className={`mt-1.5 border-t-2 border-dashed pt-1.5 text-[0.95rem] border-current/30 opacity-85`}>
                    <span className="mr-1.5 text-[0.7rem] font-extrabold uppercase">{languageName(secondaryLang)}</span>
                    <span lang={secondaryLang} className={scriptFont(secondaryLang)}>{secondary}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {partials.map(([speaker, text]) => (
          <div key={`partial-${speaker}`} className={`flex ${speaker === myIdentity ? "justify-end" : ""}`}>
            <div className="max-w-[90%] rounded-2xl border-2 border-dashed border-edge/60 px-4 py-2 text-[0.95rem] text-muted italic">
              {nameOf(speaker)}: {text}
              <span className="wm-caret" aria-hidden="true" />
            </div>
          </div>
        ))}

      </div>
    </section>
  );
}
