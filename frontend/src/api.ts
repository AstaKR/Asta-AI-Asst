import type {
  AdminOverview,
  AdminUser,
  KeysPayload,
  SiteContact,
  SpeechEngine,
  MeetingActionItem,
  MeetingConfig,
  MeetingAnswer,
  MeetingDetail,
  MeetingListItem,
  MyPlan,
  Paginated,
  Plan,
  PlanPayment,
  Preferences,
  Contact,
  DirectCall,
  PhoneCall,
  PhoneConfig,
  RobotReply,
  Room,
  RoomPreview,
  TokenResponse,
  TranscriptSegment,
  UsageSummary,
  User,
} from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public data?: unknown,
  ) {
    super(message);
  }
}

function cookie(name: string): string {
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.split("=")[1]) : "";
}

let csrfReady: Promise<void> | null = null;
function ensureCsrf(): Promise<void> {
  if (cookie("csrftoken")) return Promise.resolve();
  // Share only the in-flight request. A failed proxy or an expired cookie must be recoverable.
  csrfReady ??= fetch("/api/auth/csrf/", { credentials: "same-origin" })
    .catch(() => { throw new ApiError(0, "Cannot reach the server. Check your connection and try again."); })
    .then(async (res) => {
      if (!res.ok) throw new ApiError(res.status, messageFrom(await res.json().catch(() => null), res.status));
      if (!cookie("csrftoken")) {
        throw new ApiError(0, "Could not start a session. Allow cookies for this site and try again.");
      }
    })
    .finally(() => { csrfReady = null; });
  return csrfReady;
}

function messageFrom(data: unknown, status: number): string {
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    if (typeof d.detail === "string") return d.detail;
    for (const [field, value] of Object.entries(d)) {
      const first = Array.isArray(value) ? value[0] : value;
      if (typeof first === "string") return field === "non_field_errors" ? first : `${field.replace(/_/g, " ")}: ${first}`;
    }
  }
  if (status === 429) return "Too many requests — please wait a moment.";
  // Vite returns an empty 500 when the local API process is down.
  if (import.meta.env.DEV && status === 500 && data === null) {
    return "The local API server is unavailable or returned an error. Check Django and try again.";
  }
  if ([502, 503, 504].includes(status)) return "The API server is unavailable. Try again when it is back online.";
  if (status >= 500) return "The server had a problem. Please try again.";
  return `Request failed (${status})`;
}

async function request<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") {
    await ensureCsrf();
    headers["X-CSRFToken"] = cookie("csrftoken");
  }
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      signal,
      method,
      headers,
      credentials: "same-origin",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check your connection.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const code = data && typeof data === "object" ? (data as { code?: string }).code : undefined;
    throw new ApiError(res.status, messageFrom(data, res.status), code, data);
  }
  if (path.startsWith("/auth/") && !data) {
    throw new ApiError(res.status, "Unexpected response from the sign-in server. Check the website address and try again.");
  }
  if (data === null) {
    throw new ApiError(res.status, "Unexpected response from the server. Please try again.");
  }
  return data as T;
}

export interface LanguageSelection {
  spoken_language: string;
  listen_language: string;
  voice?: string;
}

export type ChatTurn = { role: "user" | "assistant"; content: string };

