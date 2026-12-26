import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError, type ChatTurn } from "../api";
import { useAssistantVoice } from "./useAssistantVoice";
import { MicIcon, StopIcon, SpeakerIcon, CopyIcon, ArrowIcon, CloseIcon, GlobeIcon, KeypadIcon, MeetingIcon, PhoneIcon, ConversationIcon, SettingsIcon } from "./Icons";
import { MEETING_LANGUAGES } from "../lib/meetings";
import "./assistant.css";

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

export function Companion({ busy, focused, mood }: { busy: boolean; focused: boolean; mood?: string }) {
  return (
    <div className="asta-art" data-state={mood || (busy ? "busy" : focused ? "focus" : "idle")} aria-hidden="true">
      <div className="asta-shadow" />
      <div className="asta-bot">
        <i className="asta-ear" /><i className="asta-ear right" />
        <div className="asta-shell">
          <div className="asta-visor">
            <div className="asta-eyes"><i /><i /></div>
            <div className="asta-smile" />
          </div>
        </div>
      </div>
      <svg viewBox="0 0 210 130" fill="currentColor">
        <path d="M31 28Q41 28 42 15Q43 28 54 28Q43 29 42 41Q41 29 31 28M162 79Q175 79 176 64Q177 79 190 79Q177 80 176 95Q175 80 162 79"/>
        <circle cx="165" cy="26" r="3" /><circle cx="26" cy="72" r="2.5" />
      </svg>
    </div>
  );
}

export function AstaAssistant({ name, greeting, preferred }: { name: string; greeting: string; preferred?: string }) {
  const navigate = useNavigate();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [language, setLanguage] = useState(preferred?.split("-")[0] || "en");
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const [replyLanguages, setReplyLanguages] = useState<Record<number,string>>({});
  const voice = useAssistantVoice(text => {
    const combined = [draft.trim(), text].filter(Boolean).join(" ");
    setDraft(combined.slice(0,4000));
    if (combined.length > 4000) setError("Only the first 4,000 characters fit. Review your draft.");
    input.current?.focus();
  }, setError);
  const locked = busy || voice.phase !== "idle";
  const listening = voice.phase === "listening";
  const mood = listening || voice.phase === "speaking" ? voice.phase : undefined;
  const status = busy ? "Thinking…" : ({
    idle:"", opening:"Opening microphone…", listening:"Listening…", transcribing:"Transcribing…",
    preparing:"Preparing voice…", speaking:"Speaking…",
  })[voice.phase];
  const avatar = <Companion focused={focused} busy={!!status} mood={mood} />;

  useEffect(() => {
    let active = true;
    api.assistantConfig().then((config) => {
      if (active) setEnabled(config.enabled);
    }).catch(() => { if (active) setEnabled(false); });
    return () => { active = false; };
  }, []);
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
    const next: ChatTurn[] = [...messages, { role: "user", content: draft.trim() }];
    setMessages(next);
    setDraft("");
    setBusy(true);
    setError("");
    try {
      const history = next.slice(-19);
      while (history.length > 1 && (history.some((m) => m.content.length > 4000) || history.reduce((n, m) => n + m.content.length, 0) > 20000)) history.splice(0, 2);
      const { reply } = await api.askAssistant(history, language);
      setReplyLanguages(prev => ({...prev,[next.length]:language}));
      setMessages([...next, { role: "assistant", content: reply }]);
    } catch (err) {
      setMessages(messages);
      setDraft(draft);
      setError(err instanceof ApiError ? err.message : "Could not get a reply. Try again.");
    } finally {
      setBusy(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  }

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
              voice.cancel(); setMessages([]); setReplyLanguages({}); setDraft(""); setCopied(null);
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
            <p role="status" className="mt-1 text-muted">{status || (enabled ? "I’m Asta. Type or speak to practice a conversation." : "Who would you like to talk to?")}</p>
          </div>
        </div>
      )}
      <form onSubmit={submit} className="asta-question">
        <textarea ref={input} rows={2} value={draft} aria-label={enabled ? "Ask Asta" : "Find a tool"} maxLength={4000}
          placeholder={listening ? "Speak now…" : enabled ? "Ask Asta anything about languages…" : "Find a tool or get help…"}
          readOnly={locked} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault(); e.currentTarget.form?.requestSubmit();
            }
          }}
          onChange={e => { setDraft(e.target.value); setError(""); }} />
        <div className="asta-row">
          {enabled && <>
            <GlobeIcon width={18} height={18}/>
            <select aria-label="Reply language" value={language} disabled={locked} onChange={e => setLanguage(e.target.value)}>
              {MEETING_LANGUAGES.map(l => <option value={l.code} key={l.code}>{l.native}</option>)}
            </select>
            <span className="flex-1"/>
            {listening || voice.phase === "opening" ? <>
              <button type="button" className="asta-cancel" onClick={() => voice.cancel()}>Cancel</button>
              {listening && <button type="button" className="asta-stop" aria-label="Finish dictation" onClick={voice.finish}><StopIcon/></button>}
            </> : <button type="button" className="asta-mic" aria-label="Dictate question" title="Dictate question" disabled={locked} onClick={() => void voice.record(language)}><MicIcon/></button>}
          </>}
          {!listening && voice.phase !== "opening" && <button disabled={locked || !query || (!enabled && !matches.length)} aria-label={enabled ? "Send question" : "Open first result"}><ArrowIcon width={22} height={22} /></button>}
        </div>
      </form>
      {listening && <p className="mt-2 text-center text-sm text-muted">Tap stop to transcribe, or cancel to discard.</p>}
      {error && <p className="mt-3 text-danger" role="alert">{error}</p>}
      {query && !busy && (matches.length || !enabled) ? (
        <div className="mt-2 rounded-2xl border border-edge bg-surface p-2">
          {matches.map(({ title, to, icon: Icon }) => <Link className="flex min-h-11 items-center gap-3 rounded-xl px-3 hover:bg-subtle" key={to} to={to}><Icon />{title}</Link>)}
          {!matches.length && <p role="status" className="p-3 text-muted">No matching tool. AI chat is unavailable. <Link className="underline" to="/how-it-works">How to use Asta Talk</Link></p>}
        </div>
      ) : null}
      {enabled && !messages.length && <p className="mt-2 text-center text-xs text-muted">Voice clips are sent for transcription. Review your draft before sending it with chat history to AI.</p>}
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
