import { useEffect, useRef } from "react";
import { levelDb } from "../lib/vad";

const bars = [5, 10, 18, 8, 22, 34, 14, 24, 44, 25, 9, 17, 6];

/** Show a short rolling history of microphone amplitude. Recording also works without AudioContext. */
export function TranslationWave({ stream }: { stream: MediaStream | null }) {
  const wave = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = wave.current;
    if (!stream || !el || typeof AudioContext === "undefined") return;
    const nodes = Array.from(el.querySelectorAll("i"));
    let context: AudioContext | undefined;
    let interval: ReturnType<typeof setInterval> | undefined;
    try {
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyser);
      void context.resume().catch(() => undefined);
      const samples = new Float32Array(analyser.fftSize);
      const heights = nodes.map(() => 4);
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      interval = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        const amplitude = Math.max(0, Math.min(1, (levelDb(samples) + 62) / 48));
        heights.shift();
        heights.push(4 + amplitude * 42);
        nodes.forEach((node, i) => { node.style.height = heights[i] + "px"; });
      }, reduced ? 250 : 65);
    } catch {
      // Metering is optional on browsers with limited audio support.
    }
    return () => {
      clearInterval(interval);
      void context?.close();
      nodes.forEach(node => node.style.removeProperty("height"));
    };
  }, [stream]);
  return <div ref={wave} data-live={stream ? "true" : undefined} className="translation-wave" aria-hidden="true">
    {bars.concat([...bars].reverse()).map((height, i) =>
      <i key={i} style={{ height:stream ? undefined : height, animationDelay:-i*.13+"s" }} />)}
  </div>;
}
