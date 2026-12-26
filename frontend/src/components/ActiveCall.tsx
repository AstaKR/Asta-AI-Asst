import {
  AudioTrack,
  StartAudio,
  useConnectionState,
  useDataChannel,
  useLocalParticipant,
  useIsSpeaking,
  useMediaDeviceSelect,
  useRemoteParticipants,
  useRoomContext,
  useTracks,
  VideoTrack,
} from "@livekit/components-react";
import { ConnectionState, ParticipantKind, RoomEvent, Track } from "livekit-client";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { ApiError, api, isMemberView, meetingsApi, type LanguageSelection } from "../api";
import { useAuth } from "../auth";
import { effectiveLanguage, isMyTranslationTrack, micAllowedIdentities, needsTranslation, originalVolume } from "../lib/audioPolicy";
import { NATIVE_NAMES } from "../lib/languages";
import { liveStage } from "../lib/pipeline";
import { initialTranslatorState, parseTranslatorMessage, translatorReducer } from "../lib/translatorEvents";
import type { Room, TokenResponse } from "../types";
import { Switch } from "./call/Switch";
import { scriptFont } from "./call/TableArt";
import { CameraIcon, CameraOffIcon, CloseIcon, CopyIcon, MicIcon, MicOffIcon, PhoneIcon, PhoneOffIcon, SettingsIcon } from "./Icons";
import { LanguagePicker } from "./LanguagePicker";
import { Brand, ErrorBanner } from "./Layout";
import { Subtitles } from "./Subtitles";
import { CallStage } from "./call/CallStage";
import { LivePipeline } from "./call/LivePipeline";

import "./call/room.css";

const supportsOutputSelection = typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype;

function useAttributesRerender() {
  const room = useRoomContext();
  const [, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    room.on(RoomEvent.ParticipantAttributesChanged, bump);
    return () => {
      room.off(RoomEvent.ParticipantAttributesChanged, bump);
    };
  }, [room]);
}

/** Recording state pushed by the server in the room metadata (who agreed, whether it is on). */
function useRecordingState() {
  const room = useRoomContext();
  const read = useCallback(() => {
    try {
      const m = JSON.parse(room.metadata || "{}") as { save_transcript?: boolean; record_consent?: string[]; record_audio?: boolean };
      return { saving: Boolean(m.save_transcript), consented: m.record_consent ?? [], audio: Boolean(m.record_audio) };
    } catch {
      return { saving: false, consented: [] as string[], audio: false };
    }
  }, [room]);
  const [state, setState] = useState(read);
  useEffect(() => {
    const update = () => setState(read());
    update();
    room.on(RoomEvent.RoomMetadataChanged, update);
    return () => {
      room.off(RoomEvent.RoomMetadataChanged, update);
    };
  }, [room, read]);
  return state;
}

function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function formatClock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

interface Props {
  code: string;
  session: TokenResponse;
  mediaError: string;
  onClearError: () => void;
}

