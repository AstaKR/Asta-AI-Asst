import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { ApiError, meetingsApi } from "../api";
import { ErrorBanner, Layout } from "../components/Layout";
import { ExportControls } from "../components/meetings/ExportControls";
import { MeetingSummary } from "../components/meetings/MeetingSummary";
import { TranscriptPanel } from "../components/meetings/TranscriptPanel";
import { MEETING_LANGUAGES, activeSegmentIndex, formatClock, isProcessing, meetingLanguageName } from "../lib/meetings";
import type { MeetingConfig, MeetingDetail } from "../types";

const STATUS_TEXT: Record<string, string> = {
  queued: "Waiting to be processed…",
  transcribing: "Transcribing",
  translating: "Translating",
  summarizing: "Writing notes",
  live: "Live session in progress",
  failed: "Processing failed",
};

export function MeetingDetailPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [meeting, setMeeting] = useState<MeetingDetail | null>(null);
  const [config, setConfig] = useState<MeetingConfig | null>(null);
  const [error, setError] = useState("");
  const [summaryPending, setSummaryPending] = useState(false);
  const [params] = useSearchParams();
  const seconds = Number(params.get("t"));
  const initialMs = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 0;
  const [timeMs, setTimeMs] = useState(initialMs);
  const [view, setView] = useState<string | null>(null);
  const [citation, setCitation] = useState<{index: number} | null>(null);
  const [translateTo, setTranslateTo] = useState("");
  const [translating, setTranslating] = useState(false);
  const audio = useRef<HTMLAudioElement>(null);
  const summaryStamp = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      const m = await meetingsApi.get(id);
      setMeeting(m);
      setView(current => current ?? (m.summary && !params.has("t") ? "AI notes" : "Transcript"));
      if (summaryPending && (m.summary_generated_at !== summaryStamp.current || m.summary_error)) setSummaryPending(false);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 404 ? "Meeting not found." : "Could not load the meeting.");
    }
  }, [id, summaryPending, params]);

  useEffect(() => {
    void load();
    meetingsApi.config().then(setConfig).catch(() => setError("Could not load notes settings."));
  }, [load]);

  // Poll while the server is working on it.
  const busy = meeting ? isProcessing(meeting.status) || meeting.status === "live" || summaryPending : false;
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => void load(), 3000);
    return () => clearInterval(t);
  }, [busy, load]);

  const seek = (ms: number) => {
    if (!audio.current) return;
    audio.current.currentTime = ms / 1000;
    void audio.current.play().catch(() => undefined);
  };

  async function retry() {
    try {
      setMeeting(await meetingsApi.transcribe(id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not restart");
    }
  }

  async function translate() {
    if (!translateTo) return;
    setTranslating(true);
    try {
      setMeeting(await meetingsApi.translate(id, translateTo));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Translation failed");
    } finally {
      setTranslating(false);
    }
  }

  async function remove() {
    if (!window.confirm("Delete this meeting, its recording, transcript and notes permanently?")) return;
    try {
      await meetingsApi.remove(id);
      navigate("/meetings");
    } catch {
      setError("Could not delete the meeting. Please try again.");
    }
  }

  if (!meeting) {
    return (
      <Layout wide>
        {error ? <ErrorBanner message={error} /> : <p className="text-sm text-muted">Loading…</p>}
      </Layout>
    );
  }

  const section = view ?? "Transcript";
  const active = citation?.index ?? activeSegmentIndex(meeting.segments, timeMs);
  return (
    <Layout wide>
      <Link to="/meetings" className="text-sm text-brand hover:underline">
        ← All meetings
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="page-title [overflow-wrap:anywhere] text-[clamp(2rem,4.5vw,2.8rem)]">{meeting.title}</h1>
          <p className="mt-1 text-sm text-muted">
            {new Date(meeting.recorded_at).toLocaleString()} · {formatClock(meeting.duration_seconds * 1000)} ·{" "}
            {meetingLanguageName(meeting.spoken_language)}
            {meeting.translation_language && ` → ${meetingLanguageName(meeting.translation_language)}`}
            {meeting.transcription_engine && ` · ${meeting.transcription_engine}`}
          </p>
        </div>

      </div>

      <div className="mt-4 space-y-3">
        {error && <ErrorBanner message={error} onDismiss={() => setError("")} />}
        {(isProcessing(meeting.status) || meeting.status === "live") && (
          <div className="rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-warn" role="status">
            {STATUS_TEXT[meeting.status]}
            {meeting.progress > 0 && meeting.status !== "live" && ` — ${meeting.progress}%`}

          </div>
        )}
        {meeting.status === "failed" && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">
            <span>{meeting.error_message || "Processing failed."}</span>
            {meeting.has_audio && (
              <button className="btn-secondary py-1.5" onClick={() => void retry()}>
                Retry transcription
              </button>
            )}
          </div>
        )}
      </div>

      {meeting.has_audio && (
        <div className="mt-4">
          <audio ref={audio} controls preload="metadata" src={meetingsApi.audioUrl(meeting.id)} onLoadedMetadata={(e) => { if (initialMs) e.currentTarget.currentTime = initialMs / 1000; }} onTimeUpdate={(e) => { setCitation(null); setTimeMs(e.currentTarget.currentTime * 1000); }} className="w-full">
            Your browser cannot play this audio.
          </audio>
        </div>
      )}

      <nav aria-label="Meeting sections" className="mt-5 flex flex-wrap gap-x-4 border-b border-line text-sm font-bold">
        {["Transcript", "AI notes", "Tools"].map(name => (
          <button key={name} aria-pressed={section === name} onClick={() => setView(name)}
            className="min-h-12 border-b-2 border-transparent text-muted aria-pressed:border-brand aria-pressed:text-brand">{name === "Tools" ? "Export & more" : name}</button>
        ))}
      </nav>
      <div hidden={section !== "Transcript"}>
        <TranscriptPanel
          meetingId={meeting.id}
          segments={meeting.segments}
          translationLanguage={meeting.translation_language}
          activeIndex={active}
          citation={citation}
          onSeek={seek}
          onSegmentSaved={(seg) => setMeeting(prev => prev && ({ ...prev, segments: prev.segments.map(s => s.index === seg.index ? seg : s) }))}
        />
      </div>
      <div hidden={section !== "AI notes"} className="max-w-3xl py-6">
          {!config && <p role="status">{error || "Loading notes…"}</p>}
          {config && (
            <MeetingSummary
              meeting={meeting}
              config={config}
              pending={summaryPending || meeting.status === "summarizing"}
              onRequested={() => {
                summaryStamp.current = meeting.summary_generated_at;
                setSummaryPending(true);
              }}
              onCite={(index) => {
                const segment = meeting.segments.find(s => s.index === index);
                if (!segment) return;
                setView("Transcript");
                setCitation({index});
                seek(segment.start_ms);
              }}
              onActionItem={(item) => setMeeting(prev => prev && ({ ...prev, action_items: prev.action_items.map(a => a.id === item.id ? item : a) }))}
            />
          )}
      </div>
      <div hidden={section !== "Tools"} className="max-w-2xl divide-y divide-line">
          <section className="space-y-3 py-6">
            <h2 className="page-title text-[1.35rem]">Export</h2>
        <ExportControls meetingId={meeting.id} disabled={meeting.segments.length === 0} timed={meeting.segments.some((s) => s.end_ms > s.start_ms)} />
          </section>
          <section className="space-y-3 py-6">
            <h2 className="page-title text-[1.35rem]">Translation</h2>
            <div className="flex gap-2">
              <select className="field min-w-0" value={translateTo} onChange={(e) => setTranslateTo(e.target.value)} aria-label="Translate into">
                <option value="">Translate transcript into…</option>
                {MEETING_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
              <button className="btn-secondary" disabled={!translateTo || translating || meeting.segments.length === 0} onClick={() => void translate()}>
                {translating ? "Translating…" : "Translate"}
              </button>
            </div>
            <p className="text-xs text-muted">Original text is kept; the translation is stored separately. Uses Sarvam translation credits.</p>
          </section>
          <section className="space-y-2 py-6 text-sm">
            <h2 className="page-title text-[1.35rem]">Details</h2>
            <p className="text-muted">
              Speech recognised {Math.round(meeting.stt_seconds)} s · translated {meeting.translate_chars} chars
              {meeting.audio_original_name && ` · file ${meeting.audio_original_name}`}
            </p>
            <button className="text-sm font-medium text-danger hover:underline" onClick={() => void remove()}>
              Delete meeting
            </button>
          </section>
      </div>
    </Layout>
  );
}
