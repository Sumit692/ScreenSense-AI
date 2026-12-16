import { Crop, Monitor, Pause, Play, RotateCcw, ScanSearch, Square, X } from 'lucide-react';
import type { AppSettings, MonitorInfo, MonitoringState } from '../types';

interface MonitoringControlsProps {
  monitoringState: MonitoringState;
  settings: AppSettings | null;
  monitors: MonitorInfo[];
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onCaptureOnce: () => void;
  onChangeInterval: (interval: number) => void;
  onChangeMonitor: (monitorIndex: number) => void;
  onOpenRegionSelector: () => void;
  onClearRegion: () => void;
}

const DEFAULT_INTERVALS = [1, 2, 3, 5, 10];

export function MonitoringControls({
  monitoringState,
  settings,
  monitors,
  onStart,
  onPause,
  onResume,
  onStop,
  onCaptureOnce,
  onChangeInterval,
  onChangeMonitor,
  onOpenRegionSelector,
  onClearRegion,
}: MonitoringControlsProps) {
  const intervals = settings?.allowed_capture_intervals || DEFAULT_INTERVALS;
  const currentInterval = settings?.capture_interval ?? 2;
  const currentMonitor = settings?.monitor_index ?? 1;
  const region = settings?.region;

  return (
    <section className="app-surface rounded-2xl p-5 flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Monitoring Controls</h2>
          <p className="text-xs app-text-muted">Screen monitoring stays off until you explicitly start it</p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
            monitoringState === 'running'
              ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-400'
              : monitoringState === 'paused'
                ? 'border-amber-500/35 bg-amber-500/15 text-amber-400'
                : 'app-border app-elevated app-text-secondary'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              monitoringState === 'running'
                ? 'bg-emerald-400 animate-pulse'
                : monitoringState === 'paused'
                  ? 'bg-amber-400'
                  : 'bg-slate-500'
            }`}
          />
          {monitoringState === 'running' ? 'Active' : monitoringState === 'paused' ? 'Paused' : 'Stopped'}
        </span>
      </div>

      {/* Primary Action Buttons */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {monitoringState === 'stopped' && (
          <button
            type="button"
            onClick={onStart}
            className="col-span-2 flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-600/20 transition hover:from-blue-500 hover:to-violet-500 cursor-pointer"
          >
            <Play className="h-4 w-4 fill-current" />
            Start Monitoring
          </button>
        )}

        {monitoringState === 'running' && (
          <button
            type="button"
            onClick={onPause}
            className="flex items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2.5 text-sm font-semibold text-amber-300 transition hover:bg-amber-500/25 cursor-pointer"
          >
            <Pause className="h-4 w-4" />
            Pause
          </button>
        )}

        {monitoringState === 'paused' && (
          <button
            type="button"
            onClick={onResume}
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-500 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
            Resume
          </button>
        )}

        {monitoringState !== 'stopped' && (
          <button
            type="button"
            onClick={onStop}
            className="flex items-center justify-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/12 px-4 py-2.5 text-sm font-semibold text-rose-300 transition hover:bg-rose-500/20 cursor-pointer"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            Stop
          </button>
        )}

        <button
          type="button"
          onClick={onCaptureOnce}
          title="Scan screen once (Alt+S)"
          className="col-span-2 flex items-center justify-center gap-2 rounded-xl border app-border app-elevated px-4 py-2.5 text-sm font-medium transition hover:border-blue-500/40 hover:text-blue-400 cursor-pointer"
        >
          <ScanSearch className="h-4 w-4" />
          Scan Screen Once
          <span className="hidden sm:inline rounded border app-border px-1.5 py-0.5 text-[10px] font-mono app-text-muted">
            Alt+S
          </span>
        </button>
      </div>

      {/* Monitor & Region Pickers */}
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="monitor-select" className="mb-1.5 flex items-center gap-1.5 text-xs font-medium app-text-secondary">
            <Monitor className="h-3.5 w-3.5" />
            Target Monitor
          </label>
          <select
            id="monitor-select"
            value={currentMonitor}
            onChange={(e) => onChangeMonitor(Number(e.target.value))}
            className="w-full rounded-xl border app-border app-elevated px-3 py-2.5 text-sm outline-none transition focus:border-blue-500"
          >
            {monitors.length === 0 ? (
              <option value={1}>Display 1 (Primary)</option>
            ) : (
              monitors.map((m) => (
                <option key={m.index} value={m.index}>
                  {m.name} — {m.width}×{m.height}
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium app-text-secondary">
            <Crop className="h-3.5 w-3.5" />
            Capture Region
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenRegionSelector}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border app-border app-elevated px-3 py-2.5 text-sm font-medium transition hover:border-blue-500/40 hover:text-blue-400 cursor-pointer truncate"
            >
              <Crop className="h-4 w-4 shrink-0" />
              {region ? `${region.width}×${region.height} @ (${region.x}, ${region.y})` : 'Entire Monitor (Select Region)'}
            </button>
            {region && (
              <button
                type="button"
                onClick={onClearRegion}
                title="Reset to full monitor"
                className="rounded-xl border app-border p-2.5 app-text-secondary hover:border-rose-500/40 hover:text-rose-400 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Interval Chips */}
      <div>
        <div className="mb-2 text-xs font-medium app-text-secondary">Capture Interval</div>
        <div className="grid grid-cols-5 gap-2">
          {intervals.map((sec) => {
            const active = sec === currentInterval;
            return (
              <button
                key={sec}
                type="button"
                onClick={() => onChangeInterval(sec)}
                className={`rounded-xl border py-2 text-sm font-semibold tabular-nums transition cursor-pointer ${
                  active
                    ? 'border-blue-500 bg-blue-500/20 text-blue-300 shadow-sm shadow-blue-500/20'
                    : 'app-border app-elevated app-text-secondary hover:border-blue-500/35'
                }`}
              >
                {sec}s
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
