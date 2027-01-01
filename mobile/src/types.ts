export interface Preferences {
  display_name: string;
  spoken_language: string;
  listen_language: string;
  voice: string;
  show_subtitles: boolean;
  original_voice_volume: number;
  /** Missing on servers older than the robot assistant. */
  assistant_robot?: boolean;
  assistant_auto_call?: boolean;
}

export interface User {
  is_staff?: boolean;
  id: number;
  username: string;
  phone_number: string | null;
  unverified_phone?: string | null;
  phone_verification_enabled?: boolean;
  email: string | null;
  email_verification?: { email: string; sent_to: string; expires_in: number; resend_in: number } | null;
  email_verified: boolean;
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
  /** Set when the room bridges a normal phone call. */
  phone: RoomPhone | null;
  /** Set for app-to-app calls placed from the dialer. */
  direct?: { id: string; status: DirectCall["status"]; callee_name: string } | null;
}

/** App-to-app call: one user of this app rings another (free, no phone line). */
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

export interface RoomPhone {
  id: string;
  direction: "inbound" | "outbound";
  status: PhoneCall["status"];
  remote_number: string;
  sip_identity: string;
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

// ---------- Instant / face-to-face translation ----------

export interface QuickResult {
  original: string;
  source_language: string;
  translation: string;
  target_language: string;
  /** Base64 WAV of the spoken translation, when requested. */
  audio: string | null;
  audio_mime: string | null;
  /** Seconds spent per step on the server (stt / translate / tts). */
  timings?: Record<string, number>;
}

// ---------- AI assistant ----------

export interface AssistantConfig {
  enabled: boolean;
  provider: "anthropic" | "groq";
  max_image_mb: number;
  daily_requests_per_user: number;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export type RobotScreen = "home" | "dial" | "contacts" | "translate" | "face" | "photo" | "meetings" | "new_meeting" | "settings" | "forwarding" | "how_it_works";

/** Who to call and with which of my languages, as worked out by the server. */
export interface RobotCall {
  to: string;
  contact: Contact | null;
  spoken_language: string;
  listen_language: string;
  video: boolean;
}

/** What the robot does with a request. `auto_call` is true only when it may dial without a tap on Call. */
export type RobotReply =
  | { action: "answer"; say: string }
  | { action: "open"; say: string; screen: RobotScreen }
  | { action: "translate"; say: string; text: string; source_language: string; target_language: string }
  | { action: "call"; say: string; call: RobotCall; auto_call: boolean }
  | { action: "choose"; say: string; choices: RobotCall[]; auto_call: boolean };

export interface PhotoTranslation {
  detected_language: string;
  summary: string;
  lines: { original: string; translation: string }[];
  language: string;
}

// ---------- Phone calls (LiveKit SIP) ----------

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

// ---------- Plans ----------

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
}

export interface MyPlan {
  plan: Plan | null;
  usage: { call_minutes_today: number; assistant_requests_today: number; meeting_minutes_this_month: number; phone_calls_today: number };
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

/** A saved person in the phonebook, with the languages you use together. */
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