export function ActiveCall({ code, session, mediaError, onClearError }: Props) {
  const room = useRoomContext();
  const { user } = useAuth();
  const connection = useConnectionState();
  const remotes = useRemoteParticipants();
  useAttributesRerender();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const [info, setInfo] = useState<Room>(session.room);
  const [state, dispatch] = useReducer(translatorReducer, initialTranslatorState);
  const [origVolume, setOrigVolume] = useState(user?.preferences.original_voice_volume ?? 15);
  const [showSubtitles, setShowSubtitles] = useState(user?.preferences.show_subtitles ?? true);
  const [panel, setPanel] = useState(false);
  const [transcript, setTranscript] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === container.current);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setPanel(false); setTranscript(false); }
    };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await container.current?.requestFullscreen();
    } catch { setError("Full screen is unavailable in this browser."); }
  }
  const [error, setError] = useState("");
  const [ending, setEnding] = useState(false);
  const [translatorLate, setTranslatorLate] = useState(false);
  // Recording (voices + transcript): only after EVERY participant agrees (server enforces it too).
  // The room metadata tells everyone who has agreed, so the others see the request at once.
  const recording = useRecordingState();
  const [declinedAsk, setDeclinedAsk] = useState("");
  async function toggleTranscript(save = !recording.consented.includes(session.identity)) {
    try {
      await meetingsApi.callTranscriptConsent(code, save);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not change call recording");
    }
  }
  const now = useNow();

  useDataChannel("translator", (msg) => {
    // Only the translation agent may drive the subtitle/status UI.
    if (msg.from && !msg.from.isAgent) return;
    const parsed = parseTranslatorMessage(msg.payload);
    if (parsed) dispatch(parsed);
  });

  const me = info.participants.find((p) => p.is_you);
  const myIdentity = session.identity;
  const mySpoken = localParticipant.attributes.spoken_language || me?.spoken_language;
  const myListen = localParticipant.attributes.listen_language || me?.listen_language;
  const other = remotes.find((p) => !p.isAgent);
  const agent = remotes.find((p) => p.isAgent);
  const otherInfo = info.participants.find((p) => !p.is_you);
  const otherName = other?.name || otherInfo?.display_name || "Other participant";
  const otherSpoken = effectiveLanguage(
    other?.attributes.spoken_language || otherInfo?.spoken_language,
    other ? state.languageBySpeaker[other.identity] : undefined,
  );
  const otherIsPhone = other?.kind === ParticipantKind.SIP;
  const otherListen = other?.attributes.listen_language || otherInfo?.listen_language;
  const iNeedTranslation = needsTranslation(otherSpoken, myListen);
  const theyNeedTranslation = needsTranslation(mySpoken, otherListen);
  const anyTranslation = iNeedTranslation || theyNeedTranslation;
  const iConsented = recording.consented.includes(myIdentity);
  const othersAsked = recording.consented.some((id) => id !== myIdentity);
  const recordWhat = recording.audio ? "Voices and transcript" : "Transcript";
  const translatorAvailable =
    info.translation_enabled && Boolean(agent) && !["disabled", "limit", "error"].includes(state.availability);

  // Phone callers can't duck my original voice: while translation for them works, only the agent gets my mic.
  const agentIds = remotes.filter((p) => p.isAgent).map((p) => p.identity).join(",");
  useEffect(() => {
    const allowed = micAllowedIdentities({
      otherIsPhone,
      translationForOtherActive: theyNeedTranslation && translatorAvailable,
      agentIdentities: agentIds ? agentIds.split(",") : [],
    });
    localParticipant.setTrackSubscriptionPermissions(
      allowed === null,
      allowed?.map((participantIdentity) => ({ participantIdentity, allowAll: true })) ?? [],
    );
  }, [localParticipant, otherIsPhone, theyNeedTranslation, translatorAvailable, agentIds]);

  // Refresh server-side room info while waiting for the other person (to show their name/languages).
  const isDirect = Boolean(info.direct);
  useEffect(() => {
    if (other && otherInfo) return;
    const id = setInterval(() => {
      api.room(code).then((r) => isMemberView(r) && setInfo(r)).catch(() => undefined);
    }, isDirect ? 2000 : 5000);
    return () => clearInterval(id);
  }, [code, other, otherInfo, isDirect]);

  useEffect(() => {
    setTranslatorLate(false);
    if (!info.translation_enabled || agent || !other || !anyTranslation) return;
    const id = setTimeout(() => setTranslatorLate(true), 10000);
    return () => clearTimeout(id);
  }, [info.translation_enabled, agent, other, anyTranslation]);

  const tracks = useTracks([Track.Source.Microphone], { onlySubscribed: true });
  const audioElements = tracks
    .filter((t) => !t.participant.isLocal)
    .map((t) => {
      if (t.participant.isAgent) {
        if (!isMyTranslationTrack(t.publication?.trackName, myIdentity)) return null;
        return <AudioTrack key={t.publication?.trackSid} trackRef={t} volume={1} />;
      }
      const volume = originalVolume({
        otherSpokenLanguage: effectiveLanguage(t.participant.attributes.spoken_language, state.languageBySpeaker[t.participant.identity]),
        myListenLanguage: myListen,
        translatorAvailable,
        originalVoiceVolume: origVolume,
      });
      return <AudioTrack key={t.publication?.trackSid} trackRef={t} volume={volume} />;
    });

  const startedAt = info.started_at ? new Date(info.started_at).getTime() : now;
  const elapsed = (now - startedAt) / 1000;
  const remaining = info.max_duration_seconds - elapsed;

  const endCall = useCallback(async () => {
    setEnding(true);
    try {
      await api.end(code);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not end the call on the server");
    }
    await room.disconnect();
  }, [code, room]);

  const toggleMic = () => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled).catch(() => setError("Could not access the microphone."));

  const toggleCamera = () =>
    void localParticipant.setCameraEnabled(!isCameraEnabled).catch(() => setError("Could not access the camera. Allow it in your browser settings."));
  const cameras = useTracks([Track.Source.Camera], { onlySubscribed: false });
  const remoteCam = cameras.find((t) => !t.participant.isLocal && !t.participant.isAgent && t.publication?.track && !t.publication.isMuted);
  const localCam = cameras.find((t) => t.participant.isLocal && t.publication?.track && !t.publication.isMuted);
  const lastLine = state.lines[state.lines.length - 1];
  const partial = other && state.partialBySpeaker[other.identity];
  const caption = partial || (other && lastLine?.speaker === other.identity && !lastLine.skipped
    ? lastLine.translation || lastLine.original : "");
  const showFeed = showSubtitles && transcript && !panel;

  const nameOf = (identity: string) => (identity === myIdentity ? "You" : identity === other?.identity ? otherName : identity);

  return (
    <div ref={container} className="call-night room-shell bg-canvas text-ink">
      {audioElements}
      <header className="room-top">
        <div className="room-info">
          <Brand />
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <ConnectionChip state={connection} />
            <TranslatorChip enabled={info.translation_enabled} agentPresent={Boolean(agent)} availability={state.availability} needed={anyTranslation} />
            {recording.saving && (
              <span className="chip animate-pulse bg-danger-soft font-bold text-danger" title={`${recordWhat} — everyone agreed`}>
                ● REC
              </span>
            )}
            <span className="room-time" title="Call time / limit" role="timer">
              {formatClock(elapsed)} / {formatClock(info.max_duration_seconds)}
            </span>
          </div>
          {document.fullscreenEnabled && <button className="room-expand" onClick={() => void toggleFullscreen()} aria-label={fullscreen ? "Exit full screen" : "Full screen"} title={fullscreen ? "Exit full screen" : "Full screen"}>
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={fullscreen ? "M3 9h6V3m6 0v6h6M3 15h6v6m6 0v-6h6" : "M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6"} />
            </svg>
          </button>}
        </div>
      </header>

      <div className="room-alerts">
        <StartAudio label="Tap to enable call audio" className="btn-primary w-full" />
        {othersAsked && !iConsented && declinedAsk !== recording.consented.join() && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-warn bg-warn-soft px-4 py-3 text-sm font-semibold text-warn shadow-[3px_3px_0_var(--color-warn)]">
            <span>
              <strong>{otherName}</strong> wants to record this call ({recordWhat.toLowerCase()}). It is saved only if you agree too.
            </span>
            <span className="flex gap-2">
              <button className="btn-secondary h-9" onClick={() => setDeclinedAsk(recording.consented.join())}>
                No
              </button>
              <button className="btn-primary h-9" onClick={() => void toggleTranscript(true)}>
                Agree
              </button>
            </span>
          </div>
        )}
        {(mediaError || error) && (
          <ErrorBanner
            message={mediaError || error}
            onDismiss={() => {
              setError("");
              onClearError();
            }}
          />
        )}
        {connection === ConnectionState.Reconnecting && (
          <Banner tone="warn">Connection unstable — reconnecting… Audio will resume automatically.</Banner>
        )}
        {translatorLate && (
          <Banner tone="warn">The AI translator has not joined yet. You can hear the original voice; translation starts when it connects.</Banner>
        )}
        {state.availability === "disabled" && (
          <Banner tone="warn">AI translation is unavailable on the server ({state.availabilityMessage || "disabled"}). You hear the original voice.</Banner>
        )}
        {state.availability === "limit" && (
          <Banner tone="warn">Translation stopped: {limitMessage(state.availabilityMessage)} You now hear the original voice.</Banner>
        )}
        {state.availability === "error" && <Banner tone="danger">Translation stopped: {state.availabilityMessage}</Banner>}
        {state.notice && state.availability === "ready" && <Banner tone="info">{state.notice}</Banner>}
        {remaining < 60 && remaining > 0 && <Banner tone="warn">The call ends in {Math.ceil(remaining)} s (duration limit).</Banner>}

      </div>
      <main className="room-main">
        <section className="room-scene" aria-label={info.video_enabled ? "Video call" : "Voice call"}>
          {info.video_enabled && remoteCam ? (
            <VideoTrack trackRef={remoteCam} className="room-remote" />
          ) : other ? (
            <CallStage
              me={{ participant: localParticipant, name: "You", initial: (me?.display_name || "Y").slice(0, 1).toUpperCase(), language: mySpoken, muted: !isMicrophoneEnabled }}
              other={{ participant: other, name: otherName, initial: otherName.slice(0, 1).toUpperCase(), language: otherSpoken,
                status: info.video_enabled ? otherName + "’s camera is off" : undefined }}
              live={liveStage(state.activity[myIdentity], state.activity[other.identity]) >= 0}
            />
          ) : (
            <div className="room-wait">
              {info.direct ? (
                <RingingCard name={info.direct.callee_name} status={info.direct.status} onCancel={() => void endCall()} />
              ) : (
                <InviteCard code={code} hasJoinedBefore={Boolean(otherInfo)} name={otherInfo?.display_name} />
              )}
            </div>
          )}
          {info.video_enabled && localCam && <div className="room-self">
            <VideoTrack trackRef={localCam} className="h-full w-full object-cover [transform:scaleX(-1)]" />
            <span>{isMicrophoneEnabled ? "You" : "You · muted"}</span>
          </div>}
          {info.video_enabled && remoteCam && other && <SpeakingName participant={other} name={otherName} />}
          {showSubtitles && other && !showFeed && (
            <div className="room-caption" aria-live="polite">
              {caption && <p lang={partial ? otherSpoken : lastLine?.translation ? lastLine.translationLanguage : otherSpoken}>{caption}{partial ? "…" : ""}</p>}
              <button onClick={() => { setPanel(false); setTranscript(true); }}>View transcript</button>
            </div>
          )}
        </section>
        {(panel || showFeed) && (
          <aside className="room-panel" aria-label={panel ? "Call settings" : "Transcript"}>
            <button className="room-close" aria-label="Close panel" onClick={() => { setPanel(false); setTranscript(false); }}><CloseIcon /></button>
            {panel ? <>
              <h2 className="page-title">Call settings</h2>
              {other && <div className="room-directions">
                <Direction from={mySpoken} to={otherListen} label={`You → ${otherName}`} />
                <Direction from={otherSpoken} to={myListen} label={`${otherName} → You`} />
              </div>}
              <SettingsPanel code={code}
                current={{ spoken_language: mySpoken ?? "ta-IN", listen_language: myListen ?? "ta-IN", voice: me?.voice }}
                origVolume={origVolume} setOrigVolume={setOrigVolume}
                showSubtitles={showSubtitles} setShowSubtitles={setShowSubtitles} onRoomUpdate={setInfo}
              />
              {other && <LivePipeline states={[state.activity[myIdentity], state.activity[other.identity]]} metrics={state.lastMetrics} />}
            </> : <Subtitles state={state} myIdentity={myIdentity} nameOf={nameOf} saving={recording.saving} partialEnabled />}
          </aside>
        )}
      </main>

      <footer className="room-footer">
        <div className="room-dock">
          <Control label={isMicrophoneEnabled ? "Mute" : "Unmute"} onClick={toggleMic} pressed={!isMicrophoneEnabled} title={isMicrophoneEnabled ? "Mute microphone" : "Unmute microphone"}>
            {isMicrophoneEnabled ? <MicIcon /> : <MicOffIcon />}
          </Control>
          {info.video_enabled && (
            <Control label={isCameraEnabled ? "Camera" : "Cam off"} onClick={toggleCamera} pressed={!isCameraEnabled} title={isCameraEnabled ? "Turn camera off" : "Turn camera on"}>
              {isCameraEnabled ? <CameraIcon /> : <CameraOffIcon />}
            </Control>
          )}
          <Control label="Subtitles" onClick={() => setShowSubtitles(!showSubtitles)} pressed={showSubtitles} pressedIsOn title={showSubtitles ? "Hide subtitles" : "Show subtitles"}>
            <span className="text-sm font-black tracking-tight" aria-hidden="true">CC</span>
          </Control>
          <Control label="Settings" onClick={() => { setTranscript(false); setPanel(!panel); }} pressed={panel} pressedIsOn title="Audio, language and subtitle settings">
            <SettingsIcon />
          </Control>
          <div className="flex flex-col items-center gap-1">
            <button
              onClick={() => void toggleTranscript()}
              aria-pressed={iConsented}
              className="room-record"
              aria-label={recording.saving ? "Stop recording" : iConsented ? "Withdraw recording request" : othersAsked ? "Agree to record" : "Record call"}
              title={`${recordWhat}. Everyone must agree before recording starts.`}
            >
              <span aria-hidden="true" />
            </button>
            <span>{recording.saving ? "Stop rec" : iConsented ? "Waiting" : othersAsked ? "Agree" : "Record"}</span>
          </div>
          <div className="flex flex-col items-center gap-1">
            <button
              onClick={() => void endCall()}
              disabled={ending}
              className="room-end"
              aria-label={ending ? "Ending the call" : "End call"}
            >
              <PhoneOffIcon width={26} height={26} />
            </button>
            <span className="text-xs font-bold text-danger">{ending ? "Ending…" : "End"}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

