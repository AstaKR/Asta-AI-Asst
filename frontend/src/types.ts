export interface Preferences {
  display_name: string;
  spoken_language: string;
  listen_language: string;
  voice: string;
  show_subtitles: boolean;
  original_voice_volume: number;
  /** The robot may place a call without a click on Call. */
  assistant_auto_call?: boolean;
}

export interface User {
  id: number;
  username: string;
  phone_number?: string | null;
  unverified_phone?: string | null;
  phone_verification_enabled?: boolean;
  email?: string | null;
  email_verification?: { email: string; sent_to: string; expires_in: number; resend_in: number } | null;
  email_verified?: boolean;
  is_staff?: boolean;
  preferences: Preferences;
}

export interface CallParticipant {
  identity: string;
  display_name: string;
  role: "host" | "guest";
  spoken_language: string;
  listen_language: string;
  voice: string;
  is_you: boolean;
  left_at: string | null;
}

export interface LatencyStat {
  count: number;
  avg: number;
  p50: number;
  p95: number;
  max: number;
}

export interface CallUsage {
  stt_seconds: number;
  translate_chars: number;
  tts_chars: number;
  provider_requests: number;
  provider_errors: number;
  utterances: number;
  dropped_utterances: number;
  reconnects: number;
  latency: Record<string, LatencyStat>;
  finalized: boolean;
  updated_at: string;
}

export interface Room {
  code: string;
  status: "waiting" | "active" | "ended";
  translation_enabled: boolean;
  video_enabled: boolean;
  max_duration_seconds: number;
  invite_expires_at: string;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  end_reason: string;
  duration_seconds: number;
  participants: CallParticipant[];
  usage: CallUsage | null;
  /** Set for app-to-app calls: the caller's screen shows ringing / declined / missed. */
  direct?: { id: string; status: DirectCall["status"]; callee_name: string } | null;
}

export interface DirectCall {
  id: string;
  room_code: string;
  video: boolean;
  direction: "outgoing" | "incoming";
  status: "ringing" | "answered" | "declined" | "missed" | "cancelled" | "ended";
  other_name: string;
  other_username: string;
  other_language: string;
  created_at: string;
  answered_at: string | null;
  ended_at: string | null;
}

export interface RoomPreview {
  code: string;
  status: Room["status"];
  translation_enabled: boolean;
  video_enabled: boolean;
  host_name: string | null;
  participant_count: number;
  invite_expires_at: string;
}

export interface TokenResponse {
  token: string;
  url: string;
  identity: string;
  expires_in: number;
  room: Room;
}

export interface UsageTotals {
  call_seconds: number;
  stt_seconds: number;
  tts_chars: number;
  translate_chars: number;
}

export interface UsageSummary {
  today: UsageTotals;
  daily_limits: UsageTotals;
  per_call_limits: Omit<UsageTotals, "call_seconds">;
  max_call_duration_seconds: number;
  translation_enabled: boolean;
  mine: UsageTotals & { calls: number };
}

// ---------- Meetings ----------

export type MeetingLang = string; // a code from lib/languages.ts
export type MeetingStatus = "draft" | "live" | "queued" | "transcribing" | "translating" | "summarizing" | "completed" | "failed";

export interface MeetingListItem {
  id: string;
  title: string;
  source: "upload" | "recording" | "live" | "call";
  status: MeetingStatus;
  progress: number;
  spoken_language: MeetingLang | "auto";
  translation_language: MeetingLang | "";
  recorded_at: string;
  duration_seconds: number;
  has_audio: boolean;
  has_summary: boolean;
  segment_count: number;
  created_at: string;
}

export interface TranscriptSegment {
  index: number;
  start_ms: number;
  end_ms: number;
  speaker: string;
  language: string;
  original_text: string;
  translated_text: string;
  translation_language: string;
  origin: "asr" | "live";
  edited_at: string | null;
}

export interface NotePoint {
  text: string;
  segments: number[];
}

export interface MeetingActionItem {
  id: number;
  order: number;
  text: string;
  owner_name: string;
  deadline: string;
  segment_indexes: number[];
  done: boolean;
}

export interface MeetingDetail extends MeetingListItem {
  error_message: string;
  transcription_engine: string;
  stt_seconds: number;
  translate_chars: number;
  audio_original_name: string;
  audio_size: number;
  summary: { summary: string; key_points: NotePoint[]; decisions: NotePoint[]; open_questions: NotePoint[] } | null;
  summary_language: MeetingLang;
  summary_model: string;
  summary_generated_at: string | null;
  summary_error: string;
  live_started_at: string | null;
  room_code: string | null;
  segments: TranscriptSegment[];
  action_items: MeetingActionItem[];
}

export interface MeetingAnswer {
  answer: string;
  sources: { meeting_id: string; title: string; recorded_at: string; segment: number | null; start_ms: number | null }[];
}

export interface MeetingConfig {
  languages: { code: MeetingLang; name: string }[];
  engines: Record<string, boolean>;
  default_engine: string;
  summaries_enabled: boolean;
  summary_model: string | null;
  max_upload_mb: number;
  max_duration_seconds: number;
  allowed_extensions: string[];
  translation_enabled: boolean;
}

