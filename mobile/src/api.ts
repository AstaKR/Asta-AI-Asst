import { getApiUrl } from "./config";
import type {
  MeetingActionItem,
  MeetingAnswer,
  MeetingConfig,
  MeetingDetail,
  MeetingListItem,
  Paginated,
  AssistantConfig,
  BusinessInfo,
  BusinessUsage,
  BuyablePlan,
  ChatMessage,
  Contact,
  MyPlan,
  DirectCall,
  PhoneCall,
  PhoneConfig,
  PhotoTranslation,
  RobotReply,
  Preferences,
  QuickResult,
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
  ) {
    super(message);
  }
}

let authToken: string | null = null;
export function setAuthToken(token: string | null) {
  authToken = token;
}

/** Headers for requests made outside fetch (audio player, downloads). */
export function authHeaders(): Record<string, string> {
  return authToken ? { Authorization: `Token ${authToken}` } : {};
}

function messageFrom(data: unknown, status: number): string {
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    if (typeof d.detail === "string") return d.detail;
    for (const value of Object.values(d)) {
      const first = Array.isArray(value) ? value[0] : value;
      if (typeof first === "string") return first;
    }
  }
  if (status === 429) return "Too many requests — please wait a moment.";
  if (status >= 500) return "The server had a problem. Please try again.";
  return `Request failed (${status})`;
}

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (authToken) headers.Authorization = `Token ${authToken}`;
  let res: Response;
  try {
    res = await fetch(`${getApiUrl()}/api${path}`, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, "Cannot reach the server. Check your internet connection, or the server address under Server settings.", "unreachable");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, messageFrom(data, res.status), (data as { code?: string }).code);
  return data as T;
}

export interface LanguageSelection {
  spoken_language: string;
  listen_language: string;
  voice?: string;
}

export interface AppConfig {
  languages: { code: string; name: string }[];
  voices: string[];
  translation_enabled: boolean;
  phone_forwarding_number: string | null;
}

export const api = {
  reportCrash: () => request<void>("/monitoring/crash/", "POST", { platform: "mobile" }),
  config: () => request<AppConfig>("/languages/"),
  login: (username: string, password: string) =>
    request<User & { token: string }>("/auth/login/", "POST", { username, password, want_token: true }),
  register: (username: string, password: string, email: string, display_name: string | undefined) =>
    request<User & { token: string }>("/auth/register/", "POST", { username, password, email, display_name, want_token: true }),
  me: () => request<User>("/auth/me/"),
  logout: () => request<void>("/auth/logout/", "POST"),
  /** Mails a code to the account's email (or to `email`, which is saved on the account first). */
  requestEmailCode: (email?: string) =>
    request<{ sent_to: string; expires_in: number; resend_in: number }>("/auth/email/request/", "POST", email ? { email } : {}),
  verifyEmail: (code: string) => request<User>("/auth/email/verify/", "POST", { code }),
  requestPhoneCode: (number: string) => request<{sent_to:string}>("/auth/phone/request/", "POST", { number }),
  verifyPhone: (number: string, code: string) => request<User>("/auth/phone/", "PUT", { number, code }),
  removePhone: () => request<User>("/auth/phone/", "DELETE"),
  changePassword: (old_password: string, new_password: string) =>
    request<{ token?: string } | undefined>("/auth/password/change/", "POST", { old_password, new_password }),
  deleteAccount: (password: string) => request<void>("/auth/delete/", "POST", { password }),
  requestPasswordReset: (email: string) =>
    request<{ sent_to: string; expires_in: number; resend_in: number }>("/auth/password/reset/request/", "POST", { email }),
  confirmPasswordReset: (email: string, code: string, new_password: string) =>
    request<void>("/auth/password/reset/confirm/", "POST", { email, code, new_password }),
  savePreferences: (prefs: Partial<Preferences>) => request<Preferences>("/preferences/", "PUT", prefs),
  rooms: () => request<Room[]>("/rooms/"),
  createRoom: (sel: LanguageSelection, video = false) => request<Room>("/rooms/", "POST", { ...sel, video }),
  room: (code: string) => request<Room | RoomPreview>(`/rooms/${encodeURIComponent(code)}/`),
  joinRoom: (code: string, sel: LanguageSelection) => request<Room>(`/rooms/${encodeURIComponent(code)}/join/`, "POST", sel),
  token: (code: string) => request<TokenResponse>(`/rooms/${encodeURIComponent(code)}/token/`, "POST"),
  /** Change my own languages, before or during a call; the translator re-routes at once. */
  changeLanguages: (code: string, sel: LanguageSelection) =>
    request<Room & { live_update_applied: boolean }>(`/rooms/${encodeURIComponent(code)}/languages/`, "PATCH", sel),
  end: (code: string) => request<Room>(`/rooms/${encodeURIComponent(code)}/end/`, "POST"),
  usage: () => request<UsageSummary>("/usage/"),
};

