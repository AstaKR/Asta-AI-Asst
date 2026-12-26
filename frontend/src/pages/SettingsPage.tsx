import { useEffect, useState } from "react";

import { ApiError, api, planApi, type LanguageSelection } from "../api";
import { Link, useLocation } from "react-router-dom";
import { UserPlusIcon, GlobeIcon, ShieldIcon, ChartIcon, MoonIcon, SunIcon } from "../components/Icons";
import { useAuth } from "../auth";
import { LanguagePicker } from "../components/LanguagePicker";
import { Meter } from "../components/admin/Stats";
import { ErrorBanner, Layout, applyTheme, useTheme } from "../components/Layout";
import type { MyPlan, UsageSummary, User } from "../types";

const sections = [
  {id:"account", label:"Profile", icon:UserPlusIcon},
  {id:"preferences", label:"Language & voice", icon:GlobeIcon},
  {id:"security", label:"Security", icon:ShieldIcon},
  {id:"usage", label:"Plan & usage", icon:ChartIcon},
];

export function SettingsPage() {
  const { user, refresh } = useAuth();
  const prefs = user!.preferences;
  const theme = useTheme();
  const {hash} = useLocation();
  const section = sections.find(item => hash === "#" + item.id) ?? sections[0];
  const name = prefs.display_name || user!.username;
  const [saving, setSaving] = useState("");
  const [failed, setFailed] = useState("");
  const [displayName, setDisplayName] = useState(prefs.display_name);
  const [sel, setSel] = useState<LanguageSelection>({
    spoken_language: prefs.spoken_language,
    listen_language: prefs.listen_language,
    voice: prefs.voice,
  });
  const [volume, setVolume] = useState(prefs.original_voice_volume);
  const [subtitles, setSubtitles] = useState(prefs.show_subtitles);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const [usage, setUsage] = useState<UsageSummary | null>();

  useEffect(() => {
    api.usage().then(setUsage).catch(() => setUsage(null));
  }, []);

  const profileDirty = displayName !== prefs.display_name;
  const voiceDirty = sel.spoken_language !== prefs.spoken_language || sel.listen_language !== prefs.listen_language ||
    sel.voice !== prefs.voice || volume !== prefs.original_voice_volume || subtitles !== prefs.show_subtitles;

  async function save(id: string) {
    if (saving) return;
    setSaving(id);
    setSaved("");
    setError("");
    try {
      const updated = await api.savePreferences(id === "account" ? {display_name: displayName.trim()} : {
        ...sel, original_voice_volume: volume, show_subtitles: subtitles,
      });
      if (id === "account") setDisplayName(updated.display_name);
      await refresh();
      setSaved(id);
    } catch (err) {
      setFailed(id);
      setError(err instanceof ApiError ? err.message : "Could not save changes");
    } finally {
      setSaving("");
    }
  }

  function actions(id: string, dirty: boolean) {
    return <div className="space-y-3">
      {failed === id && error && <ErrorBanner message={error} />}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={!!saving || !dirty} onClick={() => void save(id)}>
          {saving === id ? "Saving…" : id === "account" ? "Save name" : "Save preferences"}
        </button>
        <span className="text-sm text-muted" role="status">{dirty ? "Unsaved changes" : saved === id ? "Saved" : ""}</span>
      </div>
    </div>;
  }

  return (
    <Layout wide>
      <div id={section.id} className="mx-auto max-w-5xl scroll-mt-28">
        <h1 className="page-title text-3xl">Settings</h1>
        <div className="mt-6 grid gap-6 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
          <aside className="min-w-0 md:border-r md:border-line md:pr-5">
            <div className="mb-5 flex items-center gap-3">
              <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-brand text-xl font-bold text-white">{Array.from(name)[0]?.toUpperCase()}</span>
              <div className="min-w-0"><p className="truncate font-bold">{name}</p><p className="truncate text-sm text-muted">@{user!.username}</p></div>
            </div>
            <nav aria-label="Settings sections" className="grid grid-cols-2 gap-1 md:grid-cols-1">
              {sections.map(({id,label,icon:Icon}) => (
                <Link to={"#" + id} key={id} aria-current={section.id === id ? "page" : undefined}
                  className="flex min-h-12 items-center gap-2 rounded-xl px-2 text-[13px] font-semibold text-muted hover:bg-subtle aria-[current=page]:bg-brand-soft aria-[current=page]:text-brand md:px-3 md:text-sm">
                  <Icon width={18} height={18} className="shrink-0" />{label}
                  {((id === "account" && profileDirty) || (id === "preferences" && voiceDirty)) && <span className="size-2 shrink-0 rounded-full bg-brand" aria-label="Unsaved changes"/>}
                </Link>
              ))}
            </nav>
          </aside>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <h2 className="page-title mb-5 text-2xl">{section.label}</h2>
            <div hidden={section.id !== "account"}>
              <div className="space-y-3">
                <label className="block">
                  <span className="label">Name shown on calls</span>
                  <input className="field" value={displayName} disabled={!!saving} maxLength={60} onChange={e => setDisplayName(e.target.value)} />
                </label>
                {actions("account", profileDirty)}
              </div>
              <PhoneCard />
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line py-5">
                <div><h3 className="font-bold">Appearance</h3><p className="text-sm text-muted">For this browser</p></div>
                <div className="flex gap-1 rounded-full bg-subtle p-1">
                  {(["light","dark"] as const).map(value => {
                    const Icon = value === "dark" ? MoonIcon : SunIcon;
                    return <button key={value} aria-pressed={theme === value} onClick={() => applyTheme(value)}
                      className="flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold capitalize aria-pressed:bg-surface aria-pressed:text-brand aria-pressed:shadow-sm"><Icon width={16} height={16}/>{value}</button>;
                  })}
                </div>
              </div>
            </div>
            <div hidden={section.id !== "preferences"}>
              <fieldset disabled={!!saving} className="min-w-0 space-y-5">
                <LanguagePicker value={sel} onChange={setSel} />
                <label className="block border-t border-line pt-5">
                  <span className="flex justify-between gap-2 font-semibold">Original voice volume <span className="text-brand">{volume}%</span></span>
                  <span className="text-sm text-muted">How much of the other person’s voice you hear under the translation.</span>
                  <input type="range" min={0} max={100} step={5} value={volume} onChange={e => setVolume(Number(e.target.value))} className="mt-2 h-8 w-full accent-brand" />
                </label>
                <label className="flex min-h-11 items-center justify-between gap-3 font-semibold">
                  Live subtitles on new calls
                  <input className="size-5 accent-brand" type="checkbox" checked={subtitles} onChange={e => setSubtitles(e.target.checked)} />
                </label>
                {actions("preferences", voiceDirty)}
              </fieldset>
            </div>
            <div hidden={section.id !== "security"}>
              <EmailCard />
              <PasswordCard />
              <h3 className="border-t border-line pt-5 font-bold">Call privacy</h3>
              <p className="mt-1 text-sm text-muted">Saving a call requires everyone’s consent. To stop people reaching you by number, remove your mobile number in <Link className="text-brand underline" to="#account">Profile</Link>.</p>
            </div>
            <div hidden={section.id !== "usage"}>
              <PlanCard />
              <h3 className="border-t border-line pt-5 font-bold">Service usage today</h3>
      {usage ? (
        <div className="mt-3 space-y-5">
          <p className="text-sm text-muted">
            Today, across all calls on this server (limits protect the AI budget).
            {!usage.translation_enabled && " AI translation is currently disabled on the server."}
          </p>
          <Meter label="Call time" used={usage.today.call_seconds} limit={usage.daily_limits.call_seconds} unit="s" />
          <Meter label="Speech recognition" used={usage.today.stt_seconds} limit={usage.daily_limits.stt_seconds} unit="s" />
          <Meter label="Translation" used={usage.today.translate_chars} limit={usage.daily_limits.translate_chars} unit="chars" />
          <Meter label="Speech synthesis" used={usage.today.tts_chars} limit={usage.daily_limits.tts_chars} unit="chars" />
          <p className="border-t border-line pt-4 text-sm text-muted">
            Your calls: {usage.mine.calls} · {Math.round(usage.mine.call_seconds / 60)} min · max {Math.round(usage.max_call_duration_seconds / 60)} min per
            call
          </p>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">{usage === undefined ? "Loading usage…" : "Usage is unavailable."}</p>
      )}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}

function PasswordCard() {
  const [open, setOpen] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMsg("");
    try {
      await api.changePassword(oldPassword, newPassword);
      setOldPassword("");
      setNewPassword("");
      setOpen(false);
      setMsg("Password changed.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not change the password");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        <div>
          <p className="eyebrow">Password</p>
          {msg && <p className="mt-1 text-sm text-accent">{msg}</p>}
        </div>
        {!open && (
          <button className="btn-secondary" onClick={() => { setOpen(true); setMsg(""); }}>
            Change password
          </button>
        )}
      </div>
      {open && (
        <form onSubmit={(e) => void submit(e)} className="space-y-3">
          {error && <ErrorBanner message={error} />}
          <label className="block">
            <span className="label">Current password</span>
            <input className="field" type="password" autoComplete="current-password" value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} required />
          </label>
          <label className="block">
            <span className="label">New password (8+ characters)</span>
            <input className="field" type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
          </label>
          <div className="flex flex-wrap gap-3">
            <button className="btn-primary" disabled={busy}>Save password</button>
            <button type="button" className="btn-secondary" onClick={() => { setOpen(false); setOldPassword(""); setNewPassword(""); setError(""); }}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}

function EmailCard() {
  const { user, setUser } = useAuth();
  const [email, setEmail] = useState(user?.email ?? "");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const verified = !!user?.email_verified;

  async function run(fn: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4 pb-6">
      <div>
        <p className="eyebrow">Email</p>
        <p className="mt-1 text-sm text-muted">Confirm your email so you can reset a forgotten password. We send a code to it.</p>
      </div>
      {error && <ErrorBanner message={error} />}
      {verified && email === user?.email ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="font-medium">{user?.email}</span>
          <span className="chip bg-brand-soft text-brand">Confirmed</span>
        </div>
      ) : null}
      {!sentTo ? (
        <div className="space-y-3">
          <label className="block">
            <span className="label">Email address</span>
            <input className="field" type="email" autoComplete="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {!(verified && email === user?.email) && (
            <button
              className="btn-primary"
              disabled={busy || !email.includes("@")}
              onClick={() =>
                void run(async () => {
                  const changed = email.trim().toLowerCase() !== (user?.email ?? "").toLowerCase();
                  setSentTo((await api.requestEmailCode(changed ? email.trim() : undefined)).sent_to);
                }, "Could not send the code")
              }
            >
              {user?.email && email.trim().toLowerCase() === user.email.toLowerCase() ? "Email me a code" : "Save and email me a code"}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted">Code sent to {sentTo}.</p>
          <label className="block">
            <span className="label">6-digit code</span>
            <input className="field" inputMode="numeric" autoComplete="one-time-code" value={code} maxLength={8} onChange={(e) => setCode(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              className="btn-primary"
              disabled={busy || code.trim().length < 4}
              onClick={() =>
                void run(async () => {
                  setUser(await api.verifyEmail(code.trim()));
                  setSentTo("");
                  setCode("");
                }, "Could not verify the code")
              }
            >
              Confirm email
            </button>
            <button className="btn-secondary" disabled={busy} onClick={() => { setSentTo(""); setCode(""); setError(""); }}>
              Change email
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function PhoneCard() {
  const { user, setUser } = useAuth();
  const [number, setNumber] = useState(user?.phone_number ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<User>, fallback: string) {
    setBusy(true);
    setError("");
    try {
      const updated = await fn();
      setUser(updated);
      setNumber(updated.phone_number ?? "");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 space-y-3 border-t border-line py-6">
      <div>
        <h3 className="font-bold">Reach me by phone</h3>
        <p className="mt-1 text-sm text-muted">Optional. People who know your number can call you in Asta Talk. Only one account can use a number.</p>
      </div>
      {error && <ErrorBanner message={error} />}
      <label className="block">
        <span className="label">Mobile number</span>
        <input className="field" type="tel" autoComplete="tel" placeholder="98765 43210" value={number} maxLength={20} onChange={(e) => setNumber(e.target.value)} />
      </label>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn-secondary" disabled={busy || number.trim().length < 8 || number.trim() === user?.phone_number} onClick={() => run(() => api.savePhone(number.trim()), "Could not save the number")}>
          Save number
        </button>
        {user?.phone_number && (
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => run(() => api.removePhone(), "Could not remove the number")}>
            Remove
          </button>
        )}
      </div>
    </section>
  );
}

function PlanCard() {
  const [data, setData] = useState<MyPlan | null>(null);
  useEffect(() => {
    planApi.mine().then(setData).catch(() => undefined);
  }, []);
  if (!data?.plan) return null;
  const { plan, usage } = data;
  return (
    <section className="pb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Your plan</p>
          <h2 className="page-title mt-1 text-[1.35rem]">
            {plan.name} <span className="text-sm font-normal text-muted">· ₹{plan.price_inr_month}/month</span>
          </h2>
          {plan.description && <p className="text-sm text-muted">{plan.description}</p>}
        </div>
        {data.unlimited && <span className="chip bg-brand-soft text-brand">Administrator — no limits</span>}
      </div>
      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <Meter label="Call minutes today" used={usage.call_minutes_today} limit={plan.daily_call_minutes} unit="min" />
        <Meter label="Assistant today" used={usage.assistant_requests_today} limit={plan.daily_assistant_requests} unit="requests" />
        <Meter label="Meetings this month" used={usage.meeting_minutes_this_month} limit={plan.monthly_meeting_minutes} unit="min" />
        {plan.phone_calls && <Meter label="Phone calls today" used={usage.phone_calls_today} limit={plan.daily_phone_calls} unit="calls" />}
      </div>
      {!data.payments && data.plans.length > 1 && <p className="mt-4 text-xs text-muted">To change plan, contact your administrator.</p>}
    </section>
  );
}
