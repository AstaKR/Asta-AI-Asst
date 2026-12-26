import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, quickApi, type QuickResult } from "../api";
import { SpeakerPortrait } from "../components/SpeakerPortrait";
import "./conversation.css";
import { scriptFont } from "../components/call/TableArt";
import { MicIcon, SpeakerIcon, SwapIcon } from "../components/Icons";
import { ErrorBanner, Layout } from "../components/Layout";
import { pickRecorderFormat } from "../lib/meetings";
import { createTurnDetector, IDLE_RESTART_MS, levelDb } from "../lib/vad";

type Side = "a" | "b";
type Mode = "tap" | "auto";
const other = (s: Side): Side => (s === "a" ? "b" : "a");
const LANGS = [
  { code: "ta", native: "தமிழ்", name: "Tamil" },
  { code: "hi", native: "हिन्दी", name: "Hindi" },
  { code: "en", native: "English", name: "English" },
];
const MAX_HOLD_MS = 30000;

/**
 * Face-to-face conversation with one device between two people (like an interpreter).
 * Each panel shows the latest sentence in its own language: what that person said, or the translation of what the
 * other said (tap the speaker to hear it again). Tap the mic to speak and tap again to send. Hands-free: the device
 * listens, works out who spoke from the language, and speaks the translation to the other person.
 */