export const api = {
  reportCrash: () => request<void>("/monitoring/crash/", "POST", { platform: "web" }),
  assistantConfig: () => request<{ enabled: boolean }>("/assistant/config/"),
  askAssistant: (messages: ChatTurn[], language: string) =>
    request<{ reply: string }>("/assistant/chat/", "POST", { messages, language }),
  /** One spoken or typed request to the robot -> the one action to perform. */
  askRobot: (messages: ChatTurn[], language: string) => request<RobotReply>("/assistant/command/", "POST", { messages, language }),
  health: () => request<{ status: string; translation_enabled: boolean }>("/health/"),
  languages: () =>
    request<{ languages: { code: string; name: string }[]; voices: string[]; default_voice: string; translation_enabled: boolean }>(
      "/languages/",
    ),
  me: () => request<User>("/auth/me/"),
  login: (username: string, password: string) => request<User>("/auth/login/", "POST", { username, password }),
  register: (username: string, password: string, email: string, display_name: string) =>
    request<User>("/auth/register/", "POST", { username, password, email, display_name }),
  logout: () => request<void>("/auth/logout/", "POST"),
  /** Mails a code to the account's email (or to `email`, which is saved on the account first). */
  requestEmailCode: (email?: string) =>
    request<{ sent_to: string; expires_in: number; resend_in: number }>("/auth/email/request/", "POST", email ? { email } : {}),
  requestPhoneCode: (number: string) => request<{sent_to:string}>("/auth/phone/request/", "POST", { number }),
  verifyPhone: (number: string, code: string) => request<User>("/auth/phone/", "PUT", { number, code }),
  removePhone: () => request<User>("/auth/phone/", "DELETE"),
  verifyEmail: (code: string) => request<User>("/auth/email/verify/", "POST", { code }),
  changePassword: (old_password: string, new_password: string) =>
    request<void>("/auth/password/change/", "POST", { old_password, new_password }),
  deleteAccount: (password: string) => request<void>("/auth/delete/", "POST", { password }),
  siteContact: () => request<SiteContact>("/site-contact/"),
  requestPasswordReset: (email: string) =>
    request<{ sent_to: string; expires_in: number; resend_in: number }>("/auth/password/reset/request/", "POST", { email }),
  confirmPasswordReset: (email: string, code: string, new_password: string) =>
    request<void>("/auth/password/reset/confirm/", "POST", { email, code, new_password }),
  savePreferences: (prefs: Partial<Preferences>) => request<Preferences>("/preferences/", "PUT", prefs),
  rooms: (limit?: number) => request<Room[]>(limit ? `/rooms/?limit=${limit}` : "/rooms/"),
  createRoom: (sel: LanguageSelection, video = false) => request<Room>("/rooms/", "POST", { ...sel, video }),
  room: (code: string) => request<Room | RoomPreview>(`/rooms/${encodeURIComponent(code)}/`),
  joinRoom: (code: string, sel: LanguageSelection) => request<Room>(`/rooms/${encodeURIComponent(code)}/join/`, "POST", sel),
  token: (code: string) => request<TokenResponse>(`/rooms/${encodeURIComponent(code)}/token/`, "POST"),
  changeLanguages: (code: string, sel: LanguageSelection) =>
    request<Room & { live_update_applied: boolean }>(`/rooms/${encodeURIComponent(code)}/languages/`, "PATCH", sel),
  leave: (code: string) => request<void>(`/rooms/${encodeURIComponent(code)}/leave/`, "POST"),
  end: (code: string) => request<Room>(`/rooms/${encodeURIComponent(code)}/end/`, "POST"),
  usage: () => request<UsageSummary>("/usage/"),
};

// ---------- Meetings ----------

export interface MeetingFilters {
  q?: string;
  language?: string;
  status?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
}

/** Multipart upload with progress (fetch cannot report upload progress). */
export async function uploadWithProgress<T>(path: string, form: FormData, onProgress?: (fraction: number) => void): Promise<T> {
  await ensureCsrf();
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api${path}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader("X-CSRFToken", cookie("csrftoken"));
    xhr.setRequestHeader("Accept", "application/json");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onerror = () => reject(new ApiError(0, "Upload failed. Check your connection."));
    xhr.onload = () => {
      let data: unknown = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {
        /* non-JSON error page */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(xhr.status, messageFrom(data, xhr.status), (data as { code?: string }).code, data));
    };
    xhr.send(form);
  });
}

// ---------- Instant translation (text / one utterance) ----------

