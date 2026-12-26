import {
  AndroidAudioTypePresets,
  AudioSession,
  LiveKitRoom,
  useConnectionState,
  useDataChannel,
  useLocalParticipant,
  useRemoteParticipants,
  useRoomContext,
  useTracks,
  VideoTrack,
} from "@livekit/react-native";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { ConnectionState, DisconnectReason, LocalVideoTrack, ParticipantKind, RoomEvent, Track } from "livekit-client";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { PermissionsAndroid, Platform, Pressable, ScrollView, Share, Text, View } from "react-native";

import { ApiError, api, isMemberView, phoneApi, recordingApi } from "../../api";
import { useAuth } from "../../auth";
import { CallControls } from "../../components/CallControls";
import { InCallOptions, useOriginalVoice } from "../../components/CallOptions";
import { CallStage, NIGHT } from "../../components/CallStage";
import { LivePipeline } from "../../components/LivePipeline";
import { Banner, Button, Card, Chip, Muted, Screen, colors, styles } from "../../components/ui";
import { effectiveLanguage, micAllowedIdentities, needsTranslation, originalVolume } from "../../lib/audioPolicy";
import { NATIVE_NAMES, languageName } from "../../lib/languages";
import { liveStage } from "../../lib/pipeline";
import { initialTranslatorState, parseTranslatorMessage, translatorReducer } from "../../lib/translatorEvents";
import type { Room, TokenResponse } from "../../types";

async function ensureMicPermission(): Promise<boolean> {
  if (Platform.OS !== "android") return true; // iOS prompts on first use (NSMicrophoneUsageDescription)
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
    title: "Microphone access",
    message: "Your voice is sent in the call so it can be translated.",
    buttonPositive: "Allow",
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

/** Video calls only. Refusing keeps the call going with audio. */
async function ensureCameraPermission(): Promise<boolean> {
  if (Platform.OS !== "android") return true; // NSCameraUsageDescription
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA, {
    title: "Camera access",
    message: "Your camera is shown to the other person in video calls.",
    buttonPositive: "Allow",
  });
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

// ~360p keeps mobile data use modest; translation does not depend on video quality.
const CAMERA_OPTIONS = { resolution: { width: 640, height: 360, frameRate: 24 } };

export default function CallScreen() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const [session, setSession] = useState<TokenResponse | null>(null);
  const [camera, setCamera] = useState(false);
  const [error, setError] = useState("");
  const [disconnected, setDisconnected] = useState(false);
  const inFlight = useRef(false);

  // Route audio like a phone call (earpiece/speaker, echo cancellation, audio focus).
  useEffect(() => {
    let active = true;
    (async () => {
      await AudioSession.configureAudio({ android: { audioTypeOptions: AndroidAudioTypePresets.communication } });
      if (active) await AudioSession.startAudioSession();
    })();
    return () => {
      active = false;
      void AudioSession.stopAudioSession();
    };
  }, []);

  const connect = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setError("");
    setDisconnected(false);
    try {
      if (!(await ensureMicPermission())) {
        setError("Microphone permission is required for calls. Enable it in Android Settings → Apps.");
        return;
      }
      const token = await api.token(code);
      setCamera(token.room.video_enabled && (await ensureCameraPermission()));
      setSession(token);
    } catch (err) {
      if (err instanceof ApiError && err.status === 410) router.replace(`/summary/${code}`);
      else setError(err instanceof ApiError ? err.message : "Could not connect to the call");
    } finally {
      inFlight.current = false;
    }
  }, [code]);

  useEffect(() => {
    // Connecting on mount is the intended effect; connect() sets state as it progresses.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void connect();
  }, [connect]);

  const onDisconnected = useCallback(
    (reason?: DisconnectReason) => {
      if (reason === DisconnectReason.ROOM_DELETED || reason === DisconnectReason.CLIENT_INITIATED) {
        router.replace(`/summary/${code}`);
      } else {
        setSession(null);
        setDisconnected(true);
      }
    },
    [code],
  );

  if (!session) {
    return (
      <Screen>
        {error ? <Banner tone="danger">{error}</Banner> : null}
        {disconnected && <Banner tone="warn">You were disconnected. The call may still be running.</Banner>}
        {!error && !disconnected ? (
          <Muted>Connecting…</Muted>
        ) : (
          <View style={{ gap: 10 }}>
            <Button label="Reconnect" onPress={() => void connect()} />
            <Button label="Leave" variant="secondary" onPress={() => router.replace(`/summary/${code}`)} />
          </View>
        )}
      </Screen>
    );
  }

  return (
    <LiveKitRoom
      serverUrl={session.url}
      token={session.token}
      connect
      audio
      video={camera ? CAMERA_OPTIONS : false}
      options={{ adaptiveStream: false, dynacast: false, videoCaptureDefaults: CAMERA_OPTIONS }}
      onDisconnected={onDisconnected}
      onError={(err) => {
        if (!/client initiated disconnect/i.test(err.message)) setError(err.message);
      }}
    >
      <CallView code={code} session={session} error={error} />
    </LiveKitRoom>
  );
}

