/** Microphone helpers for the counter screen: open the mic, record a clip, and a hands-free turn loop. */
import { createTurnDetector, levelDb } from "./vad";

export async function openMic(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
}

export function releaseMic(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

/** Records until `stop` is called; `done` resolves with the clip (null when empty). */
export function recordClip(stream: MediaStream, mime: string): { done: Promise<Blob | null>; stop: () => void } {
  const chunks: Blob[] = [];
  const rec = new MediaRecorder(stream, { mimeType: mime });
  const done = new Promise<Blob | null>((resolve) => {
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => resolve(chunks.length ? new Blob(chunks, { type: mime }) : null);
    rec.onerror = () => resolve(null);
  });
  rec.start();
  return { done, stop: () => rec.state === "recording" && rec.stop() };
}

export interface TurnLoopOptions {
  onLevel?: (db: number) => void;
  onSpeaking?: (speaking: boolean) => void;
}

/**
 * Hands-free: listens, and calls `onTurn` with one clip per finished utterance. Listening pauses while
 * `onTurn` runs so the tablet does not hear its own voice.
 */
export function startTurnLoop(stream: MediaStream, mime: string, onTurn: (clip: Blob) => Promise<void>, opts: TurnLoopOptions = {}): { stop(): void } {
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const detector = createTurnDetector();
  let clip = recordClip(stream, mime); // runs from the start so the first syllable is not cut off
  let paused = false;
  let stopped = false;
  let restartAt = Date.now() + 20000;

  const tick = async () => {
    if (paused || stopped) return;
    analyser.getFloatTimeDomainData(buf);
    const db = levelDb(buf);
    opts.onLevel?.(db);
    const event = detector.push(db, Date.now());
    if (event === "start") opts.onSpeaking?.(true);
    if (event === "end" || event === "discard") {
      paused = true;
      clip.stop();
      const blob = await clip.done;
      opts.onSpeaking?.(false);
      if (event === "end" && blob) await onTurn(blob).catch(() => undefined);
      detector.reset();
      if (stopped) return;
      clip = recordClip(stream, mime);
      restartAt = Date.now() + 20000;
      paused = false;
    } else if (!detector.speaking && Date.now() > restartAt) {
      clip.stop();
      await clip.done;
      if (stopped) return;
      clip = recordClip(stream, mime);
      restartAt = Date.now() + 20000;
    }
  };
  const id = setInterval(() => void tick(), 50);
  return {
    stop() {
      stopped = true;
      clearInterval(id);
      clip.stop();
      void ctx.close();
    },
  };
}