export interface QuickResult {
  original: string;
  source_language: string;
  translation: string;
  target_language: string;
  audio: string | null; // base64 WAV
  audio_mime: string | null;
}

export interface EngineStatus {
  engine: "sarvam";
  ready: boolean;
  languages?: string[];
}

export interface AICapabilities {
  translate: EngineStatus;
  stt: EngineStatus;
  tts: EngineStatus;
}

export const quickApi = {
  text: (body: { text: string; source_language: string; target_language: string; speak: boolean }) =>
    request<QuickResult>("/quick/text/", "POST", body),
  /** `pair` ("ta,hi"): hands-free conversation; the spoken language is detected and translated into the other. */
  speech: (file: Blob, name: string, fields: { source_language: string; target_language: string; speak: boolean; transcribe_only?: boolean; pair?: string }) => {
    const form = new FormData();
    form.append("file", file, name);
    form.append("source_language", fields.source_language);
    form.append("target_language", fields.target_language);
    form.append("speak", String(fields.speak));
    if (fields.transcribe_only) form.append("transcribe_only", "true");
    if (fields.pair) form.append("pair", fields.pair);
    return uploadWithProgress<QuickResult>("/quick/speech/", form);
  },
  /** Voice for already-translated text, fetched after the text is on screen. */
  speak: (body: { text: string; language: string }) =>
    request<{ audio: string | null; audio_mime: string | null }>("/quick/speak/", "POST", body),
  capabilities: () => request<AICapabilities>("/ai/capabilities/"),
};

export type ExportKind = "txt" | "docx" | "csv" | "json" | "srt" | "vtt";

export const meetingsApi = {
  config: () => request<MeetingConfig>("/meetings/config/"),
  list: (f: MeetingFilters) => {
    const params = new URLSearchParams();
    Object.entries(f).forEach(([k, v]) => v !== undefined && v !== "" && params.set(k, String(v)));
    return request<Paginated<MeetingListItem>>(`/meetings/?${params}`);
  },
  get: (id: string) => request<MeetingDetail>(`/meetings/${id}/`),
  update: (id: string, body: Partial<Pick<MeetingDetail, "title" | "summary_language">>) =>
    request<MeetingDetail>(`/meetings/${id}/`, "PATCH", body),
  remove: (id: string) => request<void>(`/meetings/${id}/`, "DELETE"),
  upload: (form: FormData, onProgress?: (f: number) => void) => uploadWithProgress<MeetingDetail>("/meetings/", form, onProgress),
  attachAudio: (id: string, form: FormData, onProgress?: (f: number) => void) =>
    uploadWithProgress<MeetingDetail>(`/meetings/${id}/audio/`, form, onProgress),
  transcribe: (id: string, engine?: string) => request<MeetingDetail>(`/meetings/${id}/transcribe/`, "POST", engine ? { engine } : {}),
  translate: (id: string, language: string) => request<MeetingDetail>(`/meetings/${id}/translate/`, "POST", { language }),
  summarize: (id: string, language?: string) => request<MeetingDetail>(`/meetings/${id}/summarize/`, "POST", language ? { language } : {}),
  updateSegment: (id: string, index: number, body: Partial<Pick<TranscriptSegment, "original_text" | "translated_text" | "speaker">>) =>
    request<TranscriptSegment>(`/meetings/${id}/segments/${index}/`, "PATCH", body),
  updateActionItem: (id: string, itemId: number, body: Partial<MeetingActionItem>) =>
    request<MeetingActionItem>(`/meetings/${id}/action-items/${itemId}/`, "PATCH", body),
  startLive: (body: { title: string; spoken_language: string; translation_language: string; voice_playback: boolean; consent: boolean }) =>
    request<{ meeting: MeetingDetail }>("/meetings/live/", "POST", body),
  sendChunk: (id: string, form: FormData) => uploadWithProgress<{ segments: TranscriptSegment[]; duration_seconds: number }>(`/meetings/${id}/chunk/`, form),
  liveNotes: (id: string) => request<MeetingDetail>(`/meetings/${id}/live-notes/`, "POST"),
  finishLive: (id: string) => request<MeetingDetail>(`/meetings/${id}/finish/`, "POST"),
  ask: (question: string) => request<MeetingAnswer>("/meetings/ask/", "POST", { question }),
  callTranscriptConsent: (code: string, save: boolean) =>
    request<{ save_transcript: boolean; my_consent: boolean; waiting_for: string[]; records_audio: boolean }>(
      `/rooms/${encodeURIComponent(code)}/transcript/`,
      "POST",
      { save },
    ),
  audioUrl: (id: string) => `/api/meetings/${id}/audio/`,
  exportUrl: (id: string, kind: ExportKind) => `/api/meetings/${id}/export/?kind=${kind}`,
};

