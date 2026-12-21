// Shared with frontend/src/lib — keep both copies identical.
import type { MetricsMessage } from "./translatorEvents";

/** The four steps a sentence goes through, in order. `key` is the state name the translation worker reports. */
export const STAGES = [
  { key: "listening", label: "Listening", hint: "Hears you speak" },
  { key: "transcribing", label: "Writing it down", hint: "Speech to text" },
  { key: "translating", label: "Translating", hint: "Into their language" },
  { key: "speaking", label: "Speaking", hint: "In a natural voice" },
] as const;

/** Index of the stage a worker state belongs to, or -1 when nothing is in progress. With several people, the furthest wins. */
export function liveStage(...states: (string | undefined)[]): number {
  return Math.max(-1, ...states.map((s) => STAGES.findIndex((stage) => stage.key === s)));
}

export interface DelayPart {
  key: "hear" | "translate" | "voice";
  label: string;
  ms: number;
}

export interface DelayBreakdown {
  totalMs: number;
  parts: DelayPart[];
}

/** How long the last sentence took, and where the time went. Null until a delay has been measured. */
export function delayBreakdown(m: MetricsMessage | undefined): DelayBreakdown | null {
  if (!m || m.end_to_audio_ms === undefined) return null;
  const candidates: [DelayPart["key"], string, number | undefined][] = [
    ["hear", "Understanding", m.first_transcript_ms],
    ["translate", "Translating", m.translation_ms],
    ["voice", "Voicing", m.tts_first_chunk_ms],
  ];
  const parts = candidates.filter((c): c is [DelayPart["key"], string, number] => c[2] !== undefined).map(([key, label, ms]) => ({ key, label, ms }));
  return { totalMs: m.end_to_audio_ms, parts };
}

export function delayTone(ms: number): "fast" | "ok" | "slow" {
  return ms < 2000 ? "fast" : ms < 4000 ? "ok" : "slow";
}
