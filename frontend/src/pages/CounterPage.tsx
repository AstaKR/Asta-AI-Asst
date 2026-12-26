import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { ApiError } from "../api";
import { MicIcon, SettingsIcon, SpeakerIcon } from "../components/Icons";
import type { QuickResult } from "../api";
import { counterApi, counterToken, type CounterConfig } from "../counterApi";
import { createIdleTimer } from "../lib/counterIdle";
import { counterReducer, createSessionGuard, type Line } from "../lib/counterState";
import { pickRecorderFormat } from "../lib/meetings";
import { openMic, recordClip, releaseMic, startTurnLoop } from "../lib/mic";

/** The shared counter tablet: pair once, then staff and customers talk through it. Nothing said here is stored. */

const TILES = [
  { code: "ta", native: "தமிழ்", name: "Tamil" },
  { code: "hi", native: "हिन्दी", name: "Hindi" },
  { code: "en", native: "English", name: "English" },
];
const TILE_BG: Record<string, string> = { ta: "bg-saffron", hi: "bg-mist", en: "bg-butter" };
/** Shown to customers: their voice and text leave the tablet to be translated, and nothing is kept here. */
const AI_NOTICE = "To translate, your voice and text are sent to an AI service. Nothing you say is saved on this tablet.";
const nameOf = (code: string) => TILES.find((t) => t.code === code)?.name ?? code;

