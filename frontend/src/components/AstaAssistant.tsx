import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError, directApi, type ChatTurn } from "../api";
import { useAssistantVoice } from "./useAssistantVoice";
import { MicIcon, StopIcon, SpeakerIcon, CopyIcon, ArrowIcon, CloseIcon, GlobeIcon, KeypadIcon, MeetingIcon, PhoneIcon, ConversationIcon, SettingsIcon } from "./Icons";
import { ASSISTANT_LANGUAGES, NATIVE_NAMES } from "../lib/languages";
import { robotStep } from "../lib/robot";
import { sayAloud } from "../lib/robotVoice";
import type { RobotCall } from "../types";
import { Robot3D, type RobotMood } from "./Robot3D";

const shortcuts = [
  { title: "How to use Asta Talk", words: "help guide tips tutorial", to: "/how-it-works", icon: ConversationIcon },
  { title: "Start a call", words: "new video phone invite அழைப்பு कॉल", to: "/new", icon: PhoneIcon },
  { title: "Translate", words: "text speech phrase மொழிபெயர்ப்பு अनुवाद", to: "/translate", icon: GlobeIcon },
  { title: "Face to face", words: "conversation hands free", to: "/face", icon: ConversationIcon },
  { title: "New meeting", words: "record upload audio notes", to: "/meetings/new", icon: MeetingIcon },
  { title: "Dial & contacts", words: "number people keypad", to: "/dial", icon: KeypadIcon },
  { title: "Language settings", words: "voice subtitles preferences", to: "/settings#preferences", icon: SettingsIcon },
  { title: "Meeting library", words: "history recordings transcripts", to: "/meetings", icon: MeetingIcon },
];

/** "do": the robot carries out one request. "chat": a longer conversation about languages. */
type Mode = "do" | "chat";
const ROBOT_MEMORY = 7; // turns sent along, so "and in Hindi?" makes sense
const TRY: Record<string, string> = {
  en: "Try “Call Ravi” or “Say thank you in Hindi”",
  ta: "“ரவிக்கு கால் பண்ணு”னு சொல்லிப் பாருங்க",
  hi: "“रवि को कॉल करो” बोलकर देखिए",
};

