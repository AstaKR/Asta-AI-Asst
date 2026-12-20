import { useCallback, useEffect, useState } from "react";

import { ApiError, businessApi, type BusinessInfo, type BusinessUsage, type BuyablePlan } from "../api";
import { ErrorBanner, Layout, PageHeader } from "../components/Layout";
import { minutesBar, statusNote } from "../lib/business";

const LANGS = [
  { code: "ta", name: "Tamil" },
  { code: "hi", name: "Hindi" },
  { code: "en", name: "English" },
];
const TONE = { ok: "bg-emerald-500", soft: "bg-amber-500", hard: "bg-red-600" } as const;

export function BusinessPage() {
  const [biz, setBiz] = useState<BusinessInfo | null | undefined>(undefined); // undefined = loading, null = none yet
  const [usage, setUsage] = useState<BusinessUsage | null>(null);
  const [plans, setPlans] = useState<BuyablePlan[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const b = await businessApi.me();
      setBiz(b);
      setUsage(await businessApi.usage());
      setPlans(await businessApi.plans());
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setBiz(null);
      else setError(err instanceof ApiError ? err.message : "Could not load your business.");
    }
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <Layout>
      <PageHeader title="Business counter" description="Pair a shared tablet at your counter so staff and customers can talk in Tamil, Hindi and English." />
      <ErrorBanner message={error} />
      {biz === undefined && <p>Loading…</p>}
      {biz === null && <CreateForm onCreated={() => void load()} onError={setError} />}
      {biz && (
        <div className="space-y-8">
          <Overview biz={biz} plans={plans} onError={setError} />
          <Devices biz={biz} usage={usage} onChanged={() => void load()} onError={setError} />
          {biz.role === "owner" && <PinForm onError={setError} />}
          {usage && <UsageTable usage={usage} />}
        </div>
      )}
    </Layout>
  );
}

function CreateForm({ onCreated, onError }: { onCreated: () => void; onError: (m: string) => void }) {
  const [name, setName] = useState("");
  return (
    <form
      className="card max-w-md space-y-3 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        businessApi.create(name.trim()).then(onCreated, (err) => onError(err instanceof ApiError ? err.message : "Could not create the business."));
      }}
    >
      <h2 className="text-xl font-black">Set up your business</h2>
      <input className="field w-full" placeholder="Business name (e.g. Sri Clinic)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Business name" />
      <button className="btn btn-primary" disabled={!name.trim()}>Start 14-day trial</button>
    </form>
  );
}

