import { Loading } from "../components/Loading";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { api, meetingsApi } from "../api";
import { useAuth } from "../auth";
import { ArrowIcon, ClockIcon } from "../components/Icons";
import { AstaAssistant } from "../components/AstaAssistant";
import { Layout } from "../components/Layout";
import { languageName } from "../lib/languages";
import type { MeetingListItem, Room } from "../types";

export function StartPage() {
  const [recent, setRecent] = useState<"calls" | "meetings">("calls");
  const { user } = useAuth();

  const [rooms, setRooms] = useState<Room[]>([]);
  const [meetings, setMeetings] = useState<MeetingListItem[]>([]);
  const [history, setHistory] = useState({ calls: "loading", meetings: "loading" });
  const loaded = useRef(new Set<string>());
  const [retry, setRetry] = useState(0);


  useEffect(() => {
    if (loaded.current.has(recent)) return;
    let active = true;
    function status(value: string) {
      if (active) setHistory(current => ({ ...current, [recent]: value }));
    }
    status("loading");
    const fetchHistory = recent === "calls"
      ? api.rooms(5).then(data => { if (active) setRooms(data); })
      : meetingsApi.list({ page: 1 }).then(data => { if (active) setMeetings(data.results.slice(0, 4)); });
    fetchHistory.then(() => {
      if (active) loaded.current.add(recent);
      status("ready");
    }).catch(() => status("error"));
    return () => { active = false; };
  }, [recent, retry]);

  function historyNotice(key: "calls" | "meetings") {
    return history[key] === "loading" ? <Loading label={`Loading ${key}…`}/> : (
      <div role="alert" className="mt-4 flex flex-wrap items-center gap-3">
        Couldn’t load recent {key}.
        <button className="btn-secondary" onClick={() => setRetry((n) => n + 1)}>Try again</button>
      </div>
    );
  }

  const first = (user?.preferences.display_name || user?.username || "").split(" ")[0];
  const greeting = user?.preferences.spoken_language === "ta-IN" ? "வணக்கம்" : user?.preferences.spoken_language === "hi-IN" ? "नमस्ते" : "Hello";

  return (
    <Layout wide>
      <div className="home-layout">
        <AstaAssistant name={first} greeting={greeting} preferred={user?.preferences.spoken_language} />
        <div className="home-history">
          <h2>Activity</h2>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-5">
              {(["calls", "meetings"] as const).map((key) => (
                <button key={key} aria-pressed={recent === key} onClick={() => setRecent(key)}
                  className={`min-h-11 border-b-2 font-semibold ${recent === key ? "border-brand text-brand" : "border-transparent text-muted"}`}>
                  {key === "calls" ? "Recent calls" : "Meetings"}
                </button>
              ))}
            </div>
            <Link className="flex min-h-11 items-center gap-1 text-sm font-semibold text-brand" to={recent === "calls" ? "/dial?tab=recent" : "/meetings"}>
              {recent === "calls" ? "Call log" : "View all"} <ArrowIcon width={16} />
            </Link>
          </div>
          <section hidden={recent !== "calls"} aria-label="Recent calls">
            {history.calls !== "ready" ? historyNotice("calls") : rooms.length === 0 ? (
              <div className="activity-empty"><ClockIcon width={30} height={30} /><p>No calls yet</p><Link to="/dial?tab=contacts">Find a contact <ArrowIcon width={16} /></Link></div>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {rooms.slice(0, 5).map((room) => {
                  const other = room.participants.find((p) => !p.is_you);
                  const ended = room.status === "ended";
                  return (
                    <li key={room.code}>
                      <Link to={ended ? `/call/${room.code}/summary` : `/call/${room.code}`} className="flex items-center gap-3 rounded-xl px-2 py-3 hover:bg-subtle">
                        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-edge bg-saffron text-lg font-extrabold text-[#1c1712]" style={{ fontFamily: "var(--font-display)" }} aria-hidden="true">
                          {(other?.display_name || "?").slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold">{other ? other.display_name : ended ? "Nobody joined" : "Waiting for someone to join"}</p>
                          <p className="truncate text-xs text-muted">
                            {new Date(room.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })} · {room.participants.map((p) => languageName(p.spoken_language)).join(" ↔ ")}
                          </p>
                        </div>
                        <span className={`chip ${ended ? "bg-subtle text-muted" : "bg-accent-soft text-accent"}`}>{ended ? "Summary" : room.status === "active" ? "Live" : "Rejoin"}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section hidden={recent !== "meetings"} aria-label="Recent meetings">
            {history.meetings !== "ready" ? historyNotice("meetings") : meetings.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Your recordings and live meetings will appear here.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {meetings.map((m) => (
                  <li key={m.id}>
                    <Link to={`/meetings/${m.id}`} className="flex items-center gap-3 rounded-xl px-2 py-3 hover:bg-subtle">
                      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border-2 border-edge bg-mist text-[#1c1712]" aria-hidden="true">
                        <ClockIcon width={20} height={20} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold">{m.title}</p>
                        <p className="truncate text-xs text-muted">
                          {new Date(m.recorded_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })} · {Math.max(1, Math.round(m.duration_seconds / 60))} min
                        </p>
                      </div>
                      {m.has_summary && <span className="chip bg-brand-soft text-brand">Notes</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </Layout>
  );
}
