export type MonitoringState = 'stopped' | 'running' | 'paused';
export type ProcessingState = 'idle' | 'capturing' | 'analyzing' | 'waiting_question' | 'error';
export type AnswerMode = 'quick' | 'standard' | 'detailed';
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type AIMode = 'gemini' | 'ollama' | 'mock';
export type UserRole = 'laptop' | 'mobile' | null;

export interface CaptureRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MonitorInfo {
  index: number;
  name: string;
  left: number;
  top: number;
  width: number;
  height: number;
  is_primary: boolean;
}

export interface QuestionAnswer {
  id: number;
  question_id: string;
  batch_id: string;
  question: string;
  fingerprint: string;
  question_type: string;
  options: string[];
  answer: string;
  explanation: string;
  detailed_explanation: string;
  confidence: ConfidenceLevel;
  uncertainty_note: string;
  source_mode: AIMode;
  response_time_ms: number;
  cached: boolean;
  created_at: string;
  reused_at?: string;
}

export interface AIStatus {
  ai_mode: AIMode;
  model: string;
  ollama_url?: string;
  status: string;
  configured: boolean;
  sdk_installed: boolean;
  message: string;
}

export interface Statistics {
  total_questions_detected: number;
  total_questions_answered: number;
  duplicate_questions_skipped: number;
  ai_api_requests: number;
  avg_response_time_ms: number;
  history_count: number;
  connected_devices: number;
}

export interface PairingInfo {
  pairing_code: string;
  expires_at: string;
  expires_in_seconds: number;
  ttl_seconds: number;
}

export interface PairedDevice {
  device_id: string;
  device_name: string;
  ip_address: string;
  user_agent: string;
  status: 'approved' | 'pending';
  connected: boolean;
  socket_count: number;
  paired_at: string;
  last_seen: string;
}

export interface AppSettings {
  capture_interval: number;
  monitor_index: number;
  region: CaptureRegion | null;
  similarity_threshold: number;
  stability_frames: number;
  min_change_percent: number;
  cooldown_seconds: number;
  max_requests_per_minute: number;
  jpeg_quality: number;
  max_image_width: number;
  use_local_ocr: boolean;
  ai_mode: AIMode;
  gemini_model: string;
  available_gemini_models?: string[];
  auto_fallback_on_quota: boolean;
  backup_gemini_models: string[];
  ollama_url: string;
  ollama_model: string;
  require_device_approval: boolean;
  allow_preview: boolean;
  cache_enabled: boolean;
  gemini_key_configured: boolean;
  allowed_capture_intervals: number[];
  tls_enabled: boolean;
  privacy_notice: string;
  capabilities?: {
    local_ocr_available: boolean;
    ocr_engine: string | null;
  };
  ai?: AIStatus;
}

export interface TroubleshootingItem {
  title: string;
  detail: string;
}

export interface NetworkInfo {
  local_ip: string;
  port: number;
  scheme: string;
  tls_enabled: boolean;
  laptop_url: string;
  mobile_url: string;
  alternate_urls: string[];
  all_ipv4: string[];
  qr_code_data_uri: string;
  lan_reachable: boolean;
  troubleshooting: TroubleshootingItem[];
  pairing?: PairingInfo;
  connected_devices?: number;
}

export interface ErrorBanner {
  code: string;
  message: string;
  timestamp: string;
}

export interface AuthState {
  loading: boolean;
  authenticated: boolean;
  role: UserRole;
  status?: 'approved' | 'pending';
  device: PairedDevice | null;
  is_laptop_origin: boolean;
}

export interface HistoryResponse {
  items: QuestionAnswer[];
  total: number;
  limit: number;
  offset: number;
}

export interface AnswerBatchEvent {
  batch_id: string;
  questions: QuestionAnswer[];
  source_mode: AIMode;
  model: string;
  response_time_ms: number;
  timestamp: string;
  restored?: boolean;
}
