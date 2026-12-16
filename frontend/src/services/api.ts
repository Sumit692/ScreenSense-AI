import type {
  AppSettings,
  AuthState,
  HistoryResponse,
  MonitorInfo,
  NetworkInfo,
  PairedDevice,
  PairingInfo,
  QuestionAnswer,
  Statistics,
} from '../types';

const TOKEN_STORAGE_KEY = 'screensense_device_token';

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota or private browsing errors; cookie auth also works.
  }
}

export class ApiError extends Error {
  status: number;
  code: string;
  retryAfter?: number;

  constructor(message: string, status: number, code = 'API_ERROR', retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getStoredToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(path, {
    ...init,
    headers,
    credentials: 'same-origin',
  });

  const isJson = (response.headers.get('content-type') || '').includes('application/json');
  const data = isJson ? await response.json() : null;

  if (!response.ok) {
    const message = data?.error || `Request failed (${response.status})`;
    throw new ApiError(message, response.status, data?.code || 'API_ERROR', data?.retry_after);
  }

  return data as T;
}

export const api = {
  getAuthMe(): Promise<Omit<AuthState, 'loading'>> {
    return request('/api/auth/me');
  },

  pair(code: string, deviceName: string): Promise<{ token: string; device: PairedDevice }> {
    return request('/api/pair', {
      method: 'POST',
      body: JSON.stringify({ code, device_name: deviceName }),
    });
  },

  logout(): Promise<{ ok: boolean }> {
    return request('/api/auth/logout', { method: 'POST' });
  },

  regeneratePairingCode(): Promise<PairingInfo> {
    return request('/api/pair/regenerate', { method: 'POST' });
  },

  getStatus(): Promise<Record<string, unknown>> {
    return request('/api/status');
  },

  getNetwork(): Promise<NetworkInfo> {
    return request('/api/network');
  },

  getMonitors(): Promise<{ monitors: MonitorInfo[]; selected_monitor: number; region: AppSettings['region'] }> {
    return request('/api/monitors');
  },

  async fetchMonitorSnapshot(monitorIndex: number): Promise<{
    blobUrl: string;
    originalWidth: number;
    originalHeight: number;
    snapshotWidth: number;
    snapshotHeight: number;
  }> {
    const headers = new Headers();
    const token = getStoredToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const response = await fetch(`/api/monitors/snapshot?monitor_index=${encodeURIComponent(monitorIndex)}&t=${Date.now()}`, {
      headers,
      credentials: 'same-origin',
    });
    if (!response.ok) {
      let msg = `Snapshot failed (${response.status})`;
      try {
        const err = await response.json();
        if (err?.error) msg = err.error;
      } catch {
        // Ignore parse failure
      }
      throw new ApiError(msg, response.status, 'CAPTURE_ERROR');
    }
    const blob = await response.blob();
    return {
      blobUrl: URL.createObjectURL(blob),
      originalWidth: Number(response.headers.get('X-Original-Width') || 1920),
      originalHeight: Number(response.headers.get('X-Original-Height') || 1080),
      snapshotWidth: Number(response.headers.get('X-Snapshot-Width') || 1280),
      snapshotHeight: Number(response.headers.get('X-Snapshot-Height') || 720),
    };
  },

  getSettings(): Promise<AppSettings> {
    return request('/api/settings');
  },

  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    return request('/api/settings', {
      method: 'POST',
      body: JSON.stringify(patch),
    });
  },

  testAI(overrides?: {
    ai_mode?: AppSettings['ai_mode'];
    gemini_model?: string;
    ollama_url?: string;
    ollama_model?: string;
  }): Promise<{ ok: boolean; ai_mode: string; model: string; response_time_ms?: number; message: string }> {
    return request('/api/ai/test', {
      method: 'POST',
      body: overrides ? JSON.stringify(overrides) : undefined,
    });
  },

  startMonitor(): Promise<Record<string, unknown>> {
    return request('/api/monitor/start', { method: 'POST' });
  },

  pauseMonitor(): Promise<Record<string, unknown>> {
    return request('/api/monitor/pause', { method: 'POST' });
  },

  resumeMonitor(): Promise<Record<string, unknown>> {
    return request('/api/monitor/resume', { method: 'POST' });
  },

  stopMonitor(): Promise<Record<string, unknown>> {
    return request('/api/monitor/stop', { method: 'POST' });
  },

  captureOnce(): Promise<{ queued: boolean; captured_at: string; capture_ms: number }> {
    return request('/api/monitor/capture-once', { method: 'POST' });
  },

  getHistory(params: { search?: string; type?: string; limit?: number; offset?: number } = {}): Promise<HistoryResponse> {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.type && params.type !== 'all') qs.set('type', params.type);
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.offset) qs.set('offset', String(params.offset));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/history${suffix}`);
  },

  getLatestAnswers(): Promise<{ questions: QuestionAnswer[]; count: number }> {
    return request('/api/answers/latest');
  },

  deleteHistoryItem(id: number | string): Promise<{ ok: boolean }> {
    return request(`/api/history/${encodeURIComponent(String(id))}`, { method: 'DELETE' });
  },

  clearHistory(): Promise<{ ok: boolean; deleted: number }> {
    return request('/api/history', { method: 'DELETE' });
  },

  getStats(): Promise<Statistics> {
    return request('/api/stats');
  },

  getDevices(): Promise<{ devices: PairedDevice[]; connected_devices: number }> {
    return request('/api/devices');
  },

  approveDevice(deviceId: string): Promise<{ ok: boolean; device: PairedDevice }> {
    return request(`/api/devices/${encodeURIComponent(deviceId)}/approve`, { method: 'POST' });
  },

  disconnectDevice(deviceId: string): Promise<{ ok: boolean }> {
    return request(`/api/devices/${encodeURIComponent(deviceId)}`, { method: 'DELETE' });
  },

  revokeAllDevices(): Promise<{ ok: boolean; revoked_count: number; pairing: PairingInfo }> {
    return request('/api/devices/revoke-all', { method: 'POST' });
  },
};