function Overview({ biz, plans, onError }: { biz: BusinessInfo; plans: BuyablePlan[]; onError: (m: string) => void }) {
  const bar = minutesBar(biz.minutes_used, biz.minutes_cap);
  const subscribe = (code: string) => businessApi.subscribe(code).then((r) => window.open(r.short_url, "_blank", "noopener"), (err) => onError(err instanceof ApiError ? err.message : "Could not start the payment."));
  return (
    <section className="card space-y-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-black">{biz.name}</h2>
        <span className="font-bold">{biz.plan?.name ?? "No plan"}</span>
      </div>
      <p role="status" className={biz.status === "grace" || biz.status === "locked" ? "font-bold text-red-700" : ""}>{statusNote(biz)}</p>
      <div>
        <div className="mb-1 flex justify-between text-sm"><span>Minutes used this month</span><span>{biz.minutes_used} / {biz.minutes_cap}</span></div>
        <div className="h-3 overflow-hidden rounded-full bg-black/10" role="progressbar" aria-valuenow={bar.percent} aria-valuemin={0} aria-valuemax={150}>
          <div className={`h-full ${TONE[bar.tone]}`} style={{ width: `${Math.min(100, bar.percent)}%` }} />
        </div>
        {bar.tone === "soft" && <p className="mt-1 text-sm">You have used this month's minutes. Counters keep working until 150%.</p>}
        {bar.tone === "hard" && <p className="mt-1 text-sm font-bold text-red-700">Counters have stopped for this month. Upgrade to continue.</p>}
      </div>
      {biz.role === "owner" && plans.length === 0 && (biz.status === "locked" || biz.status === "grace") && (
        <p className="text-sm">Online payment is not set up yet. Please contact your administrator to switch on a paid plan.</p>
      )}
      {biz.role === "owner" && plans.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {plans.map((p) => (
            <button key={p.code} className="btn" onClick={() => void subscribe(p.code)}>
              Subscribe: {p.name} · ₹{p.price_inr_month}/month · {p.counter_monthly_minutes} min · {p.counter_devices} tablets
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function Devices({ biz, usage, onChanged, onError }: { biz: BusinessInfo; usage: BusinessUsage | null; onChanged: () => void; onError: (m: string) => void }) {
  const [name, setName] = useState("");
  const [lang, setLang] = useState("ta");
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null);
  const online = new Map((usage?.devices ?? []).map((d) => [d.id, d.online]));
  const fail = (err: unknown) => onError(err instanceof ApiError ? err.message : "Something went wrong.");
  return (
    <section className="card space-y-4 p-5">
      <h2 className="text-xl font-black">Tablets</h2>
      {biz.devices.length === 0 && <p>No tablet is paired yet.</p>}
      <ul className="space-y-2">
        {biz.devices.map((d) => (
          <li key={d.id} className="flex items-center justify-between gap-3">
            <span><span aria-label={online.get(d.id) ? "online" : "offline"} className={`mr-2 inline-block h-3 w-3 rounded-full ${online.get(d.id) ? "bg-emerald-500" : "bg-black/30"}`} />{d.name}</span>
            {biz.role === "owner" && <button className="btn-danger" onClick={() => businessApi.revokeDevice(d.id).then(onChanged, fail)}>Remove</button>}
          </li>
        ))}
      </ul>
      {biz.role === "owner" && (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            businessApi.pairingCode(name.trim(), lang).then((c) => { setCode(c); setName(""); onChanged(); }, fail);
          }}
        >
          <input className="field" placeholder="Tablet name (e.g. Front desk)" value={name} onChange={(e) => setName(e.target.value)} aria-label="Tablet name" />
          <select className="field" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Staff language">{LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select>
          <button className="btn btn-primary" disabled={!name.trim()}>Add tablet</button>
        </form>
      )}
      {code && (
        <p className="rounded-xl border-2 border-current p-4 text-center">
          Type this code on the tablet at <b>{window.location.origin}/counter</b>:
          <span className="block text-4xl font-black tracking-widest" aria-label="Pairing code">{code.code}</span>
          <span className="text-sm">Works once, for 10 minutes (until {new Date(code.expires_at).toLocaleTimeString()}).</span>
        </p>
      )}
    </section>
  );
}

function PinForm({ onError }: { onError: (m: string) => void }) {
  const [pin, setPin] = useState("");
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="card flex flex-wrap items-end gap-3 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        businessApi.setPin(pin).then(() => { setSaved(true); setPin(""); }, (err) => onError(err instanceof ApiError ? err.message : "Could not save the PIN."));
      }}
    >
      <div className="w-full"><h2 className="text-xl font-black">Staff PIN</h2><p className="text-sm">Staff type this on the tablet to open its settings.</p></div>
      <input className="field" type="password" inputMode="numeric" maxLength={6} placeholder="4 to 6 digits" value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, "")); setSaved(false); }} aria-label="New staff PIN" />
      <button className="btn" disabled={pin.length < 4}>Save PIN</button>
      {saved && <span role="status">PIN saved.</span>}
    </form>
  );
}

function UsageTable({ usage }: { usage: BusinessUsage }) {
  return (
    <section className="card space-y-3 p-5">
      <div className="flex items-center justify-between"><h2 className="text-xl font-black">Last 30 days</h2><a className="btn" href={businessApi.csvUrl()}>Download CSV</a></div>
      {usage.days.length === 0 ? (
        <p>No conversations yet.</p>
      ) : (
        <table className="w-full text-left">
          <thead><tr><th>Date</th><th>Minutes</th><th>Conversations</th></tr></thead>
          <tbody>{usage.days.map((d) => <tr key={d.date}><td>{d.date}</td><td>{d.minutes}</td><td>{d.conversations}</td></tr>)}</tbody>
        </table>
      )}
      {usage.languages.length > 0 && <p className="text-sm">Languages: {usage.languages.map((l) => `${l.pair} (${l.count})`).join(", ")}</p>}
    </section>
  );
}
