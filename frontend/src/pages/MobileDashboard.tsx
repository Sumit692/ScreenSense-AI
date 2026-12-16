import {
  AlertCircle,
  ArrowDownToLine,
  Clock,
  Cpu,
  FlaskConical,
  History,
  Loader2,
  LogOut,
  Moon,
  Radio,
  Sparkles,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AnswerCard } from '../components/AnswerCard';
import { BrandLogo } from '../components/BrandLogo';
import { HistoryPanel } from '../components/HistoryPanel';
import type { FontScale, usePreferences } from '../hooks/usePreferences';
import type { useScreenSense } from '../hooks/useScreenSense';
import type { AnswerMode } from '../types';

interface MobileDashboardProps {
  state: ReturnType<typeof useScreenSense>;
  prefs: ReturnType<typeof usePreferences>;
}

const FONT_SCALES: { key: FontScale; label: string }[] = [
  { key: 'sm', label: 'A-' },
  { key: 'md', label: 'A' },
  { key: 'lg', label: 'A+' },
  { key: 'xl', label: 'A++' },
];

const ANSWER_MODES: { key: AnswerMode; label: string }[] = [
  { key: 'quick', label: 'Quick' },
  { key: 'standard', label: 'Standard' },
  { key: 'detailed', label: 'Detailed' },
];

