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
export function useQuickTranslate(maxSeconds = 30, meter = false) {
  const recorder = useAudioRecorder(meter ? { ...SPEECH_RECORDING, isMeteringEnabled: true } : SPEECH_RECORDING);
  const [levels, setLevels] = useState<number[]>([]);
  const [opening, setOpening] = useState(false);
  const [recording, setRecording] = useState<string | null>(null); // key of the side that is recording
  const [busy, setBusy] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false); // a translated voice is being heard
  const [error, setError] = useState("");
  useEffect(() => {
    if (!recording || !meter) return;
    const timer = setInterval(() => {
      const db = recorder.getStatus().metering ?? -100;
      setLevels(previous => [...previous.slice(-11), Math.max(0, Math.min(1, (db + 60) / 50))]);
    }, 100);
    return () => clearInterval(timer);
  }, [recording, meter, recorder]);

  const startedAt = useRef(0);
  // Refs, not state: the time-limit callback runs with the closure from when recording started.
  const active = useRef<string | null>(null);
  const working = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const player = useRef<AudioPlayer | null>(null);

  const mounted = useRef(false);
  const playbackId = useRef(0);
  const openingCancelled = useRef(false);
  const playbackFile = useRef<File | null>(null);
  const stopPlayback = useCallback(() => {
    playbackId.current++;
    setPlaying(false);
    player.current?.remove();
    player.current = null;
    if (playbackFile.current?.exists) playbackFile.current.delete();
    playbackFile.current = null;
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopPlayback();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [stopPlayback]);

  const play = useCallback(async (result: Pick<QuickResult, "audio">, onPlayback?: (state: "playing" | "ended") => void) => {
    if (!mounted.current || !result.audio || active.current) return;
    stopPlayback();
    const id = playbackId.current;
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    if (!mounted.current || playbackId.current !== id) return;
    const file = new File(Paths.cache, `quick-${Date.now()}.wav`);
    file.create();
    file.write(result.audio, { encoding: "base64" });
    playbackFile.current = file;
    const p = createAudioPlayer({ uri: file.uri });
    player.current = p;
    const sub = p.addListener("playbackStatusUpdate", (s) => {
      if (id !== playbackId.current) return;
      if (s.playing) onPlayback?.("playing");
      if (!s.didJustFinish) return;
      onPlayback?.("ended");
      sub.remove();
      if (player.current === p) setPlaying(false);
      if (file.exists) file.delete();
    });
    p.play();
    setPlaying(true);
  }, [stopPlayback]);

  const start = useCallback(
    /** onTimeLimit runs when the clip reaches maxSeconds (it should call stop()). */
    async (key: string, onTimeLimit: () => void) => {
      if (active.current || working.current) return;
      working.current = true;
      setOpening(true);
      setError("");
      openingCancelled.current = false;
      stopPlayback();
      try {
        const perm = await requestRecordingPermissionsAsync();
        if (!mounted.current) return;
        if (!perm.granted) {
          setError("Microphone permission is required. Enable it in Settings → Apps.");
          return;
        }
        if (openingCancelled.current) return;
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        if (!mounted.current || openingCancelled.current) return;
        await recorder.prepareToRecordAsync();
        if (!mounted.current || openingCancelled.current) return;
        recorder.record();
        active.current = key;
        startedAt.current = Date.now();
        setLevels([]);
        setRecording(key);
        timer.current = setTimeout(onTimeLimit, maxSeconds * 1000 - TAIL_MS);
      } catch {
        setError("Could not start recording. Check your microphone.");
      } finally {
        working.current = false;
        setOpening(false);
      }
    },
    [recorder, maxSeconds, stopPlayback],
  );

  /** Stops recording and translates. Returns null when nothing usable was said. */
  const stop = useCallback(
    async (fields: { source_language: string; target_language: string; speak: boolean; transcribe_only?: boolean; pair?: string }): Promise<QuickResult | null> => {
      const key = active.current;
      if (!key) {
        // A hold-to-talk gesture can end before the OS grants mic access.
        openingCancelled.current = true;
        return null;
      }
      active.current = null;
      if (timer.current) clearTimeout(timer.current);
      working.current = true;
      setBusy(key);
      const id = playbackId.current;
      let uri: string | null = null;
      try {
        await new Promise((r) => setTimeout(r, TAIL_MS));
        if (!mounted.current) return null;
        await recorder.stop();
        setRecording(null);
        uri = recorder.uri;
        if (!uri || Date.now() - startedAt.current < MIN_MS) {
          setError("Speak a little longer and try again.");
          return null;
        }
        // Text first: the slow voice step runs after the translation is already on screen.
        const result = await quickApi.speech({ ...fields, speak: false }, { uri, name: "speech.m4a", type: "audio/mp4" });
        if (fields.speak && result.translation) {
          quickSpeakApi
            .speak({ text: result.translation, language: result.target_language })
            .then((v) => playbackId.current === id ? play({ ...result, ...v }) : undefined)
            .catch(() => undefined);
        }
        return result;
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Translation failed");
        return null;
      } finally {
        working.current = false;
        setBusy(null);
        setRecording(null);
        if (uri) {
          const f = new File(uri);
          if (f.exists) f.delete();
        }
      }
    },
    [recorder, play],
  );

  const discard = useCallback(async () => {
    openingCancelled.current = true;
    if (!active.current) return;
    active.current = null;
    if (timer.current) clearTimeout(timer.current);
    working.current = true;
    try {
      await recorder.stop();
      if (recorder.uri) {
        const file = new File(recorder.uri);
        if (file.exists) file.delete();
      }
    } catch {
      setError("Could not discard the recording.");
    } finally {
      working.current = false;
      setRecording(null);
    }
  }, [recorder]);

  /** Drops a recording in progress and silences playback, e.g. because a call is starting. */
  const cancel = useCallback(async () => {
    stopPlayback();
    await discard();
  }, [stopPlayback, discard]);

  return { start, stop, discard, cancel, play, stopPlayback, recording, busy, opening, playing, levels, error, setError };
}
