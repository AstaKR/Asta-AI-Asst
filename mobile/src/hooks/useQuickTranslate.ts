import {
  createAudioPlayer,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type AudioPlayer,
} from "expo-audio";
import { File, Paths } from "expo-file-system";
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError, quickApi, quickSpeakApi } from "../api";
import { SPEECH_RECORDING, TAIL_MS } from "../lib/recording";
import type { QuickResult } from "../types";

const MIN_MS = 400;

/**
 * Hold-to-talk translation: record while the button is held, send the clip to the backend
 * (Sarvam speech-to-text → translate → speech) and play the translated voice.
 */
export function useQuickTranslate(maxSeconds = 30) {
  const recorder = useAudioRecorder(SPEECH_RECORDING);
  const [recording, setRecording] = useState<string | null>(null); // key of the side that is recording
  const [busy, setBusy] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false); // a translated voice is being heard
  const [error, setError] = useState("");
  const startedAt = useRef(0);
  // Refs, not state: the time-limit callback runs with the closure from when recording started.
  const active = useRef<string | null>(null);
  const working = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const player = useRef<AudioPlayer | null>(null);

  useEffect(
    () => () => {
      player.current?.remove();
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const play = useCallback(async (result: QuickResult) => {
    if (!result.audio || active.current) return; // never talk over a recording
    const file = new File(Paths.cache, `quick-${Date.now()}.wav`);
    file.create();
    file.write(result.audio, { encoding: "base64" });
    player.current?.remove();
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    const p = createAudioPlayer({ uri: file.uri });
    player.current = p;
    const sub = p.addListener("playbackStatusUpdate", (s) => {
      if (!s.didJustFinish) return;
      sub.remove();
      if (player.current === p) setPlaying(false);
      if (file.exists) file.delete();
    });
    p.play();
    setPlaying(true);
  }, []);

  const start = useCallback(
    /** onTimeLimit runs when the clip reaches maxSeconds (it should call stop()). */
    async (key: string, onTimeLimit: () => void) => {
      if (active.current || working.current) return;
      setError("");
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setError("Microphone permission is required. Enable it in Settings → Apps.");
        return;
      }
      player.current?.pause();
      setPlaying(false);
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      active.current = key;
      startedAt.current = Date.now();
      setRecording(key);
      timer.current = setTimeout(onTimeLimit, maxSeconds * 1000);
    },
    [recorder, maxSeconds],
  );

  /** Stops recording and translates. Returns null when nothing usable was said. */
  const stop = useCallback(
    async (fields: { source_language: string; target_language: string; speak: boolean; transcribe_only?: boolean; pair?: string }): Promise<QuickResult | null> => {
      const key = active.current;
      if (!key) return null;
      active.current = null;
      if (timer.current) clearTimeout(timer.current);
      await new Promise((r) => setTimeout(r, TAIL_MS));
      await recorder.stop();
      setRecording(null);
      const uri = recorder.uri;
      if (!uri || Date.now() - startedAt.current < MIN_MS) {
        setError("Hold the button while you speak.");
        return null;
      }
      setBusy(key);
      working.current = true;
      try {
        // Text first: the slow voice step runs after the translation is already on screen.
        const result = await quickApi.speech({ ...fields, speak: false }, { uri, name: "speech.m4a", type: "audio/mp4" });
        if (fields.speak && result.translation) {
          quickSpeakApi
            .speak({ text: result.translation, language: result.target_language })
            .then((v) => play({ ...result, ...v }))
            .catch(() => undefined);
        }
        return result;
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Translation failed");
        return null;
      } finally {
        working.current = false;
        setBusy(null);
        const f = new File(uri);
        if (f.exists) f.delete();
      }
    },
    [recorder, play],
  );

  /** Drops a recording in progress and silences playback, e.g. because a call is starting. */
  const cancel = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    player.current?.pause();
    setPlaying(false);
    if (!active.current) return;
    active.current = null;
    setRecording(null);
    await recorder.stop().catch(() => undefined);
  }, [recorder]);

  return { start, stop, play, cancel, recording, busy, playing, error, setError };
}