interface Settings {
  staffLanguage: string;
  voice: boolean;
  textPx: number;
  idleSec: number;
}
const SETTINGS_KEY = "asta.counter.settings";
function loadSettings(): Partial<Settings> {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function CounterPage() {
  const [state, dispatch] = useReducer(counterReducer, { phase: counterToken.get() ? "idle" : "unpaired" });
  const [config, setConfig] = useState<CounterConfig | null>(null);
  const [overrides, setOverrides] = useState<Partial<Settings>>(loadSettings);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [recording, setRecording] = useState<"staff" | "customer" | "auto" | null>(null);
  const [handsFree, setHandsFree] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const nextId = useRef(1);
  const player = useRef<HTMLAudioElement | null>(null);
  const idle = useRef<ReturnType<typeof createIdleTimer> | null>(null);
  const session = useRef(createSessionGuard());

  const settings: Settings = {
    staffLanguage: overrides.staffLanguage ?? config?.staff_language ?? "en",
    voice: overrides.voice ?? true,
    textPx: overrides.textPx ?? 32,
    idleSec: overrides.idleSec ?? 90,
  };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const language = state.phase === "conversation" ? state.language : "";
  const languageRef = useRef(language);
  languageRef.current = language;

  const fail = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      counterToken.clear();
      setConfig(null);
      dispatch({ type: "unpaired" });
    } else if (err instanceof ApiError && err.code === "business_locked") {
      dispatch({ type: "locked" });
    } else {
      setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
    }
  }, []);

  const applyStatus = useCallback((status: CounterConfig["status"]) => dispatch({ type: status === "locked" ? "locked" : "unlocked" }), []);

  const refresh = useCallback(async () => {
    try {
      const c = await counterApi.config();
      setError("");
      setConfig(c);
      applyStatus(c.status);
    } catch (err) {
      fail(err);
    }
  }, [applyStatus, fail]);

  // Load config once paired, then check in every minute (also keeps the owner's "online" dot green).
  useEffect(() => {
    if (state.phase === "unpaired") return;
    if (!config) void refresh();
    const id = setInterval(() => {
      counterApi.heartbeat().then((h) => {
        applyStatus(h.status);
        setConfig((c) => (c ? { ...c, status: h.status, soft_cap_reached: h.soft_cap_reached } : c));
      }, fail);
    }, 60_000);
    return () => clearInterval(id);
  }, [state.phase === "unpaired"]); // eslint-disable-line react-hooks/exhaustive-deps

  // Idle auto-reset, a touch anywhere keeps the conversation alive, and leaving the page clears it.
  useEffect(() => {
    const timer = createIdleTimer({ idleMs: settings.idleSec * 1000, countdownMs: 10_000, onCountdown: setCountdown, onReset: () => dispatch({ type: "reset" }) });
    idle.current = timer;
    const poke = () => timer.poke();
    const hide = () => document.hidden && dispatch({ type: "reset" });
    window.addEventListener("pointerdown", poke);
    window.addEventListener("keydown", poke);
    document.addEventListener("visibilitychange", hide);
    return () => {
      timer.stop();
      window.removeEventListener("pointerdown", poke);
      window.removeEventListener("keydown", poke);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [settings.idleSec]);

  // A new customer (or a lock) always starts from a quiet tablet.
  useEffect(() => {
    // Anything still in flight belongs to the previous customer: invalidate it and silence the voice.
    session.current.bump();
    if (state.phase !== "conversation") {
      setHandsFree(false);
      setBusy(false);
      setError("");
      player.current?.pause();
      player.current = null;
    }
  }, [state.phase]);

  const play = useCallback((r: Pick<QuickResult, "audio" | "audio_mime">): Promise<void> => {
    if (!r.audio) return Promise.resolve();
    player.current?.pause();
    const el = new Audio(`data:${r.audio_mime ?? "audio/wav"};base64,${r.audio}`);
    player.current = el;
    return new Promise((resolve) => {
      el.onended = () => resolve();
      el.onerror = () => resolve();
      el.onpause = () => resolve();
      el.play().catch(() => resolve());
    });
  }, []);

  const speak = useCallback(
    async (text: string, lang: string) => {
      const started = session.current.current();
      try {
        const v = await counterApi.speak({ text, language: lang });
        if (session.current.isCurrent(started)) await play(v);
      } catch {
        /* voice is optional: the text stays on screen */
      }
    },
    [play],
  );

  /** `side` = who spoke (hold-to-talk); undefined = decide from the language heard (hands-free). */
  const handleResult = useCallback(
    async (r: QuickResult, side?: "staff" | "customer") => {
      const staff = settingsRef.current.staffLanguage;
      const who = side ?? (r.source_language === staff ? "staff" : "customer");
      dispatch({ type: "addLine", line: { id: nextId.current++, side: who, original: r.original, translated: r.translation } });
      setError("");
      idle.current?.poke();
      // Wait for the voice to finish so hands-free listening never hears the tablet's own speech.
      if (settingsRef.current.voice && r.translation) await speak(r.translation, r.target_language);
    },
    [speak],
  );

  const send = useCallback(
    async (blob: Blob, ext: string, side?: "staff" | "customer") => {
      const staff = settingsRef.current.staffLanguage;
      const customer = languageRef.current;
      const started = session.current.current();
      if (!customer) return;
      setBusy(true);
      try {
        const fields = side
          ? { source_language: side === "staff" ? staff : customer, target_language: side === "staff" ? customer : staff, speak: false }
          : { source_language: "auto", target_language: customer, speak: false, pair: `${staff},${customer}` };
        const r = await counterApi.speech(blob, `speech.${ext}`, fields);
        if (session.current.isCurrent(started)) await handleResult(r, side);
      } catch (err) {
        if (session.current.isCurrent(started)) fail(err);
      } finally {
        if (session.current.isCurrent(started)) setBusy(false);
      }
    },
    [fail, handleResult],
  );

  const sendText = async (text: string, side: "staff" | "customer") => {
    const staff = settings.staffLanguage;
    const started = session.current.current();
    setBusy(true);
    try {
      const r = await counterApi.translate({ text, source_language: side === "staff" ? staff : language, target_language: side === "staff" ? language : staff, speak: false });
      if (session.current.isCurrent(started)) await handleResult(r, side);
    } catch (err) {
      if (session.current.isCurrent(started)) fail(err);
    } finally {
      if (session.current.isCurrent(started)) setBusy(false);
    }
  };

  // ---- microphone ----
  const format = typeof MediaRecorder !== "undefined" ? pickRecorderFormat((m) => MediaRecorder.isTypeSupported(m)) : null;
  const stream = useRef<MediaStream | null>(null);
  const clip = useRef<ReturnType<typeof recordClip> | null>(null);
  const loop = useRef<{ stop(): void } | null>(null);

  const micRequest = useRef(0);
  const feed = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [state, busy]);

  const stopMic = useCallback(() => {
    micRequest.current++;
    pressed.current = null;
    loop.current?.stop();
    loop.current = null;
    clip.current?.stop();
    clip.current = null;
    releaseMic(stream.current);
    stream.current = null;
    setRecording(null);
  }, []);
  useEffect(() => stopMic, [stopMic]);
  useEffect(() => {
    if (state.phase !== "conversation") stopMic();
  }, [state.phase, stopMic]);

  async function micStream(): Promise<MediaStream | null> {
    if (stream.current) return stream.current;
    const request = ++micRequest.current;
    try {
      const opened = await openMic();
      if (request !== micRequest.current) {
        releaseMic(opened);
        return null;
      }
      stream.current = opened;
      return opened;
    } catch {
      if (request !== micRequest.current) return null;
      pressed.current = null;
      setError("Microphone access was blocked. Allow the microphone for this site.");
      return null;
    }
  }

  const pressed = useRef<"staff" | "customer" | null>(null);

  async function holdStart(side: "staff" | "customer") {
    if (!format || busy || pressed.current || clip.current) return;
    pressed.current = side;
    const s = await micStream();
    // The finger may have lifted while the permission prompt was open: then there is nothing to record.
    if (!s || pressed.current !== side) return;
    clip.current = recordClip(s, format.mime);
    setRecording(side);
  }

  async function holdEnd(side: "staff" | "customer") {
    if (pressed.current !== side) return;
    pressed.current = null;
    const started = session.current.current();
    const c = clip.current;
    if (!c || !format) {
      stopMic();
      return;
    }
    clip.current = null;
    c.stop();
    releaseMic(stream.current);
    stream.current = null;
    setRecording(null);
    const blob = await c.done;
    if (blob && session.current.isCurrent(started)) await send(blob, format.ext, side);
  }

  async function toggleHandsFree() {
    if (handsFree) {
      stopMic();
      setHandsFree(false);
      return;
    }
    if (!format || pressed.current) return;
    const s = await micStream();
    if (!s) return;
    loop.current = startTurnLoop(s, format.mime, (blob) => send(blob, format.ext), { onSpeaking: (on) => setRecording(on ? "auto" : null) });
    setHandsFree(true);
  }

  // ---- screens ----
  if (state.phase === "unpaired") return <PairScreen onPaired={() => { dispatch({ type: "paired" }); void refresh(); }} />;

  if (state.phase === "locked")
    return (
      <Frame>
        <div className="card m-auto max-w-xl space-y-4 p-8 text-center">
          <h1 className="page-title text-[2.2rem]">This counter is paused</h1>
          <p className="text-lg">Please ask the owner to renew the plan, then check again.</p>
          <button className="btn btn-primary" onClick={() => void refresh()}>Check again</button>
        </div>
      </Frame>
    );

  if (!config) return (
    <Frame>
      <div className="card m-auto max-w-md space-y-4 p-6 text-center">
        <p role="status">{error || "Connecting to your counter…"}</p>
        {error && <button className="btn-primary" onClick={() => void refresh()}>Try again</button>}
      </div>
    </Frame>
  );

  const customerTiles = TILES.filter((t) => t.code !== settings.staffLanguage);

  return (
    <Frame night={state.phase === "conversation"}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-edge bg-surface px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <img src="/favicon.svg" alt="" width={34} height={34} className="h-[34px] w-[34px] rounded-xl border-2 border-edge shadow-[2px_2px_0_var(--color-shadow)]" />
          <div className="page-title text-[1.4rem] [overflow-wrap:anywhere]">{config?.business.name ?? "Counter"}</div>
        </div>
        <div className="flex items-center gap-2">
          {config?.soft_cap_reached && <span className="rounded-full bg-saffron px-3 py-1 text-sm font-bold text-[#1c1712]">Monthly minutes almost used</span>}
          {state.phase === "conversation" && <button className="btn-secondary" onClick={() => dispatch({ type: "reset" })}>New customer</button>}
          <button className="btn-secondary !w-11 !px-0" aria-label="Settings" onClick={() => setShowSettings(true)}><SettingsIcon width={22} height={22} /></button>
        </div>
      </header>

      {state.phase === "idle" && (
        <div className="m-auto w-full max-w-3xl space-y-6 p-6 text-center">
          <p className="wm-hand text-[1.4rem] text-neon">வணக்கம் · नमस्ते · Welcome</p>
          <h1 className="page-title text-[clamp(2.2rem,5vw,3.4rem)]">Choose your language</h1>
          <div className="grid gap-5 sm:grid-cols-2">
            {customerTiles.map((t) => (
              <button
                key={t.code}
                className={`rounded-3xl border-[2.5px] border-edge p-8 text-[#1c1712] shadow-[var(--shadow-card)] transition active:translate-x-1 active:translate-y-1 active:shadow-none ${TILE_BG[t.code] ?? "bg-blush"}`}
                onClick={() => dispatch({ type: "pickLanguage", code: t.code })}
              >
                <span className={`block text-4xl sm:text-6xl font-black ${t.code === "ta" ? "wm-tamil" : t.code === "hi" ? "wm-deva" : "font-display"}`}>{t.native}</span>
                <span className="mt-2 block text-lg font-bold opacity-75">{t.name}</span>
              </button>
            ))}
          </div>
          <p className="mx-auto max-w-xl text-sm text-muted">{AI_NOTICE}</p>
        </div>
      )}

      {state.phase === "conversation" && (
        <>
          <ol ref={feed} className="min-h-28 [overflow-wrap:anywhere] pt-4 flex-1 space-y-3 overflow-y-auto px-4 pb-4" aria-live="polite">
            {state.lines.map((l) => (
              <LineView key={l.id} line={l} px={settings.textPx} staff={settings.staffLanguage} customer={state.language} onSpeak={(text, lang) => void speak(text, lang)} />
            ))}
            {state.lines.length === 0 && !busy && (
              <li className="mx-auto max-w-xl py-16 text-center">
                <p className="wm-hand text-[1.5rem] text-muted">Hold a button and speak. The other person hears it in their language.</p>
                <p className="mt-4 text-sm text-muted">{AI_NOTICE}</p>
              </li>
            )}
            {busy && <li className="text-lg text-muted">Translating…</li>}
          </ol>
          {error && <p role="alert" className="mx-4 rounded-xl border-2 border-danger bg-danger-soft px-4 py-3 text-lg font-bold text-danger">{error}</p>}
          {countdown !== null && <p className="mx-4 rounded-xl bg-saffron px-4 py-2 text-center text-lg font-black text-[#1c1712]">Starting over in {countdown}… touch the screen to stay</p>}
          <div className="grid grid-cols-2 gap-3 border-t-[2.5px] border-edge bg-surface/80 p-4">
            {(["staff", "customer"] as const).map((side) => (
              <button
                key={side}
                disabled={busy || handsFree || !format}
                className={`rounded-3xl border-[2.5px] border-edge touch-none p-3 text-base sm:p-6 sm:text-xl font-black shadow-[3px_3px_0_var(--color-shadow)] select-none active:translate-x-0.5 active:translate-y-0.5 active:shadow-none disabled:opacity-50 ${recording === side ? "bg-saffron text-[#1c1712]" : side === "staff" ? "bg-[var(--bubble-mine)] text-[var(--bubble-mine-ink)]" : "bg-[var(--bubble-theirs)] text-[var(--bubble-theirs-ink)]"}`}
                onPointerDown={() => void holdStart(side)}
                onPointerUp={() => void holdEnd(side)}
                onPointerLeave={() => void holdEnd(side)}
                onPointerCancel={() => { if (pressed.current === side) stopMic(); }}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    if (!e.repeat) void holdStart(side);
                  }
                }}
                onKeyUp={(e) => {
                  if (e.key === " " || e.key === "Enter") void holdEnd(side);
                }}
                onBlur={() => { if (pressed.current === side) stopMic(); }}
              >
                <MicIcon width={22} height={22} className="mr-2 inline-block align-[-3px]" />
                {side === "staff" ? `Staff · ${nameOf(settings.staffLanguage)}` : `Customer · ${nameOf(state.language)}`}
                <span className="block text-sm font-normal">{recording === side ? "Listening… let go to send" : "Hold to talk"}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3 px-4 pb-4">
            <label className="flex items-center gap-2 text-lg font-bold">
              <input type="checkbox" checked={handsFree} onChange={() => void toggleHandsFree()} className="size-5" disabled={!format || (recording !== null && !handsFree)} /> Hands-free {recording === "auto" && "· listening"}
            </label>
            <TypeBox disabled={busy} onSend={(text, side) => void sendText(text, side)} />
          </div>
        </>
      )}

      {showSettings && (
        <SettingsPanel
          settings={settings}
          onClose={() => setShowSettings(false)}
          onChange={(next) => {
            const merged = { ...overrides, ...next };
            setOverrides(merged);
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
          }}
          onUnpair={async (pin) => {
            try {
              await counterApi.unpair(pin);
            } catch (err) {
              if (!(err instanceof ApiError && err.status === 401)) {
                setError(err instanceof ApiError ? err.message : "Could not unpair. Try again.");
                return;
              }
            }
            stopMic();
            counterToken.clear();
            localStorage.removeItem(SETTINGS_KEY);
            setOverrides({});
            setConfig(null);
            setShowSettings(false);
            dispatch({ type: "unpaired" });
          }}
        />
      )}
    </Frame>
  );
}

