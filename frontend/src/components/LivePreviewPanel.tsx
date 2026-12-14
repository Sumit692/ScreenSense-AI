import { AlertCircle, Clock, Eye, EyeOff, Loader2, Radio } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ErrorBanner, MonitoringState, ProcessingState, QuestionAnswer } from '../types';
import { AnswerCard } from './AnswerCard';

interface LivePreviewPanelProps {
  monitoringState: MonitoringState;
  processingStatus: ProcessingState;
  processingDetail: string;
  lastCaptureAt: string | null;
  lastError: ErrorBanner | null;
  allowPreview: boolean;
  previewAvailable: boolean;
  latestBatch: QuestionAnswer[];
  onTogglePreview: (enabled: boolean) => void;
}

export function LivePreviewPanel({
  monitoringState,
  processingStatus,
  processingDetail,
  lastCaptureAt,
  lastError,
  allowPreview,
  previewAvailable,
  latestBatch,
  onTogglePreview,
}: LivePreviewPanelProps) {
  const [previewTick, setPreviewTick] = useState(0);

  useEffect(() => {
    if (!allowPreview || monitoringState !== 'running') return;
    const id = window.setInterval(() => setPreviewTick((t) => t + 1), 2200);
    return () => window.clearInterval(id);
  }, [allowPreview, monitoringState]);

  const statusTone =
    processingStatus === 'error'
      ? 'text-rose-400 border-rose-500/30 bg-rose-500/10'
      : processingStatus === 'analyzing'
        ? 'text-blue-400 border-blue-500/30 bg-blue-500/10'
        : processingStatus === 'waiting_question'
          ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
          : 'app-text-secondary app-border app-elevated';

  return (
    <section className="app-surface rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Radio className="h-4.5 w-4.5 text-violet-400" />
          <h2 className="text-base font-semibold">Live Monitoring Feed</h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lastCaptureAt && (
            <span className="inline-flex items-center gap-1 text-xs app-text-muted">
              <Clock className="h-3.5 w-3.5" />
              Last capture {new Date(lastCaptureAt).toLocaleTimeString()}
            </span>
          )}
          <button
            type="button"
            onClick={() => onTogglePreview(!allowPreview)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              allowPreview
                ? 'border-blue-500/40 bg-blue-500/15 text-blue-300'
                : 'app-border app-elevated app-text-secondary hover:border-blue-500/35'
            }`}
          >
            {allowPreview ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {allowPreview ? 'Hide Preview' : 'Show Local Preview'}
          </button>
        </div>
      </div>

      {/* Processing Status Strip */}
      <div className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm ${statusTone}`}>
        {processingStatus === 'analyzing' && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />}
        {processingStatus === 'error' && <AlertCircle className="h-4 w-4 shrink-0" />}
        <span className="min-w-0 break-words">{processingDetail}</span>
      </div>

      {lastError && processingStatus !== 'error' && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{lastError.message}</span>
        </div>
      )}

      {/* Optional Laptop-Only Preview */}
      {allowPreview && (
        <div className="rounded-xl border app-border bg-[#040811] overflow-hidden">
          <div className="flex items-center justify-between border-b app-border px-3 py-1.5 text-[11px] app-text-muted">
            <span>Laptop-only in-memory preview (never sent to mobile or saved to disk)</span>
            <span>{monitoringState === 'running' ? 'Refreshing' : 'Paused'}</span>
          </div>
          {previewAvailable || monitoringState === 'running' ? (
            <img
              src={`/api/preview?t=${previewTick}`}
              alt="Local screen capture preview"
              className="max-h-72 w-full object-contain bg-black/40"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.opacity = '0.25';
              }}
              onLoad={(e) => {
                (e.currentTarget as HTMLImageElement).style.opacity = '1';
              }}
            />
          ) : (
            <div className="flex h-36 items-center justify-center text-xs app-text-muted">
              Start monitoring or run Scan Screen Once to display a local preview frame.
            </div>
          )}
        </div>
      )}

      {/* Latest Detected Question & Answer */}
      {latestBatch.length === 0 ? (
        <div className="rounded-xl border border-dashed app-border py-10 px-4 text-center">
          <p className="text-sm font-medium app-text-secondary">No question detected yet</p>
          <p className="mt-1 text-xs app-text-muted">
            Open the{' '}
            <a
              href="/sample-questions.html"
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-400 underline hover:text-blue-300"
            >
              sample practice page
            </a>{' '}
            or any study material, then click Start Monitoring.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {latestBatch.map((item, idx) => (
            <AnswerCard
              key={item.question_id || item.id}
              item={item}
              mode="detailed"
              indexLabel={latestBatch.length > 1 ? `Question ${idx + 1} of ${latestBatch.length}` : undefined}
            />
          ))}
        </div>
      )}
    </section>
  );
}
