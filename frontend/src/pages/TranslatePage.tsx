import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { ApiError, quickApi, type AICapabilities, type QuickResult } from "../api";
import { scriptFont } from "../components/call/TableArt";
import { CheckIcon, CopyIcon, ArrowIcon, ClockIcon, MicIcon, PauseIcon, PlayIcon, SpeakerIcon, StopIcon, SwapIcon, TrashIcon } from "../components/Icons";
import { ErrorBanner, Layout } from "../components/Layout";
import type { RobotRequest } from "../lib/robot";
import { TEXT_LANGUAGES, VOICE_LANGUAGES, findLanguage, hasVoice, type Language } from "../lib/languages";
import { pickRecorderFormat } from "../lib/meetings";

import { Companion } from "../components/Companion";
import { TranslationWave } from "../components/TranslationWave";
import "./translate.css";

const samples: Record<string, string[]> = {
  en: ["Good morning!", "How are you?", "Where is the station?"],
  ta: ["காலை வணக்கம்!", "நலமா?", "ரயில் நிலையம் எங்கே?"],
  hi: ["सुप्रभात!", "आप कैसे हैं?", "स्टेशन कहाँ है?"],
};

const MAX_CHARS = 1000; // QUICK_MAX_TEXT_CHARS on the server
const MAX_RECORD_SECONDS = 30; // QUICK_MAX_SPEECH_SECONDS on the server
type Busy = "" | "opening" | "translate" | "listen" | "speech";
type Playback = "idle" | "playing" | "paused";

const option = (l: Language) => (
  <option key={l.code} value={l.code}>
    {l.code === "en" ? l.name : `${l.name} · ${l.native}`}
  </option>
);

function LanguageSelect({ id, value, onChange, allowDetect }: { id: string; value: string; onChange: (v: string) => void; allowDetect?: boolean }) {
  return (
    <select id={id} className="phrase-select" value={value} onChange={(e) => onChange(e.target.value)}>
      {allowDetect && <option value="auto">Auto (voice)</option>}
      {VOICE_LANGUAGES.map(option)}
      <optgroup label="Text only, no voice">{TEXT_LANGUAGES.map(option)}</optgroup>
    </select>
  );
}

/** The swap button turns half a circle every time it is pressed. */
function SwapButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
  const [turns, setTurns] = useState(0);
  return (
    <button
      type="button"
      className="phrase-swap"
      onClick={() => {
        setTurns((t) => t + 1);
        onClick();
      }}
      disabled={disabled}
      aria-label="Swap languages"
      title="Swap languages"
    >
      <SwapIcon className="transition-transform duration-500 ease-[cubic-bezier(0.3,1.4,0.5,1)]" style={{ transform: `rotate(${turns * 180}deg)` }} />
    </button>
  );
}

function EngineNote({ caps }: { caps: AICapabilities | null }) {
  if (!caps) return null;
  const notReady = [caps.translate, caps.stt, caps.tts].some((e) => !e?.ready);
  return (
    <p className="text-xs text-muted">
      Translated by Sarvam AI.
      {notReady && " Some features are not set up yet on this server."}
    </p>
  );
}