function Frame({ children, night = false }: { children: React.ReactNode; night?: boolean }) {
  return <main className={`${night ? "call-night h-dvh overflow-auto" : ""} flex min-h-dvh flex-col bg-canvas text-ink`}>{children}</main>;
}

function LineView({ line, px, staff, customer, onSpeak }: { line: Line; px: number; staff: string; customer: string; onSpeak: (text: string, lang: string) => void }) {
  const mine = line.side === "staff";
  const targetLang = mine ? customer : staff;
  return (
    <li className={`rounded-3xl border-2 border-edge p-4 shadow-[3px_3px_0_var(--color-shadow)] ${mine ? "bg-[var(--bubble-mine)] text-[var(--bubble-mine-ink)]" : "bg-[var(--bubble-theirs)] text-[var(--bubble-theirs-ink)]"}`}>
      <div className="text-sm font-bold uppercase opacity-70">{mine ? "Staff" : "Customer"} said</div>
      <div style={{ fontSize: px * 0.6 }} className="opacity-80">{line.original}</div>
      <div className="mt-1 flex items-start justify-between gap-3">
        <div style={{ fontSize: px }} className="font-black leading-tight">{line.translated}</div>
        <button className="btn-secondary shrink-0" aria-label="Play voice" onClick={() => onSpeak(line.translated, targetLang)}><SpeakerIcon width={22} height={22} /></button>
      </div>
    </li>
  );
}