export function isMemberView(room: Room | RoomPreview): room is Room {
  return "participants" in room;
}

export const planApi = {
  mine: () => request<MyPlan>("/me/plan/"),
  checkout: (plan: string) => request<{ url: string }>("/me/plan/checkout/", "POST", { plan }),
  /** Ask the server to look at Razorpay now; `paid` is true for some minutes after a payment came in. */
  check: () => request<MyPlan & { paid: boolean }>("/me/plan/check/", "POST"),
};

export interface Monitoring {
  since: number;
  checked: number;
  events: Record<"login_rejected" | "login_error" | "translation_error" | "api_error" | "web_crash" | "mobile_crash", { count: number; last: number | null }>;
}

export const adminApi = {
  monitoring: (signal: AbortSignal) => request<Monitoring>("/admin/monitoring/", "GET", undefined, signal),
  async health(signal: AbortSignal) {
    const response = await fetch("/api/health/", { signal, cache: "no-store", credentials: "omit" });
    const result = await response.json();
    if (typeof result.database !== "boolean" || typeof result.cache !== "boolean") throw new Error("Health unavailable");
    return result as { database: boolean; cache: boolean };
  },
  overview: (days = 14) => request<AdminOverview>(`/admin/overview/?days=${days}`),
  users: (q = "", page = 1) => request<Paginated<AdminUser>>(`/admin/users/?${new URLSearchParams({ q, page: String(page) })}`),
  user: (id: number) => request<AdminUser>(`/admin/users/${id}/`),
  updateUser: (id: number, body: { is_active?: boolean; plan?: string; note?: string }) => request<AdminUser>(`/admin/users/${id}/`, "PATCH", body),
  plans: () => request<Plan[]>("/admin/plans/"),
  payments: (page = 1) => request<Paginated<PlanPayment> & { month_total_inr: number }>(`/admin/payments/?page=${page}`),
  updatePlan: (code: string, body: Partial<Plan>) => request<Plan>(`/admin/plans/${code}/`, "PATCH", body),
  keys: () => request<KeysPayload>("/admin/keys/"),
  setKey: (name: string, value: string) => request<KeysPayload>(`/admin/keys/${name}/`, "PUT", { value }),
  clearKey: (name: string) => request<KeysPayload>(`/admin/keys/${name}/`, "DELETE"),
  speechEngine: () => request<SpeechEngine>("/admin/speech-engine/"),
  setSpeechEngine: (engine: string, calls: boolean) => request<SpeechEngine>("/admin/speech-engine/", "PUT", { engine, calls }),
  setSiteContact: (body: SiteContact) => request<SiteContact>("/admin/site-contact/", "PUT", body),
  testKey: (name: string) => request<{ ok: boolean; detail: string }>(`/admin/keys/${name}/test/`, "POST"),
};

// ---------- App-to-app dialer (call another user of this app; free) ----------

