import { useEmailCode } from "../lib/useEmailCode";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";

import { ApiError, api } from "../api";
import { useAuth } from "../auth";
import { ErrorBanner } from "../components/ErrorBanner";
import { Companion } from "../components/Companion";
import { SpeakerPortrait } from "../components/SpeakerPortrait";
import "./access.css";

function safeNext(next: string | null): string {
  // Only allow in-app relative paths (prevents open redirects).
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/start";
}

export function LoginPage() {
  const { user, setUser } = useAuth();
  const [params] = useSearchParams();
  const [mode, setMode] = useState<"login" | "register" | "reset">("login");
  const [visible, setVisible] = useState(false);
  const [justRegistered, setJustRegistered] = useState(false);
  const [notice, setNotice] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // New accounts go to Settings first so they can confirm their email (needed to reset a forgotten password).
  if (user) return <Navigate to={justRegistered ? "/settings#security" : safeNext(params.get("next"))} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "login") {
        setUser(await api.login(username.trim(), password));
      } else {
        const created = await api.register(username.trim(), password, email.trim(), displayName.trim());
        setJustRegistered(true);
        setUser(created);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="access">
      <header>
        <Link to="/" className="flex items-center gap-2 font-bold text-xl"><img src="/favicon.svg" width="34" height="34" alt="" />Asta Talk</Link>
        <Link to="/how-it-works" className="text-sm font-semibold">How it works</Link>
      </header>
      <aside className="access-story">
        <div className="access-scene" aria-hidden="true">
          <svg viewBox="0 0 540 300" fill="none" className="access-orbit">
            <path d="M65 225Q270 -90 475 225" stroke="currentColor" strokeWidth="2" strokeDasharray="5 9"/>
            {[8,20,12,32,52,26,14,38,58,21,32,13,8].map((h,i) =>
              <path key={i} d={`M${204+i*11} ${220-h/2}v${h}`} stroke={i<6?"#e57854":"#7264e7"} strokeWidth="6" strokeLinecap="round" style={{animationDelay:-i*.16+"s"}}/>)}
          </svg>
          <div className="access-person"><span lang="ta">வணக்கம்!</span><SpeakerPortrait bun /></div>
          <Companion busy={busy} focused={Boolean(username)} />
          <div className="access-person"><span lang="hi">नमस्ते!</span><SpeakerPortrait bun={false} /></div>
        </div>
        <h2>Two languages.<br/>One conversation.</h2>
        <p>Speak in Tamil, Hindi, English or 8 more languages. Asta translates as you take turns.</p>
      </aside>
      <div className="access-form">
        <h1>{mode === "login" ? "Welcome back" : mode === "register" ? "Create your account" : "Reset your password"}</h1>
        {mode !== "reset" && (
          <p className="access-switch">{mode === "login" ? "New to Asta Talk? " : "Already have an account? "}
            <button type="button" disabled={busy} onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setError(""); setVisible(false); setNotice(""); setPassword("");
            }}>{mode === "login" ? "Create account" : "Sign in"}</button>
          </p>
        )}
        {notice && <p role="status" className="my-4 text-accent">{notice}</p>}
        {mode === "reset" && (
          <ResetPasswordForm
            onBack={() => setMode("login")}
            onDone={() => {
              setPassword("");
              setMode("login");
              setNotice("Password changed. Sign in with your new password.");
            }}
          />
        )}
        {mode !== "reset" && <form onSubmit={submit} className="space-y-4">
          {error && <ErrorBanner message={error} />}
          <label className="block">
            <span className="access-label">Username</span>
            <input className="access-input" autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={(e) => setUsername(e.target.value)} required />
          </label>
          {mode === "register" && (
            <div className="access-register">
              <label className="block">
                <span className="access-label">Email</span>
                <input className="access-input" type="email" autoComplete="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} required />
              </label>
              <label className="block">
                <span className="access-label">Display name (optional)</span>
                <input className="access-input" value={displayName} maxLength={60} onChange={(e) => setDisplayName(e.target.value)} />
              </label>
            </div>
          )}
          <label className="block">
            <span className="access-label">Password {mode === "register" && <small>8 or more characters</small>}</span>
            <input
              className="access-input"
              type={visible ? "text" : "password"}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              minLength={mode === "register" ? 8 : 1}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <div className="access-options">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold">
              <input type="checkbox" className="size-5 accent-neel" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
              Show password
            </label>
            {mode === "login" && (
              <button type="button" disabled={busy} onClick={() => { setPassword(""); setVisible(false); setError(""); setMode("reset"); }}>
                Forgot password?
              </button>
            )}
          </div>
          {mode === "register" && (
            <p className="text-sm text-muted">
              By creating an account you agree to the <Link className="font-semibold underline" to="/terms">Terms</Link> and <Link className="font-semibold underline" to="/privacy">Privacy policy</Link>.
            </p>
          )}
          <button className="access-submit" disabled={busy}>
            {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>}
      </div>
    </main>
  );
}

function ResetPasswordForm({ onBack, onDone }: { onBack: () => void; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const otp = useEmailCode();
  const { code, sentTo } = otp;
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const send = () => run(async () => {
    otp.begin(await api.requestPasswordReset(email.trim()));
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
    <form className="mt-5 space-y-4" onSubmit={e => {
        e.preventDefault();
        if (busy) return;
        if (!sentTo) return void send();
        if (!otp.expired && code.length >= 4 && password.length >= 8) {
          void run(async () => { await api.confirmPasswordReset(email.trim(), code, password); onDone(); }, "Could not reset the password");
        }
      }}>
      {error && <ErrorBanner message={error} />}
      {!sentTo ? (
        <>
          <p className="text-sm text-muted">
            Enter your confirmed recovery email. If you never confirmed one, contact an administrator.
          </p>
          <label className="block">
            <span className="access-label">Email</span>
            <input className="access-input" type="email" required autoComplete="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <button
            className="access-submit"
            disabled={busy || !email.includes("@")}
          >
            Send code
          </button>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">If that email is confirmed on an account, a code was sent to {sentTo}.</p>
          <label className="block">
            <span className="block text-sm text-muted mb-2" role="status">{otp.hint}</span>
            <span className="access-label">Email code</span>
            <input className="access-input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => otp.enter(e.target.value)} />
          </label>
          <label className="block">
            <span className="access-label">New password</span>
            <input className="access-input" type={visible ? "text" : "password"} autoComplete="new-password" maxLength={128} minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label className="flex gap-2 items-center text-sm">
            <input type="checkbox" checked={visible} onChange={e => setVisible(e.target.checked)} /> Show password
          </label>
          <button
            className="access-submit"
            disabled={busy || otp.expired || code.trim().length < 4 || password.length < 8}
          >
            Set new password
          </button>
          <button type="button" className="btn-secondary" disabled={busy || otp.wait > 0} onClick={send}>{otp.resendLabel}</button>
          <button className="min-h-11 w-full text-[0.95rem] font-semibold text-muted underline underline-offset-4 hover:text-chai" type="button" disabled={busy} onClick={() => { otp.begin(); setError(""); setVisible(false); setPassword(""); }}>
            Use a different email
          </button>
        </>
      )}
      <button className="min-h-11 w-full text-[0.95rem] font-semibold text-muted underline underline-offset-4 hover:text-chai" type="button" disabled={busy} onClick={onBack}>
        Back to sign in
      </button>
    </form>
  );
}