/** A round call control with its label underneath (Mute, Camera, Subtitles, Settings). */
function Control({ label, onClick, pressed, pressedIsOn, title, children }: { label: string; onClick: () => void; pressed?: boolean; pressedIsOn?: boolean; title?: string; children: React.ReactNode }) {
  const on = pressedIsOn ? pressed : false;
  const alert = !pressedIsOn && pressed;
  return (
    <div className="flex flex-col items-center gap-1">
      <button
        onClick={onClick}
        aria-pressed={pressed}
        title={title}
        aria-label={title ?? label}
        className={alert ? "room-off" : on ? "room-on" : ""}
      >
        {children}
      </button>
      <span className="text-xs font-semibold text-muted">{label}</span>
    </div>
  );
}

function SpeakingName({participant, name}: {participant: import("livekit-client").Participant; name:string}) {
  const speaking = useIsSpeaking(participant);
  return <div className="room-name" data-speaking={speaking}>
    <i aria-hidden="true" />{name}
  </div>;
}

function limitMessage(reason: string): string {
  if (reason.includes("credits")) return "the AI provider's credits are exhausted.";
  if (reason.startsWith("daily")) return "today's usage limit was reached.";
  if (reason.startsWith("per_call")) return "this call's usage limit was reached.";
  if (reason === "max_call_duration") return "the maximum call duration was reached.";
  return reason ? `${reason.replace(/_/g, " ")}.` : "a usage limit was reached.";
}