// ---------- Meetings ----------

export interface MeetingFilters {
  q?: string;
  language?: string;
  status?: string;
  page?: number;
}

export interface UploadFile {
  uri: string;
  name: string;
  type: string;
}

/** Multipart upload with progress (React Native XHR reports upload progress; fetch does not). */
function uploadWithProgress<T>(
  path: string,
  fields: Record<string, string>,
  file: UploadFile,
  onProgress?: (f: number) => void,
  fileField = "file",
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const form = new FormData();
    Object.entries(fields).forEach(([k, v]) => form.append(k, v));
    // React Native's FormData streams the file from its local URI.
    form.append(fileField, { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${getApiUrl()}/api${path}`);
    xhr.setRequestHeader("Accept", "application/json");
    if (authToken) xhr.setRequestHeader("Authorization", `Token ${authToken}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onerror = () => reject(new ApiError(0, "Upload failed. Check your internet connection."));
    xhr.onload = () => {
      let data: unknown = {};
      try {
        data = JSON.parse(xhr.responseText || "{}");
      } catch {
        /* non-JSON error */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data as T);
      else reject(new ApiError(xhr.status, messageFrom(data, xhr.status), (data as { code?: string }).code));
    };
    xhr.send(form);
  });
}

export type ExportKind = "txt" | "docx" | "csv" | "json" | "srt" | "vtt";

export const meetingsApi = {
  config: () => request<MeetingConfig>("/meetings/config/"),
  list: (f: MeetingFilters) => {
    const params = Object.entries(f)
      .filter(([, v]) => v !== undefined && v !== "")
      .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
      .join("&");
    return request<Paginated<MeetingListItem>>(`/meetings/?${params}`);
  },
  get: (id: string) => request<MeetingDetail>(`/meetings/${id}/`),
  remove: (id: string) => request<void>(`/meetings/${id}/`, "DELETE"),
  upload: (fields: Record<string, string>, file: UploadFile, onProgress?: (f: number) => void) =>
    uploadWithProgress<MeetingDetail>("/meetings/", fields, file, onProgress),
  transcribe: (id: string) => request<MeetingDetail>(`/meetings/${id}/transcribe/`, "POST", {}),
  translate: (id: string, language: string) => request<MeetingDetail>(`/meetings/${id}/translate/`, "POST", { language }),
  summarize: (id: string, language?: string) => request<MeetingDetail>(`/meetings/${id}/summarize/`, "POST", language ? { language } : {}),
  updateSegment: (id: string, index: number, body: Partial<Pick<TranscriptSegment, "original_text" | "translated_text">>) =>
    request<TranscriptSegment>(`/meetings/${id}/segments/${index}/`, "PATCH", body),
  updateActionItem: (id: string, itemId: number, body: Partial<MeetingActionItem>) =>
    request<MeetingActionItem>(`/meetings/${id}/action-items/${itemId}/`, "PATCH", body),
  startLive: (body: { title: string; spoken_language: string; translation_language: string; voice_playback: boolean; consent: boolean }) =>
    request<{ meeting: MeetingDetail }>("/meetings/live/", "POST", body),
  sendChunk: (id: string, file: UploadFile) =>
    uploadWithProgress<{ segments: TranscriptSegment[]; duration_seconds: number }>(`/meetings/${id}/chunk/`, {}, file),
  liveNotes: (id: string) => request<MeetingDetail>(`/meetings/${id}/live-notes/`, "POST"),
  finishLive: (id: string) => request<MeetingDetail>(`/meetings/${id}/finish/`, "POST"),
  ask: (question: string) => request<MeetingAnswer>("/meetings/ask/", "POST", { question }),
  audioUrl: (id: string) => `${getApiUrl()}/api/meetings/${id}/audio/`,
  exportUrl: (id: string, kind: ExportKind) => `${getApiUrl()}/api/meetings/${id}/export/?kind=${kind}`,
};

export function isMemberView(room: Room | RoomPreview): room is Room {
  return "participants" in room;
}

export const quickApi = {
  text: (body: { text: string; source_language: string; target_language: string; speak: boolean }) =>
    request<QuickResult>("/quick/text/", "POST", body),
  /** `pair` ("ta,hi"): hands-free conversation; the spoken language is detected and translated into the other. */
  speech: (fields: { source_language: string; target_language: string; speak: boolean; transcribe_only?: boolean; pair?: string }, file: UploadFile) =>
    uploadWithProgress<QuickResult>(
      "/quick/speech/",
      { ...fields, speak: String(fields.speak), transcribe_only: String(Boolean(fields.transcribe_only)), pair: fields.pair ?? "" },
      file,
    ),
};