export function AstaAssistant({ name, greeting, preferred }: { name: string; greeting: string; preferred?: string }) {
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(0);
  const [offline, setOffline] = useState(false);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [language, setLanguage] = useState(ASSISTANT_LANGUAGES.find((l) => l.code === preferred?.split("-")[0])?.code ?? "en");
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [replyLanguages, setReplyLanguages] = useState<Record<number,string>>({});
  const [mode, setMode] = useState<Mode>("do");
  const [choices, setChoices] = useState<{ calls: RobotCall[]; auto: boolean } | null>(null);
  const [happy, setHappy] = useState(false);
  const here = useRef(true);
  const latest = useRef({ ask: (_text: string, _spoken: boolean) => {}, speak: (_i: number, _text: string) => {} });
  const voice = useAssistantVoice(text => {
    // A spoken request to the robot goes straight off; a chat question can be edited first.
    if (mode === "do") return latest.current.ask(text.slice(0, 4000), true);
    const combined = [draft.trim(), text].filter(Boolean).join(" ");
    setDraft(combined.slice(0,4000));
    if (combined.length > 4000) setError("Only the first 4,000 characters fit. Review your draft.");
    input.current?.focus();
  }, setError);
  const locked = enabled === null || busy || voice.phase !== "idle";
  const listening = voice.phase === "listening";
  const status = busy ? "Thinking…" : ({
    idle:"", opening:"Opening microphone…", listening:"Listening…", transcribing:"Transcribing…",
    preparing:"Preparing voice…", speaking:"Speaking…",
  })[voice.phase];
  const mood: RobotMood = listening ? "listening" : voice.phase === "speaking" ? "talking" : status ? "thinking" : happy ? "happy" : "idle";
  const avatar = <Robot3D focused={focused} mood={mood} />;

  useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);
  useEffect(() => {
    if (!happy) return;
    const id = setTimeout(() => setHappy(false), 1800);
    return () => clearTimeout(id);
  }, [happy]);

  useEffect(() => {
    let active = true;
    api.assistantConfig().then((config) => {
      if (active) setEnabled(config.enabled);
    }).catch(() => { if (active) { setOffline(true); setEnabled(false); } });
    return () => { active = false; };
  }, [attempt]);
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [messages, busy]);

  const query = draft.trim().toLowerCase();
  const matches = query ? shortcuts.filter((s) => (s.title + " " + s.words).toLowerCase().includes(query)) : [];
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked || !query) return;
    if (!enabled) {
      if (matches.length) navigate(matches[0].to);
      return;
    }
    await ask(draft.trim(), false);
  }

  async function dial(call: RobotCall) {
    try {
      const room = await directApi.call({ to: call.to, spoken_language: call.spoken_language, listen_language: call.listen_language, voice: call.contact?.voice, video: call.video });
      if (here.current) navigate(`/call/${room.room_code}`);
    } catch (err) {
      if (here.current) fillDial(call, err instanceof ApiError ? err.message : "Could not place the call");
    }
  }

  const fillDial = (call: RobotCall, problem?: string) => navigate("/dial", { state: { robot: { kind: "call", call, error: problem } } });

  /** Asks the server what the request means, then does it. */
  async function act(next: ChatTurn[], spoken: boolean) {
    const step = robotStep(await api.askRobot(next.slice(-ROBOT_MEMORY), language), language);
    if (!here.current) return;
    setReplyLanguages(prev => ({...prev,[next.length]:language}));
    setMessages([...next, { role: "assistant", content: step.say || "OK" }]);
    setHappy(!step.choices);
    if (step.choices) setChoices({ calls: step.choices, auto: !!step.autoCall });
    if (step.dial) return dial(step.dial);
    if (step.go) {
      // Translate speaks its own result.
      const talks = step.go.robot?.kind === "translate";
      if (spoken && step.say && !talks) sayAloud(step.say, language);
      return navigate(step.go.to, { state: { robot: step.go.robot, say: talks ? "" : step.say } });
    }
    if (spoken && step.say) latest.current.speak(next.length, step.say);
  }

  async function ask(content: string, spoken: boolean) {
    const next: ChatTurn[] = [...messages, { role: "user", content }];
    setMessages(next);
    setDraft("");
    setBusy(true);
    setError("");
    setChoices(null);
    try {
      if (mode === "do") return await act(next, spoken);
      const history = next.slice(-19);
      while (history.length > 1 && (history.some((m) => m.content.length > 4000) || history.reduce((n, m) => n + m.content.length, 0) > 20000)) history.splice(0, 2);
      const { reply } = await api.askAssistant(history, language);
      setReplyLanguages(prev => ({...prev,[next.length]:language}));
      setMessages([...next, { role: "assistant", content: reply }]);
    } catch (err) {
      setMessages(messages);
      setDraft(content);
      setError(err instanceof ApiError ? err.message : "Could not get a reply. Try again.");
    } finally {
      setBusy(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  }
  useEffect(() => {
    latest.current = {
      ask: (text, spoken) => void ask(text, spoken),
      speak: (i, text) => void voice.speak(i, text, language),
    };
  });

  return (
    <section className="asta-desk" aria-label="Asta assistant">

      {messages.length ? (
        <>
          <header className="asta-chat-head">
            {avatar}
            <div className="flex-1">
              <h1 className="text-xl font-bold">Asta</h1>
              <p className="text-sm text-muted" role="status">{status || "Language assistant"}</p>
            </div>
            <button className="btn-ghost" disabled={busy} onClick={() => {
              voice.cancel(); setMessages([]); setChoices(null); setReplyLanguages({}); setDraft(""); setCopied(null);
            }}>New chat</button>
          </header>
          <div className="asta-feed" ref={feed} role="log" aria-label="Conversation">
            {messages.map((m, i) => m.role === "user" ? <p key={i} data-role="user">{m.content}</p> :
              <article key={i}>
                <p>{m.content}</p>
                <div className="flex flex-wrap gap-5 text-sm text-brand">
                  <button type="button" disabled={locked && voice.index !== i} onClick={() => voice.index === i ? voice.cancel() : void voice.speak(i,m.content,replyLanguages[i])}>
                    {voice.index === i ? <><StopIcon/> Stop</> : <><SpeakerIcon/> {m.content.length > 1000 ? "Listen to first 1,000 characters" : "Listen"}</>}
                  </button>
                  <button type="button" onClick={async () => {
                    try { await navigator.clipboard.writeText(m.content); setCopied(i); }
                    catch { setError("Copy is unavailable. Select the text to copy it."); }
                  }}><CopyIcon/> {copied === i ? "Copied" : "Copy"}</button>
                </div>
              </article>)}
          </div>
        </>
      ) : (
        <div className="asta-welcome">
          {avatar}
          <div>
            <h1 className="leading-snug font-bold tracking-tight">{greeting}, {name}</h1>
            <p role="status" className="mt-1 text-muted">{status || (enabled ? "I’m Asta. Tell me what to do, or chat with me." : "Who would you like to talk to?")}</p>
          </div>
        </div>
      )}
      {choices && <div className="asta-choices" role="group" aria-label="Who to call">
        {choices.calls.map(call => <button type="button" key={call.contact?.id ?? call.to} disabled={busy} onClick={() => {
          if (!choices.auto) return fillDial(call);
          setBusy(true);
          void dial(call).finally(() => setBusy(false));
        }}>
          <PhoneIcon/><b>{call.contact?.name ?? call.to}</b>
          <span>{NATIVE_NAMES[call.spoken_language]} → {NATIVE_NAMES[call.listen_language]}</span>
        </button>)}
      </div>}
      {enabled && <div className="asta-modes" role="group" aria-label="What Asta should do">
        {([["do","Do it for me"],["chat","Chat"]] as const).map(([key,label]) =>
          <button type="button" key={key} aria-pressed={mode === key} disabled={locked} onClick={() => { setMode(key); setChoices(null); }}>{label}</button>)}
      </div>}
      {offline && <div role="status" className="flex flex-wrap items-center gap-3 text-sm text-muted">
        Asta couldn’t connect. You can still find tools.
        <button className="min-h-11 font-bold text-brand" onClick={() => { setOffline(false); setEnabled(null); setAttempt(n => n + 1); }}>Retry connection</button>
      </div>}
      <form onSubmit={submit} className="asta-question">
        <textarea ref={input} rows={2} value={draft} aria-label={!enabled ? "Find a tool" : mode === "do" ? "Tell Asta what to do" : "Ask Asta"} maxLength={4000}
          placeholder={listening ? "Speak now…" : !enabled ? "Find a tool or get help…" : mode === "do" ? TRY[language] ?? TRY.en : "Ask Asta anything about languages…"}
          readOnly={locked} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onKeyDown={e => {
            if (e.key === "Escape" && voice.phase !== "idle") voice.cancel();
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault(); e.currentTarget.form?.requestSubmit();
            }
          }}
          onChange={e => { setDraft(e.target.value); setError(""); }} />
        <div className="asta-row">
          {enabled && <>
            <GlobeIcon width={18} height={18}/>
            <select aria-label="Reply language" value={language} disabled={locked} onChange={e => setLanguage(e.target.value)}>
              {ASSISTANT_LANGUAGES.map(l => <option value={l.code} key={l.code}>{l.native}</option>)}
            </select>
            <span className="flex-1"/>
            {listening || voice.phase === "opening" ? <>
              <button type="button" className="asta-cancel" onClick={() => voice.cancel()}>Cancel</button>
              {listening && <button type="button" className="asta-stop" aria-label={mode === "do" ? "Finish and send" : "Finish dictation"} onClick={voice.finish}><StopIcon/></button>}
            </> : <button type="button" className="asta-mic" aria-label={mode === "do" ? "Speak a request" : "Dictate question"} title={mode === "do" ? "Speak a request" : "Dictate question"} disabled={locked} onClick={() => void voice.record(language)}><MicIcon/></button>}
          </>}
          {!listening && voice.phase !== "opening" && <button disabled={locked || !query || (!enabled && !matches.length)} aria-label={enabled ? "Send question" : "Open first result"}><ArrowIcon width={22} height={22} /></button>}
        </div>
      </form>
      {listening && <p className="mt-2 text-center text-sm text-muted">{mode === "do" ? "Tap stop and Asta does it, or cancel to discard." : "Tap stop to transcribe, or cancel to discard."}</p>}
      {error && <p className="mt-3 text-danger" role="alert">{error}</p>}
      {query && !busy && (matches.length || !enabled) ? (
        <div className="mt-2 rounded-2xl border border-edge bg-surface p-2">
          {matches.map(({ title, to, icon: Icon }) => <Link className="flex min-h-11 items-center gap-3 rounded-xl px-3 hover:bg-subtle" key={to} to={to}><Icon />{title}</Link>)}
          {!matches.length && <p role="status" className="p-3 text-muted">No matching tool. AI chat is unavailable. <Link className="underline" to="/how-it-works">How to use Asta Talk</Link></p>}
        </div>
      ) : null}
      {enabled && <p className="mt-2 text-center text-xs text-muted">Voice clips are sent for transcription. Sending a request shares this chat with AI, never your contacts.</p>}
      {!messages.length && (
        <div className="asta-actions">
          <Link to="/new" className="btn-primary"><PhoneIcon />Start a call</Link>
          <button className="btn-secondary" aria-expanded={joining} onClick={() => setJoining(!joining)}><KeypadIcon />Join with code</button>
        </div>
      )}
      {joining && !messages.length && <form className="mt-4 flex items-center gap-2" onSubmit={(e) => {
        e.preventDefault();
        if (code) navigate("/join/" + code);
      }}>
        <input autoFocus aria-label="Invite code" className="field min-w-0 flex-1" placeholder="Invite code" value={code} onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 12))} />
        <button className="btn-primary" disabled={!code}>Join</button>
        <button type="button" aria-label="Close invite" className="btn-ghost" onClick={() => setJoining(false)}><CloseIcon /></button>
      </form>}
      {!messages.length && (
        <nav className="asta-tools" aria-label="Quick tools">
          <Link to="/dial" className="btn-ghost"><KeypadIcon />Direct call</Link>
          <Link to="/face" className="btn-ghost"><ConversationIcon />Face to face</Link>
          <Link to="/translate" className="btn-ghost"><GlobeIcon />Translate</Link>
          <Link to="/meetings/new" className="btn-ghost"><MeetingIcon />New meeting</Link>
        </nav>
      )}
    </section>
  );
}