export function MobileDashboard({ state, prefs }: MobileDashboardProps) {
  const [tab, setTab] = useState<'live' | 'history'>('live');
  const latestRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll smoothly when a genuinely new answer arrives.
  useEffect(() => {
    if (state.latestAnswerSeq === 0 || !prefs.autoScroll || tab !== 'live') return;
    latestRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [state.latestAnswerSeq, prefs.autoScroll, tab]);

  const isMock = state.aiStatus?.ai_mode === 'mock';
  const isOllama = state.aiStatus?.ai_mode === 'ollama';

  return (
    <div className="ambient-bg min-h-screen flex flex-col pb-20">
      {/* Compact Sticky Mobile Header */}
      <header className="sticky top-0 z-30 border-b app-border bg-[var(--bg-page)]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <BrandLogo compact />
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-semibold">ScreenSense AI</div>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    state.socketConnected ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {state.socketConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                  {state.socketConnected ? 'Live' : state.reconnecting ? 'Reconnecting...' : 'Offline'}
                </span>
                <span className="app-text-muted">·</span>
                <span
                  className={
                    state.monitoringState === 'running'
                      ? 'text-blue-400 font-medium'
                      : state.monitoringState === 'paused'
                        ? 'text-amber-400'
                        : 'app-text-muted'
                  }
                >
                  {state.monitoringState === 'running'
                    ? 'Monitoring'
                    : state.monitoringState === 'paused'
                      ? 'Paused'
                      : 'Idle'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={prefs.toggleTheme}
              title={prefs.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="rounded-xl border app-border app-elevated p-2 app-text-secondary cursor-pointer"
              aria-label="Toggle theme"
            >
              {prefs.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {state.auth.role === 'mobile' && (
              <button
                type="button"
                onClick={state.logoutMobile}
                title="Disconnect phone"
                className="rounded-xl border app-border app-elevated p-2 text-rose-400 cursor-pointer"
                aria-label="Disconnect device"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-3.5 px-3.5 py-3.5">
        {/* Reconnection Alert */}
        {!state.socketConnected && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/12 px-3 py-2 text-xs text-amber-300">
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            <span>Connection interrupted. Reconnecting automatically and restoring latest answer...</span>
          </div>
        )}

        {/* Mock / Local AI Mode Badges */}
        {isMock && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
            <FlaskConical className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>Mock AI Mode — showing sample test answers.</span>
          </div>
        )}
        {isOllama && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
            <Cpu className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span>Local Ollama ({state.aiStatus?.model}) — unlimited offline mode.</span>
          </div>
        )}

        {/* Error Message */}
        {state.lastError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span className="break-words">{state.lastError.message}</span>
          </div>
        )}

        {tab === 'live' ? (
          <>
            {/* Compact Display Controls */}
            <div className="app-surface rounded-2xl p-2.5 space-y-2.5">
              {/* Quick / Standard / Detailed Mode Selector */}
              <div className="grid grid-cols-3 gap-1.5 rounded-xl app-elevated p-1">
                {ANSWER_MODES.map((m) => {
                  const active = prefs.answerMode === m.key;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => prefs.setAnswerMode(m.key)}
                      className={`rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-sm'
                          : 'app-text-secondary hover:text-blue-400'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>

              {/* Font Size & Auto-Scroll */}
              <div className="flex items-center justify-between gap-2 px-1">
                <div className="flex items-center gap-1">
                  {FONT_SCALES.map((fs) => (
                    <button
                      key={fs.key}
                      type="button"
                      onClick={() => prefs.setFontScale(fs.key)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                        prefs.fontScale === fs.key
                          ? 'border-blue-500 bg-blue-500/20 text-blue-400'
                          : 'app-border app-text-secondary'
                      }`}
                    >
                      {fs.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => prefs.setAutoScroll(!prefs.autoScroll)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                    prefs.autoScroll
                      ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-400'
                      : 'app-border app-text-muted'
                  }`}
                >
                  <ArrowDownToLine className="h-3 w-3" />
                  Auto-scroll
                </button>
              </div>
            </div>

            {/* Live Processing Indicator */}
            <div className="flex items-center justify-between gap-2 rounded-xl border app-border app-surface px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                {state.processingStatus === 'analyzing' ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-400" />
                ) : (
                  <Radio
                    className={`h-3.5 w-3.5 shrink-0 ${
                      state.monitoringState === 'running' ? 'text-emerald-400' : 'app-text-muted'
                    }`}
                  />
                )}
                <span className="truncate app-text-secondary">{state.processingDetail}</span>
              </div>
              {state.lastUpdatedAt && (
                <span className="shrink-0 inline-flex items-center gap-1 text-[11px] app-text-muted">
                  <Clock className="h-3 w-3" />
                  {new Date(state.lastUpdatedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </div>

            {/* Latest Answer Cards */}
            <div ref={latestRef} className="space-y-3.5 scroll-mt-16">
              {state.processingStatus === 'analyzing' && state.latestBatch.length === 0 ? (
                <div className="app-surface rounded-2xl p-8 text-center">
                  <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-blue-400" />
                  <p className="text-sm font-medium">Reading screen &amp; generating answer...</p>
                  <p className="mt-1 text-xs app-text-muted">This usually takes a few seconds.</p>
                </div>
              ) : state.latestBatch.length === 0 ? (
                <div className="app-surface rounded-2xl border-dashed py-14 px-5 text-center">
                  <Sparkles className="mx-auto mb-3 h-8 w-8 text-blue-400/70" />
                  <h2 className="text-base font-semibold">Ready for Live Answers</h2>
                  <p className="mt-1.5 text-xs app-text-secondary leading-relaxed">
                    {state.monitoringState === 'running'
                      ? 'Watching your laptop screen. Answers will appear here automatically the moment a question is detected.'
                      : 'Start screen monitoring on your laptop dashboard. No manual refreshing needed.'}
                  </p>
                </div>
              ) : (
                state.latestBatch.map((item, idx) => (
                  <AnswerCard
                    key={item.question_id || item.id}
                    item={item}
                    mode={prefs.answerMode}
                    fontScale={prefs.fontScale}
                    compact
                    indexLabel={
                      state.latestBatch.length > 1
                        ? `Question ${idx + 1} of ${state.latestBatch.length}`
                        : undefined
                    }
                  />
                ))
              )}
            </div>
          </>
        ) : (
          <HistoryPanel
            items={state.history}
            total={state.historyTotal}
            search={state.historySearch}
            typeFilter={state.historyTypeFilter}
            canDelete={false}
            compact
            onFilterChange={state.updateHistoryFilters}
          />
        )}
      </main>

      {/* Bottom Thumb-Friendly Tab Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-30 border-t app-border bg-[var(--bg-page)]/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid max-w-2xl grid-cols-2">
          <button
            type="button"
            onClick={() => setTab('live')}
            className={`flex flex-col items-center gap-1 py-2.5 text-xs font-medium cursor-pointer ${
              tab === 'live' ? 'text-blue-400' : 'app-text-muted'
            }`}
          >
            <Sparkles className="h-4.5 w-4.5" />
            Live Answer
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`flex flex-col items-center gap-1 py-2.5 text-xs font-medium cursor-pointer ${
              tab === 'history' ? 'text-blue-400' : 'app-text-muted'
            }`}
          >
            <History className="h-4.5 w-4.5" />
            History ({state.historyTotal})
          </button>
        </div>
      </nav>
    </div>
  );
}
