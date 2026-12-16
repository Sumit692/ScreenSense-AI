import { AlertTriangle, BookOpen, BrainCircuit, Cpu, FlaskConical, Settings, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BrandLogo } from '../components/BrandLogo';
import { ConnectionPanel } from '../components/ConnectionPanel';
import { HistoryPanel } from '../components/HistoryPanel';
import { LivePreviewPanel } from '../components/LivePreviewPanel';
import { MonitoringControls } from '../components/MonitoringControls';
import { RegionSelectorModal } from '../components/RegionSelectorModal';
import { SettingsModal } from '../components/SettingsModal';
import { StatsGrid } from '../components/StatsGrid';
import type { useScreenSense } from '../hooks/useScreenSense';

interface LaptopDashboardProps {
  state: ReturnType<typeof useScreenSense>;
}

export function LaptopDashboard({ state }: LaptopDashboardProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [regionOpen, setRegionOpen] = useState(false);

  const ai = state.aiStatus;
  const isMock = ai?.ai_mode === 'mock';
  const isOllama = ai?.ai_mode === 'ollama';
  const isUnconfigured = ai?.ai_mode === 'gemini' && !ai.configured;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 's') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        state.captureOnce();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state.captureOnce]);

  return (
    <div className="ambient-bg min-h-screen flex flex-col">
      {/* Sticky Header */}
      <header className="sticky top-0 z-30 border-b app-border bg-[var(--bg-page)]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <BrandLogo />

          <div className="flex flex-wrap items-center gap-2">
            {/* Live Socket Status */}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
                state.socketConnected
                  ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-400'
                  : 'border-rose-500/30 bg-rose-500/12 text-rose-400'
              }`}
            >
              {state.socketConnected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              {state.socketConnected ? 'Server Live' : 'Reconnecting'}
            </span>

            {/* AI Connection Status */}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium cursor-pointer transition hover:opacity-90 ${
                isMock
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : isOllama
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : isUnconfigured
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                      : 'border-blue-500/35 bg-blue-500/12 text-blue-300'
              }`}
              title={ai?.message || 'Configure AI settings'}
            >
              {isMock ? (
                <FlaskConical className="h-3.5 w-3.5" />
              ) : isOllama ? (
                <Cpu className="h-3.5 w-3.5" />
              ) : (
                <BrainCircuit className="h-3.5 w-3.5" />
              )}
              {isMock
                ? 'Mock AI Mode'
                : isOllama
                  ? `Ollama: ${ai?.model || 'local'}`
                  : isUnconfigured
                    ? 'Gemini Key Missing'
                    : `Gemini: ${ai?.model || 'ready'}`}
            </button>

            <a
              href="/sample-questions.html"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border app-border app-elevated px-3 py-1.5 text-xs font-medium app-text-secondary transition hover:border-blue-500/40 hover:text-blue-400"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Sample Questions
            </a>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border app-border app-elevated px-3 py-1.5 text-xs font-medium transition hover:border-blue-500/40 hover:text-blue-400 cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-5 sm:px-6">
        {/* Contextual Alert Banners */}
        {isMock && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                <strong>Mock AI Mode is active.</strong> Displayed answers are offline sample fixtures for testing without API credits.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="rounded-lg border border-amber-400/40 px-2.5 py-1 font-medium text-amber-200 hover:bg-amber-500/20 cursor-pointer"
            >
              Switch to Gemini
            </button>
          </div>
        )}

        {isUnconfigured && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>
                <strong>GEMINI_API_KEY is missing.</strong> Add your key to <code>backend/.env</code> and restart, or enable Mock AI Mode in Settings to test offline.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="rounded-lg border border-rose-400/40 px-2.5 py-1 font-medium text-rose-200 hover:bg-rose-500/20 cursor-pointer"
            >
              Open Settings
            </button>
          </div>
        )}

        {/* Stats Row */}
        <StatsGrid stats={state.stats} />

        {/* Core Two-Column Dashboard */}
        <div className="grid gap-5 lg:grid-cols-[1fr_380px] xl:grid-cols-[1fr_410px] items-start">
          <div className="space-y-5 min-w-0">
            <MonitoringControls
              monitoringState={state.monitoringState}
              settings={state.settings}
              monitors={state.monitors}
              onStart={state.startMonitoring}
              onPause={state.pauseMonitoring}
              onResume={state.resumeMonitoring}
              onStop={state.stopMonitoring}
              onCaptureOnce={state.captureOnce}
              onChangeInterval={(capture_interval) => state.saveSettings({ capture_interval }).catch(() => {})}
              onChangeMonitor={(monitor_index) =>
                state.saveSettings({ monitor_index, region: null }).catch(() => {})
              }
              onOpenRegionSelector={() => setRegionOpen(true)}
              onClearRegion={() => state.saveSettings({ region: null }).catch(() => {})}
            />

            <LivePreviewPanel
              monitoringState={state.monitoringState}
              processingStatus={state.processingStatus}
              processingDetail={state.processingDetail}
              lastCaptureAt={state.lastCaptureAt}
              lastError={state.lastError}
              allowPreview={Boolean(state.settings?.allow_preview)}
              previewAvailable={state.previewAvailable}
              latestBatch={state.latestBatch}
              onTogglePreview={(allow_preview) => state.saveSettings({ allow_preview }).catch(() => {})}
            />
          </div>

          <div className="lg:sticky lg:top-[76px] min-w-0">
            <ConnectionPanel
              network={state.network}
              pairing={state.pairing}
              devices={state.devices}
              onRefreshNetwork={state.refreshLaptopResources}
              onRegenerateCode={() => state.regenerateCode().catch(() => {})}
              onApproveDevice={(id) => state.approveDevice(id).catch(() => {})}
              onDisconnectDevice={(id) => state.disconnectDevice(id).catch(() => {})}
              onRevokeAll={() => state.revokeAllDevices().catch(() => {})}
            />
          </div>
        </div>

        {/* Full History Section */}
        <HistoryPanel
          items={state.history}
          total={state.historyTotal}
          search={state.historySearch}
          typeFilter={state.historyTypeFilter}
          canDelete
          onFilterChange={state.updateHistoryFilters}
          onDeleteItem={(id) => state.deleteHistoryItem(id).catch(() => {})}
          onClearAll={() => state.clearHistory().catch(() => {})}
        />

        <footer className="pb-6 text-center text-[11px] app-text-muted">
          ScreenSense AI — For self-study, practice, accessibility, and permitted environments. Relevant changed screen captures are analyzed by Gemini only while monitoring is active.
        </footer>
      </main>

      <SettingsModal
        open={settingsOpen}
        settings={state.settings}
        onClose={() => setSettingsOpen(false)}
        onSave={state.saveSettings}
      />

      <RegionSelectorModal
        open={regionOpen}
        monitorIndex={state.settings?.monitor_index ?? 1}
        initialRegion={state.settings?.region ?? null}
        onClose={() => setRegionOpen(false)}
        onApply={(region) => state.saveSettings({ region }).catch(() => {})}
      />
    </div>
  );
}