function TypeBox({ disabled, onSend }: { disabled: boolean; onSend: (text: string, side: "staff" | "customer") => void }) {
  const [text, setText] = useState("");
  const go = (side: "staff" | "customer") => {
    if (!text.trim()) return;
    onSend(text.trim(), side);
    setText("");
  };
  return (
    <div className="grid min-w-64 flex-1 grid-cols-2 gap-2 sm:flex">
      <input className="wm-field col-span-2 min-w-0 flex-1 !py-2 text-lg" aria-label="Text to translate" placeholder="Or type here…" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn-secondary" disabled={disabled} onClick={() => go("staff")}>As staff</button>
      <button className="btn-secondary" disabled={disabled} onClick={() => go("customer")}>As customer</button>
    </div>
  );
}

function PairScreen({ onPaired }: { onPaired: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function pair() {
    setBusy(true);
    setError("");
    try {
      const res = await counterApi.pair(code.trim());
      counterToken.set(res.token);
      onPaired();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not pair. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Frame>
      <div className="card m-auto w-full max-w-md space-y-4 p-8 text-center">
        <img src="/favicon.svg" alt="" width={56} height={56} className="mx-auto h-14 w-14 rounded-2xl border-2 border-edge shadow-[3px_3px_0_var(--color-shadow)]" />
        <h1 className="page-title text-[2.2rem]">Set up this tablet</h1>
        <p className="text-lg">In the Business page on your phone or computer choose “Add tablet”, then type the 8-letter code here.</p>
        <input
          className="wm-field w-full text-center font-mono text-3xl font-black tracking-[0.3em] uppercase"
          maxLength={8}
          autoCapitalize="characters"
          autoComplete="off"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          aria-label="Pairing code"
        />
        {error && <p role="alert" className="font-bold text-danger">{error}</p>}
        <button className="btn btn-primary w-full" disabled={busy || code.trim().length < 8} onClick={() => void pair()}>{busy ? "Pairing…" : "Pair tablet"}</button>
      </div>
    </Frame>
  );
}

function SettingsPanel({ settings, onChange, onClose, onUnpair }: { settings: Settings; onChange: (s: Partial<Settings>) => void; onClose: () => void; onUnpair: (pin: string) => void | Promise<void> }) {
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  async function unlock() {
    try {
      await counterApi.verifyPin(pin);
      setUnlocked(true);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not check the PIN.");
    }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Counter settings">
      <div className="card w-full max-w-md space-y-4 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-black">Staff settings</h2>
          <button className="btn-secondary" onClick={onClose}>Close</button>
        </div>
        {!unlocked ? (
          <div className="space-y-3">
            <input className="w-full wm-field text-center text-2xl tracking-widest" type="password" inputMode="numeric" maxLength={6} placeholder="Staff PIN" aria-label="Staff PIN" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
            {error && <p role="alert" className="font-bold text-danger">{error}</p>}
            <button className="btn btn-primary w-full" disabled={pin.length < 4} onClick={() => void unlock()}>Unlock</button>
          </div>
        ) : (
          <div className="space-y-3 text-lg">
            <label className="flex items-center justify-between gap-3">Staff language
              <select className="rounded-lg border-2 border-edge bg-surface p-2" value={settings.staffLanguage} onChange={(e) => onChange({ staffLanguage: e.target.value })}>
                {TILES.map((t) => <option key={t.code} value={t.code}>{t.name}</option>)}
              </select>
            </label>
            <label className="flex items-center justify-between gap-3">Speak translations aloud
              <input type="checkbox" checked={settings.voice} onChange={(e) => onChange({ voice: e.target.checked })} />
            </label>
            <label className="flex items-center justify-between gap-3">Text size
              <select className="rounded-lg border-2 border-edge bg-surface p-2" value={settings.textPx} onChange={(e) => onChange({ textPx: Number(e.target.value) })}>
                {[28, 32, 40, 48].map((n) => <option key={n} value={n}>{n}px</option>)}
              </select>
            </label>
            <label className="flex items-center justify-between gap-3">Start over after
              <select className="rounded-lg border-2 border-edge bg-surface p-2" value={settings.idleSec} onChange={(e) => onChange({ idleSec: Number(e.target.value) })}>
                {[60, 90, 180, 300].map((n) => <option key={n} value={n}>{n} seconds</option>)}
              </select>
            </label>
            <button className="btn-secondary w-full" onClick={() => void onUnpair(pin)}>Unpair this tablet</button>
            <p className="text-sm opacity-70">Tip: pin the browser to this page (Android “screen pinning” or kiosk mode) so customers cannot leave it.</p>
          </div>
        )}
      </div>
    </div>
  );
}