export function FaceToFacePage() {
  const [lang, setLang] = useState<Record<Side, string>>({ a: "ta", b: "hi" });
  const [mode, setMode] = useState<Mode>("tap");
  const [speak, setSpeak] = useState(true);
  const [table, setTable] = useState(false); // person A sits opposite: their side is upside down
  const [last, setLast] = useState<{ speaker: Side; result: QuickResult } | null>(null);
  const [recording, setRecording] = useState<Side | "auto" | null>(null);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false); // hands-free armed
  const [level, setLevel] = useState(-100);
  const [error, setError] = useState("");

  const [opening, setOpening] = useState(false);
  const [voicing, setVoicing] = useState(false);
  const mounted = useRef(false);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdStop = useRef<(() => Promise<void>) | null>(null);
  const loop = useRef<{ stop: () => void } | null>(null);
  const langRef = useRef(lang);
  langRef.current = lang;
  const speakRef = useRef(speak);
  speakRef.current = speak;

  const format = typeof MediaRecorder !== "undefined" ? pickRecorderFormat((m) => MediaRecorder.isTypeSupported(m)) : null;

  const releaseMic = useCallback(() => {
    loop.current?.stop();
    loop.current = null;
    if (recorder.current?.state === "recording") recorder.current.stop();
    recorder.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (holdTimer.current) clearTimeout(holdTimer.current);
      releaseMic();
      player.current?.pause();
    };
  }, [releaseMic]);

  async function openMic(): Promise<MediaStream | null> {
    if (stream.current) return stream.current;
    setOpening(true);
    try {
      const source = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      if (!mounted.current) {
        source.getTracks().forEach(track => track.stop());
        return null;
      }
      stream.current = source;
      return source;
    } catch {
      setError("Microphone access was blocked. Allow the microphone for this site and try again.");
      return null;
    } finally {
      setOpening(false);
    }
  }

  /** Records until `stop` is called; resolves with the clip (null if empty). */
  function record(s: MediaStream): { done: Promise<Blob | null>; stop: () => void } {
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(s, { mimeType: format!.mime });
    recorder.current = rec;
    const done = new Promise<Blob | null>((resolve) => {
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => resolve(chunks.length ? new Blob(chunks, { type: format!.mime }) : null);
      rec.onerror = () => resolve(null);
    });
    rec.start();
    return { done, stop: () => rec.state === "recording" && rec.stop() };
  }

  function play(r: QuickResult, manual = false): Promise<void> {
    if (!mounted.current || (!manual && !speakRef.current)) return Promise.resolve();
    if (!r.audio) return Promise.reject(new Error("No audio returned"));
    player.current?.pause();
    const el = new Audio(`data:${r.audio_mime ?? "audio/wav"};base64,${r.audio}`);
    player.current = el;
    setVoicing(true);
    return new Promise<void>((resolve, reject) => {
      el.onpause = () => resolve();
      el.onended = () => resolve();
      el.onerror = () => reject(new Error("Audio failed"));
      el.play().catch(reject);
    }).finally(() => setVoicing(false));
  }

  /** Fetches and plays the voice for a result whose text is already on screen. */
  async function replay(r: QuickResult) {
    setBusy(true);
    setError("");
    try {
      const v = await quickApi.speak({ text: r.translation, language: r.target_language });
      await play({ ...r, ...v }, true);
    } catch {
      setError("Couldn’t play the translation. Try again.");
    } finally {
      setBusy(false);
    }
  }

  /** Sends one clip. `side` = who spoke (hold mode); undefined = detect from the language (hands-free). */
  async function translate(blob: Blob, side?: Side): Promise<boolean> {
    setBusy(true);
    try {
      const l = langRef.current;
      const r = await quickApi.speech(blob, `speech.${format!.ext}`, side
        ? { source_language: l[side], target_language: l[other(side)], speak: false }
        : { source_language: "auto", target_language: l.b, speak: false, pair: `${l.a},${l.b}` });
      const speaker: Side = side ?? (r.source_language === l.a ? "a" : "b");
      setLast({ speaker, result: r });
      setError("");
      if (mounted.current && speakRef.current && r.translation) {
        // Text is already on screen; fetch the (slower) voice now.
        try {
          const v = await quickApi.speak({ text: r.translation, language: r.target_language });
          await play({ ...r, ...v });
        } catch {
          setError("Voice unavailable. You can still read the translation.");
        }
      }
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Translation failed");
      return false;
    } finally {
      setBusy(false);
    }
  }

  // ---------- hold to talk ----------

  async function holdStart(side: Side) {
    if (recording || busy || !format) return;
    setError("");
    player.current?.pause();
    const s = await openMic();
    if (!s) return;
    const started = Date.now();
    let clip: ReturnType<typeof record>;
    try { clip = record(s); } catch {
      releaseMic();
      setError("Could not start recording. Check your microphone.");
      return;
    }
    setRecording(side);
    const finish = async () => {
      holdStop.current = null;
      if (holdTimer.current) clearTimeout(holdTimer.current);
      holdTimer.current = null;
      clip.stop();
      const blob = await clip.done;
      setRecording(null);
      releaseMic();
      if (!mounted.current) return;
      if (Date.now() - started < 400 || !blob) return setError("Tap a face, speak, then tap again.");
      await translate(blob, side);
    };
    holdStop.current = finish;
    holdTimer.current = setTimeout(() => void finish(), MAX_HOLD_MS);
  }
  function toggleMic(side: Side) {
    if (recording === side) holdEnd();
    else void holdStart(side);
  }
  function holdEnd() {
    const f = holdStop.current;
    holdStop.current = null;
    if (f) void f();
  }

  // ---------- hands-free ----------

  async function startListening() {
    if (!format) return;
    setError("");
    const s = await openMic();
    if (!s) return;
    let ctx: AudioContext;
    try {
      ctx = new AudioContext();
      if (ctx.state === "suspended") await ctx.resume();
      if (stream.current !== s) { void ctx.close(); return; }
    } catch {
      releaseMic();
      setError("Hands-free audio is unavailable. Try Tap to talk.");
      return;
    }
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    ctx.createMediaStreamSource(s).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const detector = createTurnDetector();
    let clip: ReturnType<typeof record>;
    try { clip = record(s); } catch {
      void ctx.close();
      releaseMic();
      setError("Could not start recording. Check your microphone.");
      return;
    }
    let paused = false;
    let restartAt = Date.now() + IDLE_RESTART_MS;

    const tick = async () => {
      if (paused) return;
      analyser.getFloatTimeDomainData(buf);
      const db = levelDb(buf);
      setLevel(db);
      const event = detector.push(db, Date.now());
      if (event === "start") setRecording("auto");
      if (event === "end" || event === "discard") {
        paused = true; // don't listen to our own translated voice
        clip.stop();
        const blob = await clip.done;
        if (stream.current !== s) return;
        setRecording(null);
        if (event === "end" && blob) await translate(blob);
        detector.reset();
        if (stream.current !== s) return;
        clip = record(s);
        restartAt = Date.now() + IDLE_RESTART_MS;
        paused = false;
      } else if (detector.idle && Date.now() > restartAt) {
        paused = true;
        clip.stop();
        await clip.done;
        if (stream.current !== s) return;
        clip = record(s);
        restartAt = Date.now() + IDLE_RESTART_MS;
        paused = false;
      }
    };
    const id = setInterval(() => void tick().catch(() => {
      if (stream.current !== s) return;
      stopListening();
      setError("Recording stopped. Check your microphone and start listening again.");
    }), 50);
    loop.current = {
      stop: () => {
        clearInterval(id);
        clip.stop();
        void ctx.close();
      },
    };
    setListening(true);
  }

  function stopListening() {
    releaseMic();
    setListening(false);
    setRecording(null);
    setLevel(-100);
  }

  function changeMode(m: Mode) {
    if (listening) stopListening();
    setMode(m);
  }

  const locked = Boolean(recording || listening || opening || busy);
  const status = opening ? "Waiting for microphone…" : voicing ? "Speaking…" : busy ? "Translating…" :
    recording ? "Listening…" : listening ? "Speak one at a time, then pause" : "";
  const person = (side: Side) => {
    const mine = last?.speaker === side;
    const words = last && (mine ? last.result.original : last.result.translation);
    const active = recording === side;
    const language = LANGS.find(l => l.code === lang[side])!;
    const greeting = language.code === "ta" ? "வணக்கம்!" : language.code === "hi" ? "नमस्ते!" : "Hello!";
    const talking = active || (voicing && !mine);
    const portrait = <SpeakerPortrait bun={side === "a"} />;
    return (
      <section className={`partner partner-${side} ${talking ? "talking" : ""}`} aria-label={language.name + " speaker"}>
        <div className="utterance">
          <p lang={language.code} aria-live="polite" className={scriptFont(language.code)}>
            {active ? "…" : words || greeting}
          </p>
          {last && !mine && (
            <button aria-label="Play translation again" title={listening ? "Stop listening to replay" : "Play again"}
              disabled={locked} onClick={() => void replay(last.result)}>
              <SpeakerIcon width={20} height={20} />
            </button>
          )}
        </div>
        {mode === "tap" ? (
          <button className="face-action" onClick={() => toggleMic(side)}
            disabled={Boolean(recording && !active) || busy || opening || !format}
            aria-label={active ? "Stop and translate" : "Tap to speak " + language.name}>
            {portrait}
            <span>{active ? "Tap to translate" : recording ? "Listening…" : "Tap to talk"}</span>
          </button>
        ) : <div className="face-action">{portrait}</div>}
        <label className="partner-language">
          <select value={language.code} disabled={locked} aria-label={"Language for speaker " + side.toUpperCase()}
            onChange={e => { setLang({ ...lang, [side]: e.target.value }); setLast(null); }}>
            {LANGS.map(l => <option key={l.code} value={l.code} disabled={lang[other(side)] === l.code}>{l.native}</option>)}
          </select>
        </label>
      </section>
    );
  };

  return (
    <Layout wide>
      <div className="conversation">
        <h1>Face to face</h1>
        <p className="text-muted">{mode === "tap" ? "Tap a face to speak. Tap again to translate." : "Start listening, then take turns speaking."}</p>
        <div className="conversation-modes" role="group" aria-label="Mode">
          {(["tap", "auto"] as Mode[]).map(m =>
            <button key={m} disabled={opening || busy || (mode === "tap" && !!recording)}
              aria-pressed={mode === m} onClick={() => mode !== m && changeMode(m)}>
              {m === "tap" ? "Tap to talk" : "Hands-free"}
            </button>
          )}
        </div>
        {!format && <ErrorBanner message="This browser cannot record audio. Try Chrome, Edge or Safari." />}
        {error && <ErrorBanner message={error} onDismiss={() => setError("")} />}
        <div className={`duet ${table ? "opposite" : ""}`}>
          {person("a")}
          <div className="bridge">
            <div className={`voice-line ${recording || voicing || busy ? "moving" : ""}`} aria-hidden="true">
              {[5,11,20,10,30,46,24,14,36,18,9,5].map((height,i) =>
                <i key={i} style={{height: height * (listening && !busy ? Math.max(.2, Math.min(1,(level+70)/40)) : 1),animationDelay: -i*.14+"s"}} />)}
            </div>
            <button title="Swap languages" aria-label="Swap languages" disabled={locked}
              onClick={() => { setLang({ a: lang.b, b: lang.a }); if (last) setLast({...last, speaker:other(last.speaker)}); }}>
              <SwapIcon width={21} height={21} />
            </button>
            <span role="status">{status}</span>
          </div>
          {person("b")}
        </div>
        <div className="conversation-tools">
          {mode === "auto" && (
            <button className={listening ? "btn-danger" : "btn-primary"} onClick={() => listening ? stopListening() : void startListening()} disabled={!format || opening || (busy && !listening)}>
              <MicIcon width={18} height={18} /> {listening ? "Stop listening" : "Start listening"}
            </button>
          )}
          <button aria-pressed={speak} onClick={() => setSpeak(!speak)}>
            <SpeakerIcon width={18} height={18} /> Voice {speak ? "on" : "off"}
          </button>
          <button aria-pressed={table} onClick={() => setTable(!table)}>
            <SwapIcon width={18} height={18} /> {table ? "Unflip" : "Flip"} top view
          </button>
        </div>
      </div>
    </Layout>
  );
}
