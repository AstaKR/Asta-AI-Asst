import { Loading } from "../components/Loading";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { ApiError, meetingsApi, type MeetingFilters } from "../api";
import { ArrowIcon, SearchIcon, StarIcon, PlusIcon } from "../components/Icons";
import { ErrorBanner, Layout } from "../components/Layout";
import { AskMeetings } from "../components/meetings/AskMeetings";
import { MEETING_LANGUAGES, formatClock, isProcessing, meetingLanguageName } from "../lib/meetings";
import type { MeetingListItem, Paginated } from "../types";

const STATUS_LABEL: Record<string, string> = {
  live: "Live",
  queued: "Queued",
  transcribing: "Transcribing",
  translating: "Translating",
  summarizing: "Summarizing",
  completed: "Ready",
  failed: "Failed",
  draft: "Draft",
};

const SOURCE_LABEL: Record<string, string> = { upload: "Upload", recording: "Recording", live: "Live", call: "Call" };
export function MeetingsPage() {
  const [ask, setAsk] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [filters, setFilters] = useState<MeetingFilters>({ page: 1 });
  const [query, setQuery] = useState("");
  const [data, setData] = useState<Paginated<MeetingListItem> | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const id = setTimeout(() => setFilters((f) => (f.q ?? "") === query ? f : { ...f, q: query, page: 1 }), 350);
    return () => clearTimeout(id);
  }, [query]);

  useEffect(() => {
    let cancelled = false;
    setError("");
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const result = await meetingsApi.list(filters);
        if (cancelled) return;
        setData(result);
        if (result.results.some((m) => isProcessing(m.status) || m.status === "live")) {
          timer = setTimeout(refresh, 4000);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load meetings");
      }
    }
    setData(null);
    void refresh();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [filters]);

  const set = (patch: MeetingFilters) => setFilters((f) => ({ ...f, ...patch, page: 1 }));
  const filtered = Boolean(query || filters.language || filters.status || filters.date_from || filters.date_to);
  const pages = data ? Math.max(1, Math.ceil(data.count / 20)) : 1;

  return (
    <Layout wide>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow mb-1.5">Recordings & AI notes</p>
          <h1 className="page-title text-[clamp(2.2rem,5vw,3.2rem)]">Meetings</h1>
        </div>
        <Link to="/meetings/new" className="btn-primary !min-h-12">
          <PlusIcon width={18} height={18} /> New meeting
        </Link>
      </div>
      <div className="mt-7 flex flex-wrap items-center gap-2 border-b border-line pb-3">
        <label className="flex min-h-11 min-w-0 grow basis-52 items-center gap-3 text-muted">
          <SearchIcon width={20} height={20} />
          <input type="search" className="min-w-0 flex-1 bg-transparent py-2 text-ink" placeholder="Search meetings and notes" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search meetings" />
        </label>
        <button className="min-h-11 px-3 text-sm font-semibold aria-expanded:text-brand" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>Filters {expanded ? "−" : "+"}</button>
        <button className="flex min-h-11 items-center gap-2 rounded-full bg-brand-soft px-4 text-sm font-bold text-brand" aria-expanded={ask} onClick={() => setAsk(!ask)}><StarIcon width={17} height={17}/> {ask ? "Close AI" : "Ask AI"}</button>
        {filtered && <button className="min-h-11 text-sm text-brand" onClick={() => { setQuery(""); setFilters({page:1}); }}>Clear all</button>}
      </div>
      <div hidden={!ask}><AskMeetings /></div>
      {expanded && <div className="grid gap-3 border-b border-line py-4 sm:grid-cols-2 lg:grid-cols-4">
        <select className="field" value={filters.language ?? ""} onChange={(e) => set({ language: e.target.value })} aria-label="Language">
          <option value="">All languages</option>
          {MEETING_LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name}
            </option>
          ))}
        </select>
        <select className="field" value={filters.status ?? ""} onChange={(e) => set({ status: e.target.value })} aria-label="Status">
          <option value="">All statuses</option>
          {Object.keys(STATUS_LABEL).map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2">
          <input type="date" className="field" value={filters.date_from ?? ""} onChange={(e) => set({ date_from: e.target.value })} aria-label="From date" />
          <input type="date" className="field" value={filters.date_to ?? ""} onChange={(e) => set({ date_to: e.target.value })} aria-label="To date" />
        </div>
      </div>}
      {!data && !error && <Loading label="Loading meetings…"/>}
      {error && (
        <div className="mt-4">
          <ErrorBanner message={error} />
        </div>
      )}

      {!error && data && data.results.length === 0 && (
        <div className="mt-10 text-center">
          <p className="page-title text-[1.8rem]">{filtered ? "No matching meetings" : "No meetings yet"}</p>
          <p className="mt-2 text-base text-muted">{filtered ? <button className="btn-secondary" onClick={() => { setQuery(""); setFilters({ page: 1 }); }}>Clear filters</button> : "Record a meeting or upload audio to get a transcript."}</p>
        </div>
      )}
      <ul className="divide-y divide-line">
        {data?.results.map((m) => {
          const busy = isProcessing(m.status) || m.status === "live";
          return (
            <li key={m.id}>
              <Link
                to={`/meetings/${m.id}`}
                className="group flex items-center gap-3 py-5 transition-colors hover:bg-subtle sm:gap-6"
              >
                <time dateTime={m.recorded_at} className="w-12 shrink-0 text-center text-xs font-semibold uppercase text-muted">
                  <span className="block text-2xl font-semibold text-ink">{new Date(m.recorded_at).getDate()}</span>
                  {new Date(m.recorded_at).toLocaleDateString(undefined,{month:"short"})}<span className="block text-[10px]">{new Date(m.recorded_at).getFullYear()}</span>
                </time>
                <div className="min-w-0 flex-1">
                  <h2 className="break-words text-base font-bold group-hover:text-brand sm:text-lg">{m.title}</h2>
                  <p className="mt-1 text-sm text-muted">{SOURCE_LABEL[m.source]} · {new Date(m.recorded_at).toLocaleTimeString(undefined,{hour:"2-digit",minute:"2-digit"})} · {formatClock(m.duration_seconds * 1000)} {m.has_summary && " · AI notes"}</p>
                  <p className="text-sm text-muted sm:hidden">{meetingLanguageName(m.spoken_language)}{m.translation_language && " → " + meetingLanguageName(m.translation_language)}</p>
                </div>
                <span className="hidden w-40 text-sm sm:block">{meetingLanguageName(m.spoken_language)}{m.translation_language && " → " + meetingLanguageName(m.translation_language)}</span>
                <span className={`max-w-24 text-right text-xs font-semibold sm:w-24 ${m.status === "failed" ? "text-danger" : busy ? "text-warn" : "text-accent"}`}>
                  {STATUS_LABEL[m.status]}{isProcessing(m.status) && m.progress > 0 && ` ${m.progress}%`}
                </span>
                <ArrowIcon width={18} height={18} className="hidden text-muted sm:block"/>
              </Link>
            </li>
          );
        })}
      </ul>
      {data && data.count > 20 && (
        <div className="mt-8 flex items-center justify-center gap-3 text-sm">
          <button className="btn-secondary" disabled={!data.previous} onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 1) - 1 }))}>
            Previous
          </button>
          <span className="font-bold">
            Page {filters.page} of {pages}
          </span>
          <button className="btn-secondary" disabled={!data.next} onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 1) + 1 }))}>
            Next
          </button>
        </div>
      )}
    </Layout>
  );
}