export const directApi = {
  call: (body: { to: string; spoken_language: string; listen_language: string; video: boolean; voice?: string }) =>
    request<DirectCall>("/direct/calls/", "POST", body),
  list: () => request<DirectCall[]>("/direct/calls/"),
  get: (id: string) => request<DirectCall>(`/direct/calls/${id}/`),
  incoming: (signal?: AbortSignal) => request<DirectCall[]>("/direct/incoming/", "GET", undefined, signal),
  answer: (id: string, body: { spoken_language?: string; listen_language?: string } = {}) =>
    request<DirectCall>(`/direct/calls/${id}/answer/`, "POST", body),
  /** Callee: decline. Caller: cancel while it rings. */
  decline: (id: string) => request<DirectCall>(`/direct/calls/${id}/decline/`, "POST"),
};

/** Calls to normal phone numbers (needs a phone line connected on the server). */
export const phoneApi = {
  config: () => request<PhoneConfig>("/phone/config/"),
  dial: (body: { number: string; spoken_language: string; listen_language: string; caller_language: string }) => request<PhoneCall>("/phone/dial/", "POST", body),
  calls: () => request<PhoneCall[]>("/phone/calls/"),
};

/** Phonebook. */
export const contactsApi = {
  list: () => request<Contact[]>("/contacts/"),
  create: (body: { target: string; name?: string; spoken_language: string; listen_language: string; voice?: string; favorite?: boolean }) =>
    request<Contact>("/contacts/", "POST", body),
  update: (id: number, body: Partial<Pick<Contact, "name" | "spoken_language" | "listen_language" | "voice" | "favorite">>) =>
    request<Contact>(`/contacts/${id}/`, "PATCH", body),
  remove: (id: number) => request<void>(`/contacts/${id}/`, "DELETE"),
  /** Sends numbers from an imported contacts file; the server saves only people who are on Asta Talk. */
  sync: (items: { name: string; number: string }[]) =>
    request<{ added: Contact[]; already_saved: number; not_on_app: number; skipped: number }>("/contacts/sync/", "POST", { items }),
};

// ---------- Business counters (owner) ----------

export interface BusinessDevice {
  id: number;
  name: string;
  staff_language: string;
  paired_at: string;
  last_seen_at: string | null;
}

export interface BusinessInfo {
  id: number;
  name: string;
  logo_url: string;
  status: "trial" | "active" | "grace" | "locked";
  role: "owner" | "staff";
  trial_ends_at: string;
  period_end: string | null;
  grace_until: string | null;
  plan: { code: string; name: string; price_inr_month: number; counter_monthly_minutes: number; counter_devices: number } | null;
  minutes_used: number;
  minutes_cap: number;
  devices: BusinessDevice[];
}

export interface BusinessUsage {
  days: { date: string; minutes: number; conversations: number }[];
  languages: { pair: string; count: number }[];
  hours: { hour: number; count: number }[];
  devices: { id: number; name: string; last_seen_at: string | null; online: boolean }[];
}

export interface BuyablePlan {
  code: string;
  name: string;
  price_inr_month: number;
  counter_monthly_minutes: number;
  counter_devices: number;
}

export const businessApi = {
  create: (name: string) => request<BusinessInfo>("/business/", "POST", { name }),
  me: () => request<BusinessInfo>("/business/me/"),
  setPin: (pin: string) => request<void>("/business/pin/", "PUT", { pin }),
  pairingCode: (device_name: string, staff_language: string) =>
    request<{ code: string; expires_at: string }>("/business/devices/pairing-code/", "POST", { device_name, staff_language }),
  revokeDevice: (id: number) => request<void>(`/business/devices/${id}/`, "DELETE"),
  usage: (from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return request<BusinessUsage>(`/business/usage/?${params}`);
  },
  csvUrl: (from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return `/api/business/usage.csv?${params}`;
  },
  plans: () => request<BuyablePlan[]>("/business/plans/"),
  subscribe: (plan_code: string) => request<{ short_url: string }>("/business/billing/subscribe/", "POST", { plan_code }),
};
