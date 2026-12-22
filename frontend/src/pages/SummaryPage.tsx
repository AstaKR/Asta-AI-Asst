import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { ApiError, api, isMemberView } from "../api";
import { ErrorBanner, Layout } from "../components/Layout";
import { SummaryHero } from "../components/call/SummaryHero";
import { languageName } from "../lib/languages";
import { delayTone } from "../lib/pipeline";
import type { Room } from "../types";

const REASONS: Record<string, string> = {
  ended_by_participant: "Ended by a participant",
  max_call_duration: "Maximum call duration reached",
  declined: "Declined",
  not_answered: "Not answered",
  cancelled: "Cancelled before it was answered",
};

const DELAY_TONE = {
  fast: { text: "Fast", dot: "bg-[#0f6b5c]" },
  ok: { text: "Normal", dot: "bg-[#8a4b06]" },
  slow: { text: "Slow", dot: "bg-[#a8231b]" },
} as const;

const METRIC_LABELS: Record<string, string> = {
  end_to_audio_ms: "Speech end → translated audio starts",
  first_transcript_ms: "Speech end → final transcript",
  translation_ms: "Translation request",
  tts_first_chunk_ms: "Speech synthesis → first audio",
  utterance_total_ms: "Speech end → translated audio fully queued",
};

export function SummaryPage() {
  const { code = "" } = useParams();
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let tries = 0;
    const load = () =>
      api
        .room(code)
        .then((r) => {
          if (!isMemberView(r)) throw new ApiError(403, "You were not part of this call.");
          setRoom(r);
          // The worker sends its final usage report a moment after the call ends.
          if (r.usage && !r.usage.finalized && tries++ < 3) setTimeout(load, 2000);
        })
        .catch((err) => setError(err.message ?? "Could not load the call"));
    load();
  }, [code]);

  const minutes = room ? Math.floor(room.duration_seconds / 60) : 0;
  const seconds = room ? room.duration_seconds % 60 : 0;
  const usage = room?.usage;

  return (
    <Layout>
      <h1 className="page-title text-[clamp(2rem,4.5vw,2.8rem)]">Call summary</h1>
      {error && <div className="mt-4"><ErrorBanner message={error} /></div>}
      {room && (
        <div className="mt-6 space-y-4">
          <SummaryHero
            me={{ name: room.participants.find((p) => p.is_you)?.display_name ?? "You", language: room.participants.find((p) => p.is_you)?.spoken_language }}
            other={(() => {
              const o = room.participants.find((p) => !p.is_you);
              return o ? { name: o.display_name, language: o.spoken_language } : undefined;
            })()}
            duration={`${minutes}:${String(seconds).padStart(2, "0")}`}
            status={room.status === "ended" ? REASONS[room.end_reason] ?? "Ended" : "Still active"}
          />
          <div className="card p-6">
            <h2 className="page-title text-[1.35rem]">Participants</h2>
            <ul className="mt-3 space-y-1 text-sm">
              {room.participants.map((p) => (
                <li key={p.identity}>
                  {p.display_name}
                  {p.is_you && " (you)"} — speaks {languageName(p.spoken_language)}, hears {languageName(p.listen_language)}
                </li>
              ))}
            </ul>
          </div>
          <div className="card p-6">
            <h2 className="page-title text-[1.35rem]">AI usage & measured latency</h2>
            {!room.translation_enabled && <p className="mt-2 text-sm text-muted">Translation was off for this call.</p>}
            {room.translation_enabled && !usage && <p className="mt-2 text-sm text-muted">No usage was reported for this call.</p>}
            {usage && (
              <>
                {usage.latency.end_to_audio_ms && (
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border-2 border-edge bg-saffron p-4 text-[#1c1712]">
                    <div>
                      <div className="text-xs font-extrabold tracking-wide uppercase">Typical translation delay</div>
                      <div className="page-title text-[2rem] leading-none">{(usage.latency.end_to_audio_ms.p50 / 1000).toFixed(1)} s</div>
                    </div>
                    <span className="chip border-2 border-edge bg-surface font-bold text-[#1c1712]">
                      <span className={`h-2 w-2 rounded-full ${DELAY_TONE[delayTone(usage.latency.end_to_audio_ms.p50)].dot}`} aria-hidden="true" />
                      {DELAY_TONE[delayTone(usage.latency.end_to_audio_ms.p50)].text}
                    </span>
                    <span className="text-sm">From the moment you stop speaking to the first translated sound. Lower is better.</span>
                  </div>
                )}
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Tile bg="bg-blush" label="Speech recognised" value={`${usage.stt_seconds.toFixed(0)} s`} />
                  <Tile bg="bg-butter" label="Translated" value={`${usage.translate_chars} chars`} />
                  <Tile bg="bg-mist" label="Synthesised" value={`${usage.tts_chars} chars`} />
                  <Tile bg="bg-surface" label="Sentences" value={`${usage.utterances}`} />
                </div>
                <p className="mt-3 text-xs text-muted">
                  Provider requests {usage.provider_requests} · errors {usage.provider_errors} · skipped sentences {usage.dropped_utterances} ·
                  reconnects {usage.reconnects}
                </p>
                {Object.keys(usage.latency).length > 0 && (
                  <table className="mt-4 w-full text-left text-sm">
                    <thead className="text-xs uppercase tracking-wide text-muted">
                      <tr>
                        <th className="py-2 font-medium">Stage</th>
                        <th className="py-2 font-medium">Median</th>
                        <th className="py-2 font-medium">p95</th>
                        <th className="py-2 font-medium">Samples</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {Object.entries(usage.latency).map(([key, stat]) => (
                        <tr key={key}>
                          <td className="py-2">{METRIC_LABELS[key] ?? key}</td>
                          <td className="py-2 font-mono">{(stat.p50 / 1000).toFixed(2)} s</td>
                          <td className="py-2 font-mono">{(stat.p95 / 1000).toFixed(2)} s</td>
                          <td className="py-2">{stat.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )}
          </div>
          <div className="flex gap-3">
            <Link to="/new" className="btn-primary">
              Start another call
            </Link>
            <Link to="/start" className="btn-secondary">
              Back to calls
            </Link>
          </div>
        </div>
      )}
    </Layout>
  );
}

function Tile({ bg, label, value }: { bg: string; label: string; value: string }) {
  return (
    <div className={`rounded-2xl border-2 border-edge p-3 text-[#1c1712] ${bg}`}>
      <div className="text-[0.7rem] font-extrabold tracking-wide uppercase opacity-75">{label}</div>
      <div className="mt-1 text-lg font-bold">{value}</div>
    </div>
  );
}