export const quickSpeakApi = {
  /** Voice for already-translated text, fetched after the text is on screen. */
  speak: (body: { text: string; language: string }) => request<{ audio: string | null; audio_mime: string | null }>("/quick/speak/", "POST", body),
};

export const assistantApi = {
  config: () => request<AssistantConfig>("/assistant/config/"),
  /** One spoken or typed request to the robot -> the one action to perform. */
  command: (messages: ChatMessage[], language: string) => request<RobotReply>("/assistant/command/", "POST", { messages, language }),
  image: (file: UploadFile, language: string, onProgress?: (f: number) => void) =>
    uploadWithProgress<PhotoTranslation>("/assistant/image/", { language }, file, onProgress, "image"),
};

export const phoneApi = {
  config: () => request<PhoneConfig>("/phone/config/"),
  dial: (body: { number: string; spoken_language: string; listen_language: string; caller_language: string }) =>
    request<PhoneCall>("/phone/dial/", "POST", body),
  calls: () => request<PhoneCall[]>("/phone/calls/"),
  incoming: () => request<PhoneCall[]>("/phone/incoming/"),
  answer: (id: string) => request<PhoneCall>(`/phone/calls/${id}/answer/`, "POST"),
  decline: (id: string) => request<PhoneCall>(`/phone/calls/${id}/decline/`, "POST"),
  connected: (id: string) => request<PhoneCall>(`/phone/calls/${id}/connected/`, "POST"),
};

export const planApi = {
  mine: () => request<MyPlan>("/me/plan/"),
  checkout: (plan: string) => request<{ url: string }>("/me/plan/checkout/", "POST", { plan }),
  /** Ask the server to look at Razorpay now; `paid` is true for some minutes after a payment came in. */
  check: () => request<MyPlan & { paid: boolean }>("/me/plan/check/", "POST"),
};

/** App-to-app dialer: call another user of this app by username or mobile number (free). */
export const directApi = {
  call: (body: { to: string; spoken_language: string; listen_language: string; video: boolean; voice?: string }) =>
    request<DirectCall>("/direct/calls/", "POST", body),
  list: () => request<DirectCall[]>("/direct/calls/"),
  incoming: () => request<DirectCall[]>("/direct/incoming/"),
  answer: (id: string, body: { spoken_language?: string; listen_language?: string } = {}) =>
    request<DirectCall>(`/direct/calls/${id}/answer/`, "POST", body),
  /** Callee: decline. Caller: cancel while it rings. */
  decline: (id: string) => request<DirectCall>(`/direct/calls/${id}/decline/`, "POST"),
};

/** Phonebook. */
export const contactsApi = {
  list: () => request<Contact[]>("/contacts/"),
  create: (body: { target: string; name?: string; spoken_language: string; listen_language: string; voice?: string; favorite?: boolean }) =>
    request<Contact>("/contacts/", "POST", body),
  update: (id: number, body: Partial<Pick<Contact, "name" | "spoken_language" | "listen_language" | "voice" | "favorite">>) =>
    request<Contact>(`/contacts/${id}/`, "PATCH", body),
  remove: (id: number) => request<void>(`/contacts/${id}/`, "DELETE"),
  /** Sends the phone's address book; the server saves only people who are on Asta Talk. */
  sync: (items: { name: string; number: string }[]) =>
    request<{ added: Contact[]; already_saved: number; not_on_app: number; skipped: number }>("/contacts/sync/", "POST", { items }),
};

/** Call recording (voices + transcript): saved only when every participant agrees. */
export const recordingApi = {
  consent: (code: string, save: boolean) =>
    request<{ save_transcript: boolean; my_consent: boolean; waiting_for: string[]; records_audio: boolean }>(
      `/rooms/${encodeURIComponent(code)}/transcript/`,
      "POST",
      { save },
    ),
};

export const pushApi = {
  register: (token: string) => request<void>("/push/register/", "POST", { token }),
  unregister: (token: string) => request<void>("/push/register/", "DELETE", { token }),
};

export const businessApi = {
  create: (name: string) => request<BusinessInfo>("/business/", "POST", { name }),
  me: () => request<BusinessInfo>("/business/me/"),
  setPin: (pin: string) => request<void>("/business/pin/", "PUT", { pin }),
  pairingCode: (device_name: string, staff_language: string) =>
    request<{ code: string; expires_at: string }>("/business/devices/pairing-code/", "POST", { device_name, staff_language }),
  revokeDevice: (id: number) => request<void>(`/business/devices/${id}/`, "DELETE"),
  usage: () => request<BusinessUsage>("/business/usage/"),
  plans: () => request<BuyablePlan[]>("/business/plans/"),
  subscribe: (plan_code: string) => request<{ short_url: string }>("/business/billing/subscribe/", "POST", { plan_code }),
};
