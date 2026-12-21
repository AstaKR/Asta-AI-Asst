import { useEffect, useState } from "react";

import { ApiError, api, planApi, type LanguageSelection } from "../api";
import { useAuth } from "../auth";
import { LanguagePicker } from "../components/LanguagePicker";
import { Meter } from "../components/admin/Stats";
import { ErrorBanner, Layout } from "../components/Layout";
import type { MyPlan, UsageSummary, User } from "../types";

export function SettingsPage() {
  const { user, refresh } = useAuth();
  const prefs = user!.preferences;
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
  const [usage, setUsage] = useState<UsageSummary | null>(null);

  useEffect(() => {
    api.usage().then(setUsage).catch(() => setUsage(null));
  }, []);

  async function save() {
    setSaved("");
    setError("");
    try {
      await api.savePreferences({
        display_name: displayName,
        spoken_language: sel.spoken_language,
        listen_language: sel.listen_language,
        voice: sel.voice ?? "",
        original_voice_volume: volume,
        show_subtitles: subtitles,
      });
      await refresh();
      setSaved("Saved");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save");
    }
  }

  return (
    <Layout>
      <h1 className="page-title text-[clamp(2rem,4.5vw,2.8rem)]">Settings</h1>
      {!user?.phone_number && (
        <div className="mt-6 rounded-xl border-2 border-edge bg-brand-soft p-4 text-sm font-medium text-ink" role="alert">
          Add your mobile number to continue. Friends use it to call you on Asta Talk.
        </div>
      )}
      <PhoneCard />
      <PlanCard />
      <EmailCard />
      <PasswordCard />
      <div className="card mt-6 space-y-6 p-6">
        {error && <ErrorBanner message={error} />}
        <label className="block">
          <span className="label">Name shown on calls</span>
          <input className="field" value={displayName} maxLength={60} onChange={(e) => setDisplayName(e.target.value)} />
        </label>
        <LanguagePicker value={sel} onChange={setSel} />
        <label className="block">
          <span className="label">Default original-voice volume under translation: {volume}%</span>
          <input type="range" min={0} max={100} step={5} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="w-full" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={subtitles} onChange={(e) => setSubtitles(e.target.checked)} /> Show live subtitles by default
        </label>
        <div className="flex items-center gap-3">
          <button className="btn-primary" onClick={() => void save()}>
            Save settings
          </button>
          {saved && <span className="text-sm text-accent">{saved}</span>}
        </div>
      </div>

      <h2 className="page-title mt-10 text-[1.6rem]">Usage</h2>
      {usage ? (
        <div className="card mt-3 space-y-5 p-6">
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
        <p className="mt-3 text-sm text-muted">Usage is unavailable.</p>
      )}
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
    <section className="card mt-6 space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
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
          <div className="flex gap-3">
            <button className="btn-primary" disabled={busy}>Save password</button>
            <button type="button" className="btn-secondary" onClick={() => { setOpen(false); setError(""); }}>Cancel</button>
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
    <section className="card mt-6 space-y-4 p-6">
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
          <div className="flex gap-3">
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
            <button className="btn-secondary" disabled={busy} onClick={() => setSentTo("")}>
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
    <section className="card mt-6 space-y-4 p-6">
      <div>
        <p className="eyebrow">Mobile number</p>
        <p className="mt-1 text-sm text-muted">Save your mobile number so people can call you on Asta Talk by dialling it. Calls to it are free and ring this app. The first account to save a number keeps it.</p>
      </div>
      {error && <ErrorBanner message={error} />}
      <label className="block">
        <span className="label">Mobile number</span>
        <input className="field" type="tel" autoComplete="tel" placeholder="98765 43210" value={number} maxLength={20} onChange={(e) => setNumber(e.target.value)} />
      </label>
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn" disabled={busy || number.trim().length < 8} onClick={() => run(() => api.savePhone(number.trim()), "Could not save the number")}>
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
    <section className="card mt-6 p-6">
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