export interface Paginated<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

// ---------- Plans & admin ----------

export interface Plan {
  code: string;
  name: string;
  description: string;
  price_inr_month: number;
  daily_call_minutes: number;
  daily_assistant_requests: number;
  monthly_meeting_minutes: number;
  video_calls: boolean;
  phone_calls: boolean;
  daily_phone_calls: number;
  is_default?: boolean;
  active?: boolean;
  users?: number;
}

export interface PlanUsage {
  call_minutes_today: number;
  assistant_requests_today: number;
  meeting_minutes_this_month: number;
  phone_calls_today: number;
}

export interface MyPlan {
  plan: Plan | null;
  usage: PlanUsage;
  unlimited: boolean;
  plans: Plan[];
  payments: boolean;
  /** Razorpay test mode: only administrators see the buttons on a live server. */
  payments_test: boolean;
  /** Codes of the plans this user can buy now. */
  buyable: string[];
  /** Days one payment gives. */
  plan_days: number;
  expires_at: string | null;
}

export interface PlanPayment {
  id: number;
  user: string | null;
  plan: string;
  amount_inr: number;
  status: "created" | "paid" | "closed";
  test: boolean;
  payment_id: string;
  created_at: string;
  paid_at: string | null;
  access_until: string | null;
}

export interface CostSplit {
  sarvam: number;
  claude: number;
  gemini: number;
  groq: number;
  total: number;
}

export interface OverviewDay {
  date: string;
  calls: number;
  meetings: number;
  quick_translations: number;
  assistant_requests: number;
  phone_calls: number;
  new_users: number;
  stt_minutes: number;
  translate_chars: number;
  tts_chars: number;
  cost_inr: CostSplit;
}

export interface AdminOverview {
  days: OverviewDay[];
  today: {
    usage: { call_seconds: number; stt_seconds: number; tts_chars: number; translate_chars: number };
    limits: { call_seconds: number; stt_seconds: number; tts_chars: number; translate_chars: number };
    active_calls: number;
    users_total: number;
  };
  period_cost_inr: number;
  top_users: { id: number; name: string; calls: number; assistant: number }[];
  cost_rates: Record<string, number>;
}

export interface AdminUser {
  id: number;
  name: string;
  username: string;
  phone: string | null;
  is_active: boolean;
  is_staff: boolean;
  date_joined: string;
  last_login: string | null;
  plan: string | null;
  usage?: PlanUsage;
}

export interface ProviderKeyStatus {
  name: string;
  label: string;
  source: "admin" | "env" | "none";
  last4: string;
  updated_at: string | null;
  updated_by: string | null;
}

/** What turns speech into text; an administrator picks one. */
export interface SiteContact {
  business_name: string;
  email: string;
  phone: string;
  address: string;
}

export interface SpeechEngine {
  engine: string;
  calls?: string; // missing on an older server
  options: { name: string; ready: boolean }[];
}

export interface KeysPayload {
  keys: ProviderKeyStatus[];
  audit: { name: string; action: "set" | "clear" | "test"; ok: boolean; detail: string; user: string | null; at: string }[];
}

/** A saved person in the phonebook, with the languages to use when calling them. */
export type RobotScreen = "home" | "dial" | "contacts" | "translate" | "face" | "photo" | "meetings" | "new_meeting" | "settings" | "forwarding" | "how_it_works";

/** Who to call and with which of my languages, as worked out by the server. */
export interface RobotCall {
  to: string;
  contact: Contact | null;
  spoken_language: string;
  listen_language: string;
  video: boolean;
}

/** What the robot does with a request. `auto_call` is true only when it may dial without a click on Call. */
export type RobotReply =
  | { action: "answer"; say: string }
  | { action: "open"; say: string; screen: RobotScreen }
  | { action: "translate"; say: string; text: string; source_language: string; target_language: string }
  | { action: "call"; say: string; call: RobotCall; auto_call: boolean }
  | { action: "choose"; say: string; choices: RobotCall[]; auto_call: boolean };

export interface Contact {
  id: number;
  name: string;
  /** The username or mobile number that was typed when saving. */
  target: string;
  username: string;
  spoken_language: string;
  listen_language: string;
  voice: string;
  favorite: boolean;
  call_count: number;
  last_called_at: string | null;
  created_at: string;
}

/** What the server allows for calls to normal phone numbers. */
export interface PhoneConfig {
  enabled: boolean;
  dial_enabled: boolean;
  my_lines: string[];
  forwarding_number: string | null;
  allowed_prefixes: string[];
  ring_seconds: number;
}

export interface PhoneCall {
  id: string;
  room_code: string;
  direction: "inbound" | "outbound";
  status: "ringing" | "answered" | "missed" | "declined" | "failed" | "ended";
  remote_number: string;
  line_number: string;
  caller_language: string;
  created_at: string;
  answered_at: string | null;
  ended_at: string | null;
}
