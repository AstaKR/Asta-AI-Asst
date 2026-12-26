import {
  createAudioPlayer,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import { File, Paths } from "expo-file-system";
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, quickApi, quickSpeakApi } from "../api";
import { SPEECH_RECORDING } from "../lib/recording";
import { createTurnDetector, IDLE_RESTART_MS } from "../lib/vad";
import type { QuickResult } from "../types";

const TICK_MS = 100;
function discardClip(uri: string | null) {
  if (!uri) return;
  const file = new File(uri);
  if (file.exists) file.delete();
}

/**
 * Hands-free conversation: the phone listens continuously, cuts a turn when the speaker pauses,
 * sends it with the two languages (the server detects which one was spoken and translates into the
 * other), plays the translation, then listens again. It does not listen while the translation plays.
 */
export function useHandsFree(onResult: (r: QuickResult) => void) {
  const recorder = useAudioRecorder({ ...SPEECH_RECORDING, isMeteringEnabled: true });
  const [listening, setListening] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [level, setLevel] = useState(-160);
  const [error, setError] = useState("");
  const active = useRef(false);
  const session = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const onResultRef = useRef(onResult);
  useEffect(() => {
    onResultRef.current = onResult;
  }, [onResult]);

  const stopTimer = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  const playAndWait = (r: QuickResult) =>
    new Promise<void>((resolve) => {
      if (!r.audio) return resolve();
      const file = new File(Paths.cache, `handsfree-${Date.now()}.wav`);
      file.create();
      file.write(r.audio, { encoding: "base64" });
      const p = createAudioPlayer({ uri: file.uri });
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        sub.remove();
        p.remove();
        if (file.exists) file.delete();
        resolve();
      };
      const sub = p.addListener("playbackStatusUpdate", (s) => s.didJustFinish && done());
      p.play();
      setTimeout(done, 60000); // never hang if the player reports nothing
    });

  const listen = useCallback(
    async (pair: string, speak: boolean, id: number) => {
      const current = () => active.current && session.current === id;
      const beginClip = async () => {
        if (!current()) return;
        await recorder.prepareToRecordAsync();
        if (current()) recorder.record();
      };
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await beginClip();
      if (!current()) return;
      const detector = createTurnDetector({ minThresholdDb: -45 });
      let restartAt = Date.now() + IDLE_RESTART_MS;
      let working = false;

      const tick = async () => {
        if (working || !current()) return;
        const db = recorder.getStatus().metering ?? -160;
        setLevel(db);
        const event = detector.push(db, Date.now());
        if (event === "start") setHearing(true);
        if (event !== "end" && event !== "discard") {
          if (detector.idle && Date.now() > restartAt) {
            // Long silence: begin a fresh file so it does not grow forever.
            working = true;
            await recorder.stop();
            discardClip(recorder.uri);
            await beginClip();
            restartAt = Date.now() + IDLE_RESTART_MS;
            working = false;
          }
          return;
        }
        working = true;
        setHearing(false);
        await recorder.stop();
        const uri = recorder.uri;
        if (event === "end" && uri && current()) {
          setBusy(true);
          try {
            const r = await quickApi.speech(
              { source_language: "auto", target_language: pair.split(",")[1], speak: false, pair },
              { uri, name: "speech.m4a", type: "audio/mp4" },
            );
            if (!current()) return;
            setError("");
            onResultRef.current(r);
            if (speak) {
              const v = await quickSpeakApi.speak({ text: r.translation, language: r.target_language });
              if (!current()) return;
              await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
              await playAndWait({ ...r, ...v });
            }
          } catch (err) {
            setError(err instanceof ApiError ? err.message : "Translation failed");
          } finally {
            setBusy(false);
            discardClip(uri);
          }
        } else discardClip(uri);
        detector.reset();
        if (!current()) return;
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await beginClip();
        restartAt = Date.now() + IDLE_RESTART_MS;
        working = false;
      };
      timer.current = setInterval(() => void tick().catch(() => {
        if (!current()) return;
        active.current = false;
        stopTimer();
        setListening(false);
        setHearing(false);
        setError("Recording stopped. Check your microphone and try again.");
      }), TICK_MS);
    },
    [recorder],
  );

  const start = useCallback(
    async (pair: string, speak: boolean) => {
      if (active.current) return;
      setError("");
      const id = ++session.current;
      const perm = await requestRecordingPermissionsAsync();
      if (id !== session.current) return;
      if (!perm.granted) {
        setError("Microphone permission is required. Enable it in Settings → Apps.");
        return;
      }
      active.current = true;
      setListening(true);
      try {
        await listen(pair, speak, id);
      } catch {
        if (id !== session.current) return;
        active.current = false;
        setListening(false);
        setError("Could not start hands-free recording. Check your microphone.");
      }
    },
    [listen],
  );

  const stop = useCallback(async () => {
    session.current++;
    active.current = false;
    stopTimer();
    setListening(false);
    setHearing(false);
    setLevel(-160);
    if (recorder.getStatus().isRecording) await recorder.stop().catch(() => undefined);
  }, [recorder]);

  useEffect(
    () => () => {
      session.current++;
      active.current = false;
      stopTimer();
    },
    [],
  );

  return { start, stop, listening, hearing, busy, level, error, setError };
}
