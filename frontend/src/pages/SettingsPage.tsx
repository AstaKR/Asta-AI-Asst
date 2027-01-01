import { useEmailCode } from "../lib/useEmailCode";
import { useEffect, useState } from "react";

import { ApiError, api, type LanguageSelection } from "../api";
import { Link, useLocation } from "react-router-dom";
import { UserPlusIcon, GlobeIcon, ShieldIcon, ChartIcon, MoonIcon, SunIcon } from "../components/Icons";
import { useAuth } from "../auth";
import { LanguagePicker } from "../components/LanguagePicker";
import { Meter } from "../components/admin/Stats";
import { PlanCard } from "../components/PlanCard";
import { ErrorBanner, Layout, applyTheme, useTheme } from "../components/Layout";
import type { UsageSummary } from "../types";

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
  const [autoCall, setAutoCall] = useState(prefs.assistant_auto_call ?? false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const [usage, setUsage] = useState<UsageSummary | null>();

  useEffect(() => {
    if (section.id !== "usage" || usage !== undefined) return;
    let active = true;
    api.usage().then(data => { if (active) setUsage(data); }).catch(() => { if (active) setUsage(null); });
    return () => { active = false; };
  }, [section.id, usage]);

  const profileDirty = displayName !== prefs.display_name;
  const voiceDirty = sel.spoken_language !== prefs.spoken_language || sel.listen_language !== prefs.listen_language ||
    sel.voice !== prefs.voice || volume !== prefs.original_voice_volume || subtitles !== prefs.show_subtitles || autoCall !== (prefs.assistant_auto_call ?? false);

  async function save(id: string) {
    if (saving) return;
    setSaving(id);
    setSaved("");
    setError("");
    try {
      const updated = await api.savePreferences(id === "account" ? {display_name: displayName.trim()} : {
        ...sel, original_voice_volume: volume, show_subtitles: subtitles, assistant_auto_call: autoCall,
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
                <label className="block border-t border-line pt-5">
                  <span className="flex min-h-11 items-center justify-between gap-3 font-semibold">
                    Asta calls without asking
                    <input className="size-5 accent-brand" type="checkbox" checked={autoCall} onChange={e => setAutoCall(e.target.checked)} />
                  </span>
                  <span className="text-sm text-muted">{autoCall ? "Say “call Ravi” and the call starts straight away. If more than one Ravi matches, Asta asks first." : "Say “call Ravi” and Asta fills in Dial. You press Call."} Also applies to the mobile app.</span>
                </label>
                {actions("preferences", voiceDirty)}
              </fieldset>
            </div>
            <div hidden={section.id !== "security"}>
              <EmailCard />
              <PasswordCard />
              <h3 className="border-t border-line pt-5 font-bold">Call privacy</h3>
              <p className="mt-1 text-sm text-muted">Saving a call requires everyone’s consent. To stop people reaching you by number, remove your mobile number in <Link className="text-brand underline" to="#account">Profile</Link>.</p>
              <DeleteAccountCard />
            </div>
            <div hidden={section.id !== "usage"}>
              {section.id === "usage" && <PlanCard />}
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

function DeleteAccountCard() {
  const { user, setUser } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (user?.is_staff) return null; // the server refuses it for administrators

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.deleteAccount(password);
      setUser(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the account");
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 space-y-3 border-t border-line pt-5">
      <h3 className="font-bold">Delete account</h3>
      <p className="text-sm text-muted">Removes your profile, contacts, meetings, recordings and paid days for good. <Link className="text-brand underline" to="/delete-account">What is removed</Link></p>
      {!open ? <button className="btn-ghost text-danger" onClick={() => setOpen(true)}>Delete my account</button> : (
        <form onSubmit={e => void submit(e)} className="space-y-3">
          {error && <ErrorBanner message={error} />}
          <label className="block">
            <span className="label">Enter your password to confirm. This cannot be undone.</span>
            <input autoFocus className="field" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />
          </label>
          <div className="flex flex-wrap gap-3">
            <button className="btn-danger" disabled={busy || !password}>{busy ? "Deleting…" : "Delete for good"}</button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => { setOpen(false); setPassword(""); setError(""); }}>Cancel</button>
          </div>
        </form>
      )}
    </section>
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
  const [email, setEmail] = useState(user?.email_verification?.email ?? user?.email ?? "");
  const otp = useEmailCode(user?.email_verification);
  const { sentTo, code } = otp;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const verified = !!user?.email_verified;

  const send = () => run(async () => {
    otp.begin(await api.requestEmailCode(email.trim()));
  }, "Could not send the code");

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
        <p className="mt-1 text-sm text-muted">{user?.email_verified ? "Your current recovery email stays active until you confirm a new address." : "Confirm your email to recover your account if you forget your password."}</p>
      </div>
      {error && <ErrorBanner message={error} />}
      {verified ? (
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
              onClick={send}
            >
              {user?.email && email.trim().toLowerCase() === user.email.toLowerCase() ? "Email me a code" : "Send verification code"}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted">Code sent to {sentTo}.</p>
          <label className="block">
            <span className="block text-sm text-muted mb-2" role="status">{otp.hint}</span>
              <span className="label">Email code</span>
            <input className="field" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => otp.enter(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-3">
            <button
              className="btn-primary"
              disabled={busy || otp.expired || code.trim().length < 4}
              onClick={() =>
                void run(async () => {
                  const updated = await api.verifyEmail(code.trim());
                  setUser(updated);
                  setEmail(updated.email ?? "");
                  otp.begin();

                }, "Could not verify the code")
              }
            >
              Confirm email
            </button>
            <button type="button" className="btn-secondary" disabled={busy || otp.wait > 0} onClick={send}>{otp.resendLabel}</button>
            <button className="btn-secondary" disabled={busy} onClick={() => { otp.begin();  setError(""); }}>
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
  const current = user?.phone_number;
  const hint = user?.unverified_phone;
  const enabled = user?.phone_verification_enabled;
  const [number, setNumber] = useState(hint ?? "");
  const [editing, setEditing] = useState(false);
  const [sent, setSent] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setSeconds(s => Math.max(0,s-1)),1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  async function run(action: "send" | "confirm" | "remove") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "send") {
        const result = await api.requestPhoneCode(number.trim());
        setSent(result.sent_to);
        setSeconds(60);
      } else {
        const updated = action === "confirm" ? await api.verifyPhone(sent,code) : await api.removePhone();
        setUser(updated);
        setNumber("");
        setEditing(false);
        setSent("");
      }
      setCode("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update your number. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 space-y-4 border-t border-line py-6" aria-label="Phone verification">
      <h3 className="font-bold">Reach me by phone</h3>
      {current && <p className="text-sm font-semibold text-accent" role="status">Verified · {current}</p>}
      {hint && <p className="text-sm text-muted">{hint} is unverified. Calls to this number are off.</p>}
      {error && <ErrorBanner message={error} />}
      {!enabled ? <p className="text-sm text-muted">SMS verification is unavailable. Friends can call you by username.</p> : current && !editing ? <button className="btn-secondary mr-2" onClick={() => setEditing(true)}>Change number</button> :
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); void run(sent ? "confirm" : "send"); }}>
          {sent ? <>
            <p role="status" className="text-sm text-muted">Enter the SMS code sent to {sent}. It expires within 10 minutes.</p>
            <label className="block">
              <span className="label">SMS code</span>
              <input autoFocus className="field" autoComplete="one-time-code" inputMode="numeric" maxLength={10} value={code} onChange={e => setCode(e.target.value.replace(/\D/g,""))} required />
            </label>
            <div className="flex flex-wrap gap-2">
              <button className="btn-primary" disabled={busy || code.length < 4}>Verify number</button>
              <button type="button" className="btn-ghost" disabled={busy || seconds > 0} onClick={() => void run("send")}>{seconds ? "Resend in " + seconds + "s" : "Resend code"}</button>
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => { setSent(""); setCode(""); setError(""); }}>Edit number</button>
            </div>
          </> : <>
            <label className="block">
              <span className="label">{current ? "New mobile number" : "Mobile number (optional)"}</span>
              <input className="field" autoComplete="tel" type="tel" maxLength={20} value={number} required disabled={busy} placeholder="+91 98765 43210" onChange={e => setNumber(e.target.value)} />
            </label>
            <p className="text-sm text-muted">We send your number to Twilio for SMS verification. Once verified, people with your number can find and call you in Asta Talk.</p>
            <button className="btn-primary" disabled={busy || number.trim().length < 8 || number.trim() === current}>{busy ? "Please wait…" : "Send SMS code"}</button>
          </>}
        </form>}
      {editing && <button className="btn-ghost" disabled={busy} onClick={() => { setEditing(false); setNumber(""); setSent(""); setCode(""); setError(""); }}>Back</button>}
      {!editing && (current || hint) && <button className="btn-ghost text-danger" disabled={busy} onClick={() => {
        if (window.confirm("Remove the saved number and cancel any pending verification?")) void run("remove");
      }}>Remove saved number</button>}
    </section>
  );
}

