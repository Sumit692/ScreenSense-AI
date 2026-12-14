import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { api, ApiError, setStoredToken } from '../services/api';
import { createScreenSenseSocket } from '../services/socket';
import type {
  AIStatus,
  AnswerBatchEvent,
  AppSettings,
  AuthState,
  ErrorBanner,
  MonitorInfo,
  MonitoringState,
  NetworkInfo,
  PairedDevice,
  PairingInfo,
  ProcessingState,
  QuestionAnswer,
  Statistics,
} from '../types';

const INITIAL_STATS: Statistics = {
  total_questions_detected: 0,
  total_questions_answered: 0,
  duplicate_questions_skipped: 0,
  ai_api_requests: 0,
  avg_response_time_ms: 0,
  history_count: 0,
  connected_devices: 0,
};

export function useScreenSense() {
  const [auth, setAuth] = useState<AuthState>({
    loading: true,
    authenticated: false,
    role: null,
    device: null,
    is_laptop_origin: false,
  });

  const [socketConnected, setSocketConnected] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [monitoringState, setMonitoringState] = useState<MonitoringState>('stopped');
  const [processingStatus, setProcessingStatus] = useState<ProcessingState>('idle');
  const [processingDetail, setProcessingDetail] = useState('Monitoring is stopped.');
  const [lastCaptureAt, setLastCaptureAt] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const [lastError, setLastError] = useState<ErrorBanner | null>(null);
  const [previewAvailable, setPreviewAvailable] = useState(false);
  const [latestBatch, setLatestBatch] = useState<QuestionAnswer[]>([]);
  const [latestAnswerSeq, setLatestAnswerSeq] = useState(0);
  const [history, setHistory] = useState<QuestionAnswer[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historySearch, setHistorySearch] = useState('');
  const [historyTypeFilter, setHistoryTypeFilter] = useState('all');
  const [stats, setStats] = useState<Statistics>(INITIAL_STATS);
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [network, setNetwork] = useState<NetworkInfo | null>(null);
  const [pairing, setPairing] = useState<PairingInfo | null>(null);
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [monitors, setMonitors] = useState<MonitorInfo[]>([]);
  const [sessionRevokedMessage, setSessionRevokedMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; kind: 'info' | 'success' | 'error' } | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const historyFilterRef = useRef({ search: '', type: 'all' });

  const showToast = useCallback((text: string, kind: 'info' | 'success' | 'error' = 'info') => {
    setToast({ text, kind });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3200);
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const me = await api.getAuthMe();
      setAuth({
        loading: false,
        authenticated: me.authenticated,
        role: me.role,
        status: me.status,
        device: me.device,
        is_laptop_origin: me.is_laptop_origin,
      });
    } catch {
      setAuth({
        loading: false,
        authenticated: false,
        role: null,
        device: null,
        is_laptop_origin: false,
      });
    }
  }, []);

  const refreshHistory = useCallback(async (search?: string, type?: string) => {
    const q = search !== undefined ? search : historyFilterRef.current.search;
    const t = type !== undefined ? type : historyFilterRef.current.type;
    historyFilterRef.current = { search: q, type: t };
    try {
      const data = await api.getHistory({ search: q, type: t, limit: 80 });
      setHistory(data.items);
      setHistoryTotal(data.total);
    } catch {
      // Ignore transient errors
    }
  }, []);

  const refreshLaptopResources = useCallback(async () => {
    try {
      const [netRes, monRes, devRes] = await Promise.all([
        api.getNetwork(),
        api.getMonitors().catch(() => ({ monitors: [] as MonitorInfo[], selected_monitor: 1, region: null })),
        api.getDevices(),
      ]);
      setNetwork(netRes);
      if (netRes.pairing) setPairing(netRes.pairing);
      setMonitors(monRes.monitors);
      setDevices(devRes.devices);
    } catch {
      // Laptop-only metadata refresh failure is surfaced elsewhere
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const data = await api.getStatus();
      if (data.monitoring_state) setMonitoringState(data.monitoring_state as MonitoringState);
      if (data.processing_status) setProcessingStatus(data.processing_status as ProcessingState);
      if (typeof data.processing_detail === 'string') setProcessingDetail(data.processing_detail);
      setLastCaptureAt((data.last_capture_at as string | null) ?? null);
      setLastError((data.last_error as ErrorBanner | null) ?? null);
      setPreviewAvailable(Boolean(data.preview_available));
      if (Array.isArray(data.latest_batch)) {
        setLatestBatch(data.latest_batch as QuestionAnswer[]);
        const first = data.latest_batch[0] as QuestionAnswer | undefined;
        if (first?.created_at) setLastUpdatedAt(first.reused_at || first.created_at);
      }
      if (data.statistics) setStats(data.statistics as Statistics);
      if (data.ai) setAiStatus(data.ai as AIStatus);
      if (data.settings) setSettings(data.settings as AppSettings);
      if (data.pairing) setPairing(data.pairing as PairingInfo);
      if (Array.isArray(data.devices)) setDevices(data.devices as PairedDevice[]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredToken(null);
        await refreshAuth();
      }
    }
  }, [refreshAuth]);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  // Poll auth while a mobile device is waiting for manual approval on the laptop.
  useEffect(() => {
    if (auth.loading || auth.authenticated || auth.status !== 'pending') return;
    const timer = window.setInterval(refreshAuth, 2000);
    return () => window.clearInterval(timer);
  }, [auth.loading, auth.authenticated, auth.status, refreshAuth]);

  // Connect Socket.IO and fetch initial state once authenticated.
  useEffect(() => {
    if (auth.loading || !auth.authenticated) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setSocketConnected(false);
      return;
    }

    setSessionRevokedMessage(null);
    refreshStatus();
    refreshHistory();
    if (auth.role === 'laptop') {
      refreshLaptopResources();
    }

    const socket = createScreenSenseSocket();
    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketConnected(true);
      setReconnecting(false);
      socket.emit('request_sync');
      refreshHistory();
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
      setReconnecting(true);
    });

    socket.on('connect_error', () => {
      setSocketConnected(false);
      setReconnecting(true);
    });

    socket.on('connection_status', (payload: { connected_devices?: number; ai?: AIStatus }) => {
      if (typeof payload.connected_devices === 'number') {
        setStats((s) => ({ ...s, connected_devices: payload.connected_devices! }));
      }
      if (payload.ai) setAiStatus(payload.ai);
    });

    socket.on('monitoring_status', (payload: Record<string, unknown>) => {
      if (payload.monitoring_state) setMonitoringState(payload.monitoring_state as MonitoringState);
      if (payload.processing_status) setProcessingStatus(payload.processing_status as ProcessingState);
      if (typeof payload.processing_detail === 'string') setProcessingDetail(payload.processing_detail);
      if ('last_capture_at' in payload) setLastCaptureAt((payload.last_capture_at as string | null) ?? null);
      if ('last_error' in payload) setLastError((payload.last_error as ErrorBanner | null) ?? null);
      if ('preview_available' in payload) setPreviewAvailable(Boolean(payload.preview_available));
      if (Array.isArray(payload.latest_batch)) {
        setLatestBatch(payload.latest_batch as QuestionAnswer[]);
      }
    });

    socket.on('processing_status', (payload: {
      processing_status: ProcessingState;
      processing_detail: string;
      last_capture_at?: string | null;
      last_error?: ErrorBanner | null;
    }) => {
      setProcessingStatus(payload.processing_status);
      setProcessingDetail(payload.processing_detail);
      if (payload.last_capture_at !== undefined) setLastCaptureAt(payload.last_capture_at);
      if (payload.last_error !== undefined) setLastError(payload.last_error);
    });

    socket.on('answer_generated', (payload: AnswerBatchEvent) => {
      if (Array.isArray(payload.questions) && payload.questions.length > 0) {
        setLatestBatch(payload.questions);
        setLastUpdatedAt(payload.timestamp);
        if (!payload.restored) {
          setLatestAnswerSeq((n) => n + 1);
          setLastError(null);
          refreshHistory();
        }
      }
    });

    socket.on('statistics_updated', (payload: Statistics) => {
      setStats((prev) => ({ ...prev, ...payload }));
    });

    socket.on('devices_updated', (payload: { devices: PairedDevice[]; connected_devices: number }) => {
      setDevices(payload.devices || []);
      setStats((prev) => ({ ...prev, connected_devices: payload.connected_devices ?? prev.connected_devices }));
    });

    socket.on('history_updated', () => {
      refreshHistory();
    });

    socket.on('error', (payload: ErrorBanner) => {
      setLastError(payload);
    });

    socket.on('session_revoked', (payload: { reason?: string }) => {
      setStoredToken(null);
      setSessionRevokedMessage(payload?.reason || 'Your session was disconnected from the laptop dashboard.');
      setLatestBatch([]);
      setHistory([]);
      setAuth({
        loading: false,
        authenticated: false,
        role: null,
        device: null,
        is_laptop_origin: false,
      });
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [auth.loading, auth.authenticated, auth.role, refreshHistory, refreshLaptopResources, refreshStatus]);

  // Countdown timer for pairing code display on laptop.
  useEffect(() => {
    if (auth.role !== 'laptop' || !pairing) return;
    const timer = window.setInterval(() => {
      setPairing((prev) => {
        if (!prev) return prev;
        const remaining = Math.max(0, Math.floor((new Date(prev.expires_at).getTime() - Date.now()) / 1000));
        if (remaining === 0 && prev.expires_in_seconds > 0) {
          // Fetch auto-rotated code from backend
          api.getNetwork().then((net) => {
            setNetwork(net);
            if (net.pairing) setPairing(net.pairing);
          }).catch(() => {});
        }
        return { ...prev, expires_in_seconds: remaining };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [auth.role, pairing?.expires_at]);

  // Update history when search/filter changes
  const updateHistoryFilters = useCallback((search: string, type: string) => {
    setHistorySearch(search);
    setHistoryTypeFilter(type);
    refreshHistory(search, type);
  }, [refreshHistory]);

  // Actions
  const pairDevice = useCallback(async (code: string, deviceName: string) => {
    const res = await api.pair(code, deviceName);
    setStoredToken(res.token);
    setSessionRevokedMessage(null);
    await refreshAuth();
    return res;
  }, [refreshAuth]);

  const logoutMobile = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setStoredToken(null);
      setLatestBatch([]);
      setHistory([]);
      await refreshAuth();
    }
  }, [refreshAuth]);

  const startMonitoring = useCallback(async () => {
    try {
      await api.startMonitor();
      showToast('Screen monitoring started', 'success');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to start monitoring', 'error');
    }
  }, [showToast]);

  const pauseMonitoring = useCallback(async () => {
    try {
      await api.pauseMonitor();
      showToast('Monitoring paused', 'info');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to pause monitoring', 'error');
    }
  }, [showToast]);

  const resumeMonitoring = useCallback(async () => {
    try {
      await api.resumeMonitor();
      showToast('Monitoring resumed', 'success');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to resume monitoring', 'error');
    }
  }, [showToast]);

  const stopMonitoring = useCallback(async () => {
    try {
      await api.stopMonitor();
      showToast('Monitoring stopped', 'info');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Failed to stop monitoring', 'error');
    }
  }, [showToast]);

  const captureOnce = useCallback(async () => {
    try {
      await api.captureOnce();
      showToast('Captured screen — analyzing now', 'info');
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Capture failed', 'error');
    }
  }, [showToast]);

  const saveSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const updated = await api.updateSettings(patch);
    setSettings(updated);
    if (updated.ai) setAiStatus(updated.ai);
    showToast('Settings saved', 'success');
    return updated;
  }, [showToast]);

  const regenerateCode = useCallback(async () => {
    const next = await api.regeneratePairingCode();
    setPairing(next);
    showToast('Generated new pairing code', 'info');
  }, [showToast]);

  const approveDevice = useCallback(async (deviceId: string) => {
    await api.approveDevice(deviceId);
    showToast('Device approved', 'success');
  }, [showToast]);

  const disconnectDevice = useCallback(async (deviceId: string) => {
    await api.disconnectDevice(deviceId);
    showToast('Device disconnected', 'info');
  }, [showToast]);

  const revokeAllDevices = useCallback(async () => {
    const res = await api.revokeAllDevices();
    setPairing(res.pairing);
    showToast(`Revoked ${res.revoked_count} session(s) and rotated pairing code`, 'info');
  }, [showToast]);

  const deleteHistoryItem = useCallback(async (id: number) => {
    await api.deleteHistoryItem(id);
    await refreshHistory();
    showToast('Deleted history item', 'info');
  }, [refreshHistory, showToast]);

  const clearHistory = useCallback(async () => {
    await api.clearHistory();
    setLatestBatch([]);
    await refreshHistory();
    showToast('Cleared all answer history', 'info');
  }, [refreshHistory, showToast]);

  return {
    auth,
    socketConnected,
    reconnecting,
    monitoringState,
    processingStatus,
    processingDetail,
    lastCaptureAt,
    lastUpdatedAt,
    lastError,
    previewAvailable,
    latestBatch,
    latestAnswerSeq,
    history,
    historyTotal,
    historySearch,
    historyTypeFilter,
    stats,
    aiStatus,
    settings,
    network,
    pairing,
    devices,
    monitors,
    sessionRevokedMessage,
    toast,
    showToast,
    refreshAuth,
    refreshLaptopResources,
    updateHistoryFilters,
    pairDevice,
    logoutMobile,
    startMonitoring,
    pauseMonitoring,
    resumeMonitoring,
    stopMonitoring,
    captureOnce,
    saveSettings,
    regenerateCode,
    approveDevice,
    disconnectDevice,
    revokeAllDevices,
    deleteHistoryItem,
    clearHistory,
  };
}