function Banner({ tone, children }: { tone: "warn" | "danger" | "info"; children: React.ReactNode }) {
  const styles = {
    warn: "border-warn bg-warn-soft text-warn",
    danger: "border-danger bg-danger-soft text-danger",
    info: "border-brand bg-brand-soft text-brand",
  }[tone];
  return (
    <div role="status" className={`rounded-2xl border-2 px-4 py-2.5 text-sm font-semibold ${styles}`}>
      {children}
    </div>
  );
}

function ConnectionChip({ state }: { state: ConnectionState }) {
  const map: Record<string, [string, string]> = {
    [ConnectionState.Connected]: ["Connected", "bg-accent-soft text-accent"],
    [ConnectionState.Connecting]: ["Connecting…", "bg-subtle text-muted"],
    [ConnectionState.Reconnecting]: ["Reconnecting…", "bg-warn-soft text-warn"],
    [ConnectionState.SignalReconnecting]: ["Reconnecting…", "bg-warn-soft text-warn"],
    [ConnectionState.Disconnected]: ["Disconnected", "bg-danger-soft text-danger"],
  };
  const [label, cls] = map[state] ?? [state, "bg-subtle text-muted"];
  return (
    <span className={`chip ${cls}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" /> {label}
    </span>
  );
}

function TranslatorChip(props: { enabled: boolean; agentPresent: boolean; availability: string; needed: boolean }) {
  let label = "AI translation active";
  let cls = "bg-brand-soft text-brand";
  if (!props.enabled || props.availability === "disabled") [label, cls] = ["Translation off", "bg-subtle text-muted"];
  else if (!props.needed) [label, cls] = ["Same language — no translation", "bg-subtle text-muted"];
  else if (props.availability === "limit" || props.availability === "error") [label, cls] = ["Translation stopped", "bg-warn-soft text-warn"];
  else if (!props.agentPresent) [label, cls] = ["Translator connecting…", "bg-subtle text-muted"];
  return <span className={`chip ${cls}`}>{label}</span>;
}

function Direction({ from, to, label }: { from?: string; to?: string; label: string }) {
  const same = from === to;
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted">{label}</span>
      <span className="flex items-center gap-1.5 font-bold">
        <span className={scriptFont(from)}>{NATIVE_NAMES[from ?? ""] ?? from}</span>
        {same ? (
          <span className="text-xs font-normal text-muted">(no translation)</span>
        ) : (
          <>
            <span aria-hidden="true" className="text-neon">→</span>
            <span className={scriptFont(to)}>{NATIVE_NAMES[to ?? ""] ?? to}</span>
          </>
        )}
      </span>
    </div>
  );
}

/** App-to-app call placed from the dialer: no invite code, the other person's app rings. */
function RingingCard({ name, status, onCancel }: { name: string; status: string; onCancel: () => void }) {
  const text: Record<string, string> = {
    ringing: "Ringing…",
    answered: "Answered — connecting…",
    declined: "Declined the call",
    missed: "Did not answer",
    cancelled: "Call cancelled",
    ended: "Call ended",
  };
  return (
    <div className="card p-5 text-center">
      <span className="mx-auto mb-3 grid h-14 w-14 animate-pulse-ring place-items-center rounded-full border-[2.5px] border-edge bg-saffron text-[#1c1712]">
        <PhoneIcon width={24} height={24} />
      </span>
      <div className="page-title text-[1.5rem]">{name}</div>
      <p className={`mt-1 text-sm ${status === "ringing" || status === "answered" ? "text-muted" : "text-danger"}`} aria-live="polite">
        {text[status] ?? status}
      </p>
      {status === "ringing" && (
        <button onClick={onCancel} className="btn-secondary mt-3 w-full">
          Cancel
        </button>
      )}
    </div>
  );
}

function InviteCard({ code, hasJoinedBefore, name }: { code: string; hasJoinedBefore: boolean; name?: string }) {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/join/${code}`;
  const copy = () =>
    navigator.clipboard
      ?.writeText(link)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => undefined);
  return (
    <div className="card p-4">
      <div className="page-title text-[1.4rem]">{hasJoinedBefore ? `Waiting for ${name ?? "the other person"}…` : "Invite the other person"}</div>
      <p className="mt-1 text-xs text-muted">Share this code or link. They need an account to join.</p>
      <div className="mt-3 rounded-xl border-2 border-dashed border-edge bg-butter px-3 py-3 text-center font-mono text-2xl font-medium tracking-[0.25em] text-[#1c1712]">{code}</div>
      <button onClick={copy} className="btn-secondary mt-3 w-full">
        <CopyIcon width={16} height={16} /> {copied ? "Link copied" : "Copy invite link"}
      </button>
    </div>
  );
}

function SettingsPanel(props: {
  code: string;
  current: LanguageSelection;
  origVolume: number;
  setOrigVolume: (n: number) => void;
  showSubtitles: boolean;
  setShowSubtitles: (b: boolean) => void;
  onRoomUpdate: (r: Room) => void;
}) {
  const room = useRoomContext();
  const [sel, setSel] = useState<LanguageSelection>(props.current);
  const [msg, setMsg] = useState("");
  const outputs = useMediaDeviceSelect({ kind: "audiooutput", room, requestPermissions: false });
  const inputs = useMediaDeviceSelect({ kind: "audioinput", room, requestPermissions: false });

  async function applyLanguages() {
    setMsg("");
    try {
      const updated = await api.changeLanguages(props.code, sel);
      props.onRoomUpdate(updated);
      setMsg(updated.live_update_applied ? "Languages updated for this call." : "Saved; applies when you rejoin.");
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : "Could not update languages");
    }
  }

  return (
    <div className="grid min-w-0 gap-5 py-4">
      <div className="space-y-4">
        <h2 className="page-title text-[1.35rem]">Audio</h2>
        <label className="block">
          <span className="label">Microphone</span>
          <select className="field" value={inputs.activeDeviceId} onChange={(e) => void inputs.setActiveMediaDevice(e.target.value)}>
            {inputs.devices.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || "Microphone"}
              </option>
            ))}
          </select>
        </label>
        {supportsOutputSelection && outputs.devices.length > 0 && (
          <label className="block">
            <span className="label">Speaker / headphones</span>
            <select className="field" value={outputs.activeDeviceId} onChange={(e) => void outputs.setActiveMediaDevice(e.target.value)}>
              {outputs.devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || "Speaker"}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="block">
          <span className="label">Original voice under the translation: {props.origVolume}%</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={props.origVolume}
            onChange={(e) => props.setOrigVolume(Number(e.target.value))}
            className="w-full accent-[var(--color-brand)]"
          />
        </label>
        <Switch checked={props.showSubtitles} onChange={props.setShowSubtitles} title="Show live subtitles" />
        <p className="text-xs text-muted">Tip: headphones give the best translation quality and prevent echo.</p>
      </div>
      <div className="space-y-4">
        <h2 className="page-title text-[1.35rem]">Languages for this call</h2>
        <LanguagePicker value={sel} onChange={setSel} showVoice={false} />
        <button className="btn-secondary" onClick={() => void applyLanguages()}>
          Apply
        </button>
        {msg && <p className="text-xs text-muted">{msg}</p>}
      </div>
    </div>
  );
}
