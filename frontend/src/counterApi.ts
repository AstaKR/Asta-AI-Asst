/** API client for the counter tablet. It signs in with a device token (no cookies, no CSRF, no personal login). */
import { ApiError } from "./api";
import type { QuickResult } from "./api";

const TOKEN_KEY = "asta.counter.token";

export const counterToken = {
  get: () => localStorage.getItem(TOKEN_KEY) ?? "",
  set: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export interface CounterConfig {
  business: { name: string; logo_url: string };
  device: { id: number; name: string };
  staff_language: string;
  plan: { voice: boolean };
  status: "trial" | "active" | "grace" | "locked";
  soft_cap_reached: boolean;
}

export interface CounterState {
  ok?: boolean;
  status: CounterConfig["status"];
  soft_cap_reached: boolean;
}

function messageOf(data: unknown, status: number): string {
  if (data && typeof data === "object" && typeof (data as { detail?: unknown }).detail === "string") return (data as { detail: string }).detail;
  if (status === 429) return "Too many requests. Please wait a moment and try again.";
  if (status >= 500) return "The translator is busy. Please try again.";
  return `Request failed (${status})`;
}

async function call<T>(path: string, method: string, body?: BodyInit | null, json = true, auth = true): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (json && body) headers["Content-Type"] = "application/json";
  if (auth) headers.Authorization = `Device ${counterToken.get()}`;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, { method, headers, body });
  } catch {
    throw new ApiError(0, "No connection. Check the tablet's internet.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = data && typeof data === "object" ? (data as { code?: string }).code : undefined;
    throw new ApiError(res.status, messageOf(data, res.status), code, data);
  }
  return data as T;
}

const post = <T>(path: string, body: unknown, auth = true) => call<T>(path, "POST", JSON.stringify(body), true, auth);

export const counterApi = {
  pair: (code: string) => post<{ token: string; device: { id: number; name: string } }>("/counter/pair/", { code }, false),
  config: () => call<CounterConfig>("/counter/config/", "GET"),
  heartbeat: () => call<CounterState>("/counter/heartbeat/", "POST"),
  unpair: (pin: string) => call<void>("/counter/unpair/", "POST", JSON.stringify({ pin })),
  verifyPin: (pin: string) => post<{ ok: boolean }>("/counter/verify-pin/", { pin }),
  translate: (body: { text: string; source_language: string; target_language: string; speak: boolean }) => post<QuickResult>("/counter/translate/", body),
  speech: (file: Blob, name: string, fields: { source_language: string; target_language: string; speak: boolean; pair?: string }) => {
    const form = new FormData();
    form.append("file", file, name);
    form.append("source_language", fields.source_language);
    form.append("target_language", fields.target_language);
    form.append("speak", String(fields.speak));
    if (fields.pair) form.append("pair", fields.pair);
    return call<QuickResult>("/counter/speech/", "POST", form, false);
  },
  speak: (body: { text: string; language: string }) => post<{ audio: string | null; audio_mime: string | null }>("/counter/speak/", body),
};