const ACTIVITY: Record<string, string> = {
  listening: "Speaking…",
  transcribing: "Recognising speech…",
  translating: "Translating…",
  speaking: "Playing translation…",
  reconnecting: "Recognition reconnecting…",
  error: "Last sentence failed",
  limit: "Translation stopped",
};

const DIRECT_TEXT: Record<string, string> = {
  ringing: "Ringing…",
  answered: "Answered — connecting…",
  declined: "Declined the call",
  missed: "Did not answer",
  cancelled: "Call cancelled",
  ended: "Call ended",
};

function CallView({ code, session, error }: { code: string; session: TokenResponse; error: string }) {
  const room = useRoomContext();
  const { user } = useAuth();
  const navigation = useNavigation();
  const connection = useConnectionState();
  const remotes = useRemoteParticipants();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const [state, dispatch] = useReducer(translatorReducer, initialTranslatorState);
  const [info, setInfo] = useState<Room>(session.room);
  // Video calls default to the loudspeaker: the phone is held away from the ear.
  const [captions, setCaptions] = useState(user?.preferences.show_subtitles !== false);
  const feed = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const follow = useRef(true);
  const [details, setDetails] = useState(false);
  const [deviceError, setDeviceError] = useState("");
  const [speaker, setSpeaker] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [ending, setEnding] = useState(false);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    room.on(RoomEvent.ActiveSpeakersChanged, bump);
    room.on(RoomEvent.ParticipantAttributesChanged, bump);
    return () => {
      room.off(RoomEvent.ActiveSpeakersChanged, bump);
      room.off(RoomEvent.ParticipantAttributesChanged, bump);
    };
  }, [room]);

  // Recording (voices + transcript) only when EVERY participant agrees. The server puts who has agreed
  // into the room metadata, so the other person sees the request at once.
  const readRecording = useCallback(() => {
    try {
      const m = JSON.parse(room.metadata || "{}") as { save_transcript?: boolean; record_consent?: string[]; record_audio?: boolean };
      return { saving: Boolean(m.save_transcript), consented: m.record_consent ?? [], audio: Boolean(m.record_audio) };
    } catch {
      return { saving: false, consented: [] as string[], audio: false };
    }
  }, [room]);
  const [recording, setRecording] = useState(readRecording);
  const [declinedAsk, setDeclinedAsk] = useState("");
  useEffect(() => {
    const update = () => setRecording(readRecording());
    update();
    room.on(RoomEvent.RoomMetadataChanged, update);
    return () => {
      room.off(RoomEvent.RoomMetadataChanged, update);
    };
  }, [room, readRecording]);
  const [recordError, setRecordError] = useState("");
  async function setRecordConsent(save: boolean) {
    setRecordError("");
    try {
      await recordingApi.consent(code, save);
    } catch (err) {
      setRecordError(err instanceof ApiError ? err.message : "Could not change call recording");
    }
  }

  useDataChannel("translator", (msg) => {
    if (msg.from && !msg.from.isAgent) return;
    const parsed = parseTranslatorMessage(msg.payload);
    if (parsed) dispatch(parsed);
  });

  const myIdentity = session.identity;
  const me = info.participants.find((p) => p.is_you);
  const myListen = localParticipant.attributes.listen_language || me?.listen_language;
  const mySpoken = localParticipant.attributes.spoken_language || me?.spoken_language;
  const other = remotes.find((p) => !p.isAgent);
  const agent = remotes.find((p) => p.isAgent);
  const otherIsPhone = other?.kind === ParticipantKind.SIP;
  const otherName = other?.name || info.participants.find((p) => !p.is_you)?.display_name || "Caller";
  const otherSpoken = effectiveLanguage(other?.attributes.spoken_language, other ? state.languageBySpeaker[other.identity] : undefined);
  const otherListen = other?.attributes.listen_language;
  const translatorAvailable = info.translation_enabled && Boolean(agent) && !["disabled", "limit", "error"].includes(state.availability);
  const theyNeedTranslation = needsTranslation(mySpoken, otherListen) || (otherIsPhone && !otherListen);
  const [origVolume] = useOriginalVoice();

  const iConsented = recording.consented.includes(myIdentity);
  const othersAsked = recording.consented.some((id) => id !== myIdentity);
  const recordWhat = recording.audio ? "voices and transcript" : "transcript";

  // App-to-app call from the dialer: follow ringing → answered / declined / missed until they join.
  const ringing = Boolean(info.direct) && !other;
  useEffect(() => {
    if (!ringing) return;
    const id = setInterval(() => {
      api.room(code).then((r) => isMemberView(r) && setInfo(r)).catch(() => undefined);
    }, 2000);
    return () => clearInterval(id);
  }, [ringing, code]);

  // Normal phone call bridged through LiveKit SIP: sip.callStatus is dialing → active → hangup.
  const phone = info.phone;
  const sipStatus = other?.attributes["sip.callStatus"];
  const phoneLive = Boolean(phone && other && (sipStatus === "active" || (phone.direction === "inbound" && sipStatus !== "hangup")));
  const reported = useRef(false);
  useEffect(() => {
    if (!phone || phone.direction !== "outbound" || sipStatus !== "active" || reported.current) return;
    reported.current = true;
    void phoneApi.connected(phone.id).catch(() => undefined);
  }, [phone, sipStatus]);

  useEffect(() => {
    navigation.setOptions({ headerStyle: {backgroundColor:NIGHT.bg}, headerTintColor:NIGHT.ink, title: phone ? phone.remote_number || "Phone call" : other ? otherName : "Waiting…" });
  }, [navigation, other, otherName, phone]);

  // Duck the other person's original voice under the translation (react-native-webrtc per-track volume).
  const tracks = useTracks([Track.Source.Microphone], { onlySubscribed: true });
  useEffect(() => {
    for (const t of tracks) {
      if (t.participant.isLocal || t.participant.isAgent) continue;
      const volume = originalVolume({
        otherSpokenLanguage: effectiveLanguage(t.participant.attributes.spoken_language, state.languageBySpeaker[t.participant.identity]),
        myListenLanguage: myListen,
        translatorAvailable,
        originalVoiceVolume: origVolume,
      });
      const mst = t.publication?.track?.mediaStreamTrack as unknown as { _setVolume?: (v: number) => void } | undefined;
      mst?._setVolume?.(volume);
    }
  }, [tracks, myListen, translatorAvailable, origVolume, state.languageBySpeaker]);

  // Phone callers can't duck my original voice: while translation for them works, only the agent hears my mic.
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

  const cameras = useTracks([Track.Source.Camera], { onlySubscribed: false });
  const remoteCam = cameras.find((t) => !t.participant.isLocal && !t.participant.isAgent && t.publication?.track && !t.publication.isMuted);
  const localCam = cameras.find((t) => t.participant.isLocal && t.publication?.track && !t.publication.isMuted);

  const speakerSet = useRef(false);
  useEffect(() => {
    if (!info.video_enabled || connection !== ConnectionState.Connected || speakerSet.current || Platform.OS === "ios") return;
    speakerSet.current = true;
    void AudioSession.selectAudioOutput("speaker").then(() => setSpeaker(true)).catch(() => setDeviceError("Could not switch to the loudspeaker."));
  }, [info.video_enabled, connection]);

  async function changeDevice(action: () => Promise<unknown>) {
    setDeviceError("");
    try { await action(); }
    catch { setDeviceError("Could not change the device. Check permissions and try again."); }
  }

  async function toggleCamera() {
    if (!isCameraEnabled && Platform.OS === "android" && !(await ensureCameraPermission())) {
      setDeviceError("Allow camera access in Settings to share video.");
      return;
    }
    await localParticipant.setCameraEnabled(!isCameraEnabled, CAMERA_OPTIONS);
  }

  async function flipCamera() {
    const track = localParticipant.getTrackPublication(Track.Source.Camera)?.track;
    if (!(track instanceof LocalVideoTrack)) return;
    const next = facing === "user" ? "environment" : "user";
    await track.restartTrack({ ...CAMERA_OPTIONS, facingMode: next });
    setFacing(next);
  }

  async function toggleSpeaker() {
    if (Platform.OS === "ios") return AudioSession.showAudioRoutePicker();
    const outputs = await AudioSession.getAudioOutputs();
    const next = speaker ? (outputs.includes("earpiece") ? "earpiece" : outputs[0]) : "speaker";
    if (next) {
      await AudioSession.selectAudioOutput(next);
      setSpeaker(!speaker);
    }
  }

  async function endCall() {
    setEnding(true);
    await api.end(code).catch(() => undefined);
    await room.disconnect();
  }

  const started = info.started_at ? new Date(info.started_at).getTime() : now;
  const elapsed = Math.max(0, Math.floor((now - started) / 1000));
  const remaining = info.max_duration_seconds - elapsed;
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  const nameOf = (id: string) => (id === myIdentity ? "You" : id === other?.identity ? otherName : id);
  const partials = Object.entries(state.partialBySpeaker);
  const last = state.lines[state.lines.length - 1];
  const partial = other && state.partialBySpeaker[other.identity];
  const caption = partial || (other && last?.speaker === other.identity && !last.skipped ? last.translation || last.original : "");
  const video = info.video_enabled ? remoteCam : undefined;
  const inCall = Boolean(other && (!phone || phoneLive));

  return (
    <Screen style={{ padding: 6, backgroundColor: NIGHT.bg }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginVertical: 8, justifyContent: "center" }}>
        <Chip
          label={connection === ConnectionState.Connected ? "Connected" : connection === ConnectionState.Reconnecting ? "Reconnecting…" : "Connecting…"}
          tone={connection === ConnectionState.Connected ? "accent" : "warn"}
        />
        <Chip
          label={!info.translation_enabled || state.availability === "disabled" ? "Translation off" : ["limit","error"].includes(state.availability) ? "Translation stopped" : agent ? "AI translation active" : "Translator connecting…"}
          tone={agent && info.translation_enabled ? "brand" : "muted"}
        />
        <Chip label={`${clock(elapsed)} / ${clock(info.max_duration_seconds)}`} />
        {otherIsPhone && <Chip label="Phone call" tone="warn" />}
        {recording.saving && <Chip label="● REC" tone="danger" />}
      </View>
      {mySpoken && myListen ? <InCallOptions code={code} current={{ spoken_language: mySpoken, listen_language: myListen }} onRoomUpdate={setInfo} /> : null}
      <ScrollView style={{maxHeight:"32%", flexGrow:0}}>
      {deviceError ? <Banner tone="danger">{deviceError}</Banner> : null}
      {othersAsked && !iConsented && declinedAsk !== recording.consented.join() && (
        <Card style={{ backgroundColor: colors.warnSoft, borderColor: colors.warn }}>
          <Text style={{ color: colors.ink, fontWeight: "600" }}>
            {otherName} wants to record this call ({recordWhat}). It is saved only if you agree too.
          </Text>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
            <Button label="No" variant="secondary" onPress={() => setDeclinedAsk(recording.consented.join())} style={{ flex: 1 }} />
            <Button label="Agree" onPress={() => void setRecordConsent(true)} style={{ flex: 1 }} />
          </View>
        </Card>
      )}
      {recordError ? <Banner tone="danger">{recordError}</Banner> : null}

      {error ? <Banner tone="danger">{error}</Banner> : null}
      {state.availability === "limit" && <Banner tone="warn">Translation stopped (usage limit). You hear the original voice.</Banner>}
      {state.availability === "disabled" && <Banner tone="warn">AI translation is unavailable on the server. You hear the original voice.</Banner>}
      {remaining < 60 && remaining > 0 && <Banner tone="warn">Call ends in {remaining} s (duration limit).</Banner>}

      {state.availability === "error" && <Banner tone="danger">Translation stopped. {state.availabilityMessage}</Banner>}
      </ScrollView>
      <View style={{flex:1, backgroundColor:NIGHT.panel, borderRadius:22, overflow:"hidden", justifyContent:"center"}}>
        {inCall && !details && (
          video ? <VideoTrack trackRef={video} style={{flex:1}} objectFit="cover"/> : (
            <View style={{flex:1,justifyContent:"center"}}>
      <CallStage
        meSpeaking={localParticipant.isSpeaking && isMicrophoneEnabled}
        otherSpeaking={Boolean(other?.isSpeaking)}
        meName="You"
        meInitial={(me?.display_name || user?.preferences.display_name || "Y").slice(0, 1).toUpperCase()}
        meLang={mySpoken}
        meMuted={!isMicrophoneEnabled}
        otherName={phone ? phone.remote_number || "Phone" : other ? otherName : "Waiting…"}
        otherInitial={phone ? "☎" : other ? otherName.slice(0, 1).toUpperCase() : "?"}
        otherLang={otherSpoken}
        live={liveStage(state.activity[myIdentity], other ? state.activity[other.identity] : undefined) >= 0}
        clock={clock(elapsed)}
      />

              {info.video_enabled && <Text style={{color:NIGHT.muted,textAlign:"center"}}>{otherName}’s camera is off</Text>}
            </View>
          )
        )}
        {(!inCall || details) && (
          <ScrollView contentContainerStyle={{padding:12,paddingTop:localCam && !inCall ? 142 : 12,flexGrow:1,justifyContent:inCall ? "flex-start" : "center"}}>
      {phone && !phoneLive ? (
        <Card>
          <Text style={styles.label}>{phone.direction === "outbound" ? "Calling" : "Connecting"} {phone.remote_number}</Text>
          <Muted>{other ? "Ringing… the call is translated once they answer." : "Dialling…"}</Muted>
        </Card>
      ) : !other && info.direct ? (
        <Card>
          <Text style={{ fontSize: 22, fontWeight: "700", color: colors.ink, textAlign: "center" }}>{info.direct.callee_name}</Text>
          <Muted style={{ textAlign: "center", marginVertical: 8, color: ["ringing", "answered"].includes(info.direct.status) ? colors.muted : colors.danger }}>
            {DIRECT_TEXT[info.direct.status] ?? info.direct.status}
          </Muted>
          {info.direct.status === "ringing" && <Button label="Cancel" variant="secondary" onPress={() => void endCall()} />}
        </Card>
      ) : !other ? (
        <Card>
          <Text style={styles.label}>Invite the other person</Text>
          <Text style={{ color:colors.ink, fontSize: 28, fontWeight: "800", letterSpacing: 6, textAlign: "center", marginVertical: 10 }}>{code}</Text>
          <Button label="Share invite code" variant="secondary" onPress={() => Share.share({ message: `Join my translated call with code ${code}` })} />
        </Card>
      ) : details ? (
        <>
          <Card>
            <Text style={styles.label}>{otherName}</Text>
            <Muted>
              You {NATIVE_NAMES[mySpoken ?? ""] ?? languageName(mySpoken)} → {NATIVE_NAMES[otherListen ?? ""] ?? "auto"} ·{" "}
              {otherName} {otherSpoken ? NATIVE_NAMES[otherSpoken] ?? otherSpoken : "detecting…"} → {NATIVE_NAMES[myListen ?? ""] ?? myListen}
            </Muted>
          </Card>
          <LivePipeline states={[state.activity[myIdentity], state.activity[other.identity]]} metrics={state.lastMetrics} />
          {["reconnecting", "error", "limit"].includes(state.activity[other.identity] ?? "") && <Banner tone="warn">{ACTIVITY[state.activity[other.identity]]}</Banner>}
        </>
      ) : null}


          </ScrollView>
        )}
        {info.video_enabled && localCam && !details && (
          <View style={{position:"absolute",right:12,top:12,width:92,height:124,maxHeight:"30%",borderRadius:15,overflow:"hidden",borderWidth:1,borderColor:NIGHT.line}}>
            <VideoTrack trackRef={localCam} style={{flex:1}} objectFit="cover" mirror={facing === "user"} zOrder={1}/>
          </View>
        )}
        {video && inCall && !details && <Text numberOfLines={1} style={{position:"absolute",left:12,top:12,maxWidth:"54%",backgroundColor:"#0c1323bf",padding:8,borderRadius:12,color:other?.isSpeaking ? "#7debd0" : NIGHT.ink}}>
          {other?.isSpeaking ? "● " : ""}{otherName}
        </Text>}
        {captions && inCall && !details && !!caption && (
          <View style={{position:"absolute",bottom:12,left:12,right:12,alignItems:"center"}}>
            <Text accessibilityLiveRegion="polite" numberOfLines={3} style={{fontSize:19,fontWeight:"600",textAlign:"center",color:"#fff",backgroundColor:"#060b18dc",borderRadius:12,padding:10}}>
              {caption}{partial ? "…" : ""}
            </Text>
          </View>
        )}
      </View>
      {captions && inCall && details && (
        <View style={{flex:1,backgroundColor:NIGHT.panel,marginTop:6,borderRadius:16}}>
          <ScrollView ref={feed} onContentSizeChange={() => { if (follow.current) feed.current?.scrollToEnd({animated:false}); }}
            onScroll={({nativeEvent:e}) => { follow.current = e.contentSize.height - e.contentOffset.y - e.layoutMeasurement.height < 48; }}
            scrollEventThrottle={100} contentContainerStyle={{ padding: 14, gap: 10 }}>
            {state.lines.length === 0 && partials.length === 0 && <Text style={{color:NIGHT.muted}}>Subtitles appear here when someone speaks.</Text>}
            {state.lines.map((line) => {
              const mine = line.speaker === myIdentity;
              const main = mine ? line.original : line.translation ?? line.original;
              const secondary = mine ? line.translation : line.translation ? line.original : undefined;
              return (
                <View
                  key={line.id}
                  style={{
                    alignSelf: mine ? "flex-end" : "flex-start",
                    maxWidth: "88%",
                    backgroundColor: mine ? NIGHT.mine : NIGHT.theirs,
                    borderRadius: 16,
                    padding: 10,
                    opacity: line.skipped ? 0.5 : 1,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: "700", color: mine ? NIGHT.mineInk : NIGHT.theirsInk, opacity: 0.7 }}>{nameOf(line.speaker).toUpperCase()}</Text>
                  <Text style={{ fontSize: 16, color: mine ? NIGHT.mineInk : NIGHT.theirsInk, marginTop: 2 }}>{main}</Text>
                  {secondary ? <Text style={{ fontSize: 13, color: mine ? NIGHT.mineInk : NIGHT.theirsInk, opacity: 0.8, marginTop: 4 }}>{secondary}</Text> : null}
                </View>
              );
            })}
            {partials.map(([who, text]) => (
              <Text key={who} style={{ fontStyle: "italic", color: NIGHT.muted }}>
                {nameOf(who)}: {text}…
              </Text>
            ))}
          </ScrollView>
        </View>
      )}
      <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-evenly"}}>
        {inCall && <Pressable accessibilityRole="button" accessibilityState={{expanded:details}} onPress={() => {follow.current = true; setDetails(!details);}}
          style={{minHeight:44,justifyContent:"center",paddingHorizontal:10}}>
          <Text style={{color:NIGHT.ink}}>{details ? "Back to call" : captions ? "Transcript & details" : "Call details"}</Text>
        </Pressable>}
        {info.video_enabled && isCameraEnabled && <Pressable accessibilityRole="button" onPress={() => void changeDevice(flipCamera)}
          style={{minHeight:44,justifyContent:"center",paddingHorizontal:10}}>
          <Text style={{color:NIGHT.ink}}>Flip camera</Text>
        </Pressable>}
      </View>
      <CallControls
        captions={captions}
        onCaptions={() => setCaptions(!captions)}
        camera={info.video_enabled ? {enabled:isCameraEnabled, toggle:() => void changeDevice(toggleCamera)} : undefined}
        muted={!isMicrophoneEnabled}
        onMute={() => void changeDevice(() => localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled))}
        speaker={speaker}
        onSpeaker={() => void changeDevice(toggleSpeaker)}
        record={
          other && !otherIsPhone
            ? { label: recording.saving ? "Stop rec" : iConsented ? "Waiting…" : othersAsked ? "Agree rec" : "Record", active: recording.saving, onPress: () => void setRecordConsent(!iConsented) }
            : undefined
        }
        ending={ending}
        onEnd={() => void endCall()}
      />
    </Screen>
  );
}
