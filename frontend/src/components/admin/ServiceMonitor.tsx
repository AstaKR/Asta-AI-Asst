import { useEffect, useState } from "react";
import { adminApi, type Monitoring } from "../../api";

const labels = {
  login_error: "Sign-in errors",
  translation_error: "Translation errors",
  api_error: "Other API errors",
  web_crash: "Web crashes",
  mobile_crash: "Mobile crashes",
  login_rejected: "Rejected sign-ins",
} satisfies Record<keyof Monitoring["events"], string>;

const clock = (seconds: number) => new Date(seconds * 1000).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});

export function ServiceMonitor() {
  const [data, setData] = useState<Monitoring>();
  const [health, setHealth] = useState<{ database: boolean; cache: boolean } | null>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let alive = true;
    let timer: number;
    let controller: AbortController;
    async function load() {
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 12000);
      const [snapshot, probe] = await Promise.allSettled([
        adminApi.monitoring(controller.signal),
        adminApi.health(controller.signal),
      ]);
      window.clearTimeout(timeout);
      if (!alive) return;
      setHealth(probe.status === "fulfilled" ? probe.value : null);
      setFailed(snapshot.status === "rejected");
      if (snapshot.status === "fulfilled") setData(snapshot.value);
      timer = window.setTimeout(load, 60000);
    }
    void load();
    return () => { alive = false; controller.abort(); window.clearTimeout(timer); };
  }, [revision]);

  const incidents = data && Object.entries(data.events).some(([key, event]) => key !== "login_rejected" && event.count > 0);
  return (
    <section className="mb-6 border-y border-line py-5" aria-label="Service monitor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <h2 className="font-semibold text-ink">Service monitor</h2>
            {health === null && <span className="text-sm text-muted">Health check unavailable</span>}
            {health && (["database", "cache"] as const).map(key => (
              <span className="flex items-center gap-1.5 text-sm" key={key}>
                <span className={`size-2 rounded-full ${health[key] ? "bg-emerald-600" : "bg-red-600"}`} />
                {key === "database" ? "Database" : "Cache"} {health[key] ? "online" : "unavailable"}
              </span>
            ))}
          </div>
          <p className="text-sm text-muted" role="status">
            {failed ? "Monitor unavailable. " : !data ? "Checking service…" : incidents ? "Errors reported. " : "No errors recorded. "}
            {data && `${failed ? "Last snapshot" : "Local time"} · ${clock(data.since)} – ${clock(data.checked)}`}
          </p>
        </div>
        <button type="button" className="btn-secondary" onClick={() => setRevision(n => n + 1)}>Refresh</button>
      </div>
      {data && <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 xl:grid-cols-6">
        {(Object.keys(labels) as (keyof typeof labels)[]).map(key => {
          const {count, last} = data.events[key];
          return <div key={key}>
            <dt className="text-sm text-muted">{labels[key]}</dt>
            <dd className="flex flex-wrap items-baseline gap-2">
              <strong className={`text-2xl tabular-nums ${count && key !== "login_rejected" ? "text-brand" : "text-ink"}`}>{count}</strong>
              {last && <span className="text-xs text-muted">Last {clock(last)}</span>}
            </dd>
          </div>;
        })}
      </dl>}
    </section>
  );
}