/** Text and voice translation between the languages of India, with spoken output where there is a voice. */
export function TranslatePage() {
  const [recent, setRecent] = useState<QuickResult[]>([]);
  const [focused, setFocused] = useState(false);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [source, setSource] = useState("en");
  const [target, setTarget] = useState("ta");
  const [text, setText] = useState("");
  const [result, setResult] = useState<QuickResult | null>(null);
  const [busy, setBusy] = useState<Busy>("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [playback, setPlayback] = useState<Playback>("idle");
  const [caps, setCaps] = useState<AICapabilities | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const mounted = useRef(false);
  const stream = useRef<MediaStream | null>(null);
  const canRecord = typeof window !== "undefined" && "MediaRecorder" in window && !!navigator.mediaDevices?.getUserMedia;

  useEffect(() => {
    mounted.current = true;
    quickApi.capabilities().then(setCaps).catch(() => undefined);
    return () => {
      mounted.current = false;
      if (recorder.current) recorder.current.onstop = null;
      stream.current?.getTracks().forEach((t) => t.stop());
      audio.current?.pause();
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [recording]);

  useEffect(() => {
    if (recording && seconds >= MAX_RECORD_SECONDS) recorder.current?.stop();
  }, [recording, seconds]);

  function fail(err: unknown, fallback: string) {
    setError(err instanceof ApiError ? err.message : fallback);
  }

  function loadAudio(r: QuickResult) {
    if (!mounted.current) return;
    audio.current?.pause();
    audio.current = null;
    setPlayback("idle");
    if (!r.audio) return setError("Voice unavailable. Try Listen again.");
    const el = new Audio(`data:${r.audio_mime ?? "audio/wav"};base64,${r.audio}`);
    el.onended = () => setPlayback("idle");
    el.onpause = () => setPlayback((p) => (p === "playing" && !el.ended ? "paused" : p));
    audio.current = el;
    void playAudio(el);
  }

  async function playAudio(el: HTMLAudioElement) {
    try {
      await el.play();
      if (audio.current === el) setPlayback("playing");
    } catch {
      if (audio.current === el) {
        setPlayback("idle");
        setError("Audio could not play. Check browser sound permissions and try again.");
      }
    }
  }

  function remember(r: QuickResult) {
    // Keep text in page memory only, without the potentially large audio.
    if (!r.translation) return;
    setRecent(list => [{ ...r, audio: null }, ...list.filter(item =>
      item.original !== r.original || item.source_language !== r.source_language || item.target_language !== r.target_language
    )].slice(0, 20));
  }

  // "Say thank you in Hindi": the robot sends the words here once, and this page says the result.
  const navigate = useNavigate();
  const asked = (useLocation().state as { robot?: RobotRequest } | null)?.robot;
  const done = useRef<RobotRequest | null>(null);
  useEffect(() => {
    if (asked?.kind !== "translate" || done.current === asked) return;
    done.current = asked;
    navigate(".", { replace: true, state: null }); // a reload must not translate again
    setText(asked.text);
    setSource(asked.source);
    setTarget(asked.target);
    setBusy("listen");
    quickApi.text({ text: asked.text, source_language: asked.source, target_language: asked.target, speak: true })
      .then((r) => { setResult(r); remember(r); loadAudio(r); })
      .catch((err: unknown) => fail(err, "Translation failed. Please try again."))
      .finally(() => setBusy(""));
  }, [asked]);

  async function translate(speak = false) {
    const trimmed = text.trim();
    if (!trimmed) return setError("Type or speak something to translate.");
    if (source === "auto") return setError("Choose the language of the typed text.");
    setError("");
    stopAudio();
    // Reuse only this page's recent text, never speech audio or another language pair.
    const previous = !speak && recent.find(item => item.original === trimmed &&
      item.source_language === source && item.target_language === target);
    if (previous) {
      setResult(previous);
      remember(previous);
      audio.current = null;
      return;
    }
    setBusy(speak ? "listen" : "translate");
    try {
      const r = speak && result?.translation
        ? { ...result, ...await quickApi.speak({ text: result.translation, language: result.target_language }) }
        : await quickApi.text({ text: trimmed, source_language: source, target_language: target, speak });
      setResult(r);
      if (!speak || !result) remember(r);
      if (speak) loadAudio(r);
    } catch (err) {
      fail(err, "Translation failed. Please try again.");
    } finally {
      setBusy("");
    }
  }

  async function listen() {
    if (result?.audio && result.translation && audio.current) {
      audio.current.currentTime = 0;
      setError("");
      return playAudio(audio.current);
    }
    await translate(true);
  }

  function pause() {
    audio.current?.pause();
    setPlayback("paused");
  }

  function resume() {
    if (audio.current) void playAudio(audio.current);
  }

  function stopAudio() {
    if (!audio.current) return;
    audio.current.pause();
    audio.current.currentTime = 0;
    setPlayback("idle");
  }

  async function startRecording() {
    setError("");
    const format = pickRecorderFormat((m) => MediaRecorder.isTypeSupported(m));
    if (!format) return setError("This browser cannot record audio in a supported format.");
    stopAudio();
    setBusy("opening");
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      return setError("Microphone access was blocked. Allow the microphone for this site and try again.");
    } finally {
      setBusy("");
    }
    const sourceStream = stream.current;
    const release = () => sourceStream.getTracks().forEach(track => track.stop());
    if (!mounted.current) return release();
    const chunks: Blob[] = [];
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(sourceStream, { mimeType: format.mime });
      rec.start();
    } catch {
      release();
      return setError("Could not start recording. Check your microphone.");
    }
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onerror = () => {
      rec.onstop = null;
      release();
      setRecording(false);
      setError("Recording failed. Check your microphone.");
    };
    rec.onstop = () => {
      release();
      setRecording(false);
      const blob = new Blob(chunks, { type: format.mime });
      if (blob.size) void sendSpeech(blob, `speech.${format.ext}`);
      else setError("No sound was recorded. Try speaking again.");
    };
    recorder.current = rec;
    clear(); // each speech starts in an empty box; the last one is already in the history
    setSeconds(0);
    setRecording(true);
  }

  async function sendSpeech(blob: Blob, name: string) {
    setBusy("speech");
    try {
      const r = await quickApi.speech(blob, name, { source_language: source, target_language: target, speak: false });
      stopAudio();
      remember(r);
      setText(r.original);
      setSource(r.source_language);
      setResult(r);
    } catch (err) {
      fail(err, "Could not recognise the speech.");
    } finally {
      setBusy("");
    }
  }

  function swap() {
    if (source === "auto") return;
    setSource(target);
    setTarget(source);
    if (result?.translation) setText(result.translation);
    invalidate();
  }

  function clear() {
    setText("");
    invalidate();
  }

  function invalidate() {
    setCopied(false);
    setResult(null);
    setError("");
    stopAudio();
    audio.current = null;
  }

  async function copy() {
    if (!result?.translation) return;
    try {
      await navigator.clipboard.writeText(result.translation);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Copying is blocked in this browser. Select the text and copy it instead.");
    }
  }

  const locked = Boolean(busy) || recording;
  const sameLanguage = source === target;
  const over = text.length > MAX_CHARS;

  const pending = busy === "speech" || busy === "translate" || (busy === "listen" && !result);
  const canTranslate = !locked && !!text.trim() && !over && !sameLanguage && source !== "auto";
  const status = recording ? `Listening · ${seconds}s / ${MAX_RECORD_SECONDS}s` :
    busy === "opening" ? "Opening microphone…" : pending ? "Translating…" :
    busy === "listen" ? "Preparing voice…" : playback === "playing" ? "Speaking…" : "";
  const answer = !recording && !pending && result?.translation;
  const choose = (from: string, to: string) => {
    if (from === to && source !== "auto") {
      swap();
    } else {
      invalidate();
      setSource(from);
      setTarget(to);
    }
  };

  return (
    <Layout wide>
      <div className="phrase">
        <header>
          <h1 className="page-title">Translate</h1>
        </header>
        <fieldset className="phrase-pair" disabled={locked}>
          <label>From<LanguageSelect id="from" value={source} onChange={v => choose(v, target)} allowDetect /></label>
          <SwapButton onClick={swap} disabled={source === "auto"} />
          <label>To<LanguageSelect id="to" value={target} onChange={v => choose(source, v)} /></label>
        </fieldset>
        {error && <ErrorBanner message={error} onDismiss={() => setError("")} />}
        <section className="phrase-stage" data-answer={Boolean(answer)} aria-label="Translation">
          <div className="phrase-visual">
            {!answer && <TranslationWave stream={recording ? stream.current : null} />}
            <Companion busy={!!busy || recording || playback === "playing"} focused={focused} />
          </div>
          <div className="phrase-response">
            <div role="status" aria-live="polite">
              {answer && result ? (
                <p className={result.target_language === "en" ? "" : scriptFont(result.target_language)} lang={result.target_language} dir="auto">{answer}</p>
              ) : (
                <h2>{status || (source === "auto" ? "Speak to detect your language" : "What would you like to say?")}</h2>
              )}
            </div>
            {answer && <div className="phrase-play">
              {!hasVoice(result?.target_language) ? (
                <span className="px-3 text-sm text-muted">Text only: no voice for {findLanguage(result?.target_language)?.name} yet</span>
              ) : playback === "playing" ? (
                <button onClick={pause}><PauseIcon /> Pause</button>
              ) : playback === "paused" ? (
                <button onClick={resume}><PlayIcon /> Resume</button>
              ) : (
                <button onClick={() => void listen()} disabled={locked}>
                  <SpeakerIcon /> {busy === "listen" ? "Preparing voice…" : result?.audio ? "Play again" : "Listen"}
                </button>
              )}
              {playback !== "idle" && <button onClick={stopAudio}><StopIcon /> Stop</button>}
              <button onClick={() => void copy()}>{copied ? <CheckIcon /> : <CopyIcon />} {copied ? "Copied" : "Copy"}</button>
            </div>}
          </div>
        </section>
        <section className="phrase-editor" aria-label="Original">
          <textarea ref={editor} rows={2} dir="auto" className={source === "auto" || source === "en" ? "" : scriptFont(source)} value={text}
            readOnly={locked} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            onChange={e => { invalidate(); setText(e.target.value); }}
            onKeyDown={e => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && canTranslate) {
                e.preventDefault(); void translate();
              }
            }}
            placeholder={recording ? "Tap Stop when you finish…" : "Type a phrase…"}
            aria-label="Text to translate" lang={source === "auto" ? undefined : source} />
          <div className="phrase-controls">
            {canRecord && (recording ?
              <button className="phrase-stop" onClick={() => recorder.current?.stop()}><StopIcon /> Stop</button> :
              <button className="phrase-mic" onClick={() => void startRecording()} disabled={locked || sameLanguage}><MicIcon /> Speak</button>)}
            {(text || result) && <button disabled={locked} onClick={clear} aria-label="Clear" title="Clear"><TrashIcon /></button>}
            <span className={over ? "text-danger" : "text-muted"}>{text.length}/{MAX_CHARS}</span>
            <button className="phrase-send" onClick={() => void translate()} disabled={!canTranslate}>Translate <ArrowIcon /></button>
          </div>
        </section>
        {sameLanguage && <p className="mt-3 text-center text-muted">Choose two different languages.</p>}
        {source === "auto" && text && <p className="mt-3 text-center text-muted">Select a From language for typed text.</p>}
        {!canRecord && <p className="mt-3 text-center text-muted">Voice input needs a supported browser on HTTPS or localhost.</p>}
        {!text && !locked && <div className="phrase-examples">
          {samples[source]?.map(phrase => <button key={phrase} lang={source} onClick={() => {
            invalidate(); setText(phrase); editor.current?.focus();
          }}>{phrase}</button>)}
        </div>}
        {!!recent.length && (
          <section className="phrase-history" aria-label="History">
            <div>
              <h2><ClockIcon width={18} height={18} /> History</h2>
              <button disabled={locked} onClick={() => setRecent([])}>Clear history</button>
            </div>
            {recent.map((r, i) => (
              <button key={recent.length - i} disabled={locked} onClick={() => {
                invalidate(); setText(r.original); setSource(r.source_language);
                setTarget(r.target_language); setResult(r);
              }}>
                <span lang={r.source_language} dir="auto">{r.original}</span>
                <strong lang={r.target_language} dir="auto">{r.translation}</strong>
              </button>
            ))}
          </section>
        )}
        <div className="mt-6 text-center"><EngineNote caps={caps} /></div>
      </div>
    </Layout>
  );
}
