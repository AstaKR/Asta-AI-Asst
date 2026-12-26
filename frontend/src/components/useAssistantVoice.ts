import { useEffect, useRef, useState } from "react";
import { ApiError, quickApi } from "../api";
import { pickRecorderFormat } from "../lib/meetings";

type Phase = "idle" | "opening" | "listening" | "transcribing" | "preparing" | "speaking";

export function useAssistantVoice(onDraft: (text: string) => void, onError: (message: string) => void) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [index, setIndex] = useState<number | null>(null);
  const release = useRef<(() => void) | null>(null);
  const finish = useRef<(() => void) | null>(null);
  const generation = useRef(0);

  function cancel(message = "") {
    generation.current++;
    release.current?.();
    release.current = finish.current = null;
    setPhase("idle");
    setIndex(null);
    onError(message);
  }

  useEffect(() => () => {
    generation.current++;
    release.current?.();
  }, []);

  async function record(language: string) {
    if (phase !== "idle") return;
    const format = typeof MediaRecorder !== "undefined" && pickRecorderFormat(m => MediaRecorder.isTypeSupported(m));
    if (!format || !navigator.mediaDevices?.getUserMedia) {
      onError("Voice input needs a supported browser on HTTPS or localhost.");
      return;
    }
    const id = ++generation.current;
    setPhase("opening");
    onError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:true});
      const close = () => stream.getTracks().forEach(track => track.stop());
      if (id !== generation.current) return close();
      release.current = close;
      const recorder = new MediaRecorder(stream, {mimeType:format.mime});
      const chunks: Blob[] = [];
      recorder.ondataavailable = event => chunks.push(event.data);
      const stop = () => {
        if (recorder.state === "recording") recorder.stop();
      };
      finish.current = stop;
      const timer = window.setTimeout(stop, 29000);
      release.current = () => {
        clearTimeout(timer);
        recorder.onstop = recorder.onerror = null;
        stop();
        close();
      };
      recorder.onerror = () => cancel("Recording failed. Please try again.");
      recorder.onstop = async () => {
        clearTimeout(timer);
        close();
        release.current = finish.current = null;
        if (id !== generation.current) return;
        setPhase("transcribing");
        try {
          const clip = new Blob(chunks, {type:format.mime});
          const result = await quickApi.speech(clip, "question." + format.ext, {
            source_language:"auto", target_language:language, transcribe_only:true, speak:false,
          });
          if (id !== generation.current) return;
          const text = result.original.trim();
          cancel(text ? "" : "No speech detected. Try again.");
          if (text) onDraft(text);
        } catch (err) {
          if (id === generation.current) cancel(err instanceof ApiError ? err.message : "Could not transcribe the recording.");
        }
      };
      recorder.start();
      setPhase("listening");
    } catch {
      if (id === generation.current) cancel("Could not open the microphone. Check site permissions and try again.");
    }
  }

  async function speak(i: number, text: string, language: string) {
    if (phase !== "idle") return;
    const id = ++generation.current;
    setIndex(i);
    setPhase("preparing");
    onError("");
    try {
      const result = await quickApi.speak({text:text.slice(0,1000), language});
      if (id !== generation.current) return;
      if (!result.audio) return cancel("Voice playback is unavailable.");
      const audio = new Audio("data:" + (result.audio_mime || "audio/wav") + ";base64," + result.audio);
      release.current = () => {
        audio.onended = audio.onerror = audio.onplaying = null;
        audio.pause();
      };
      audio.onplaying = () => setPhase("speaking");
      audio.onended = () => cancel();
      audio.onerror = () => cancel("Could not play this reply.");
      await audio.play();
    } catch (err) {
      if (id === generation.current) cancel(err instanceof ApiError ? err.message : "Could not play this reply.");
    }
  }

  return {phase, index, record, speak, cancel, finish: () => finish.current?.()};
}
