import { CheckCircle2, FlaskConical, Loader2, Shield, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../services/api';
import type { AIMode, AppSettings } from '../types';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings | null;
  onClose: () => void;
  onSave: (patch: Partial<AppSettings>) => Promise<AppSettings>;
}

export function SettingsModal({ open, settings, onClose, onSave }: SettingsModalProps) {
  const [aiMode, setAiMode] = useState<AIMode>('gemini');
  const [interval, setIntervalVal] = useState(2);
  const [similarityThreshold, setSimilarityThreshold] = useState(8);
  const [stabilityFrames, setStabilityFrames] = useState(1);
  const [minChangePercent, setMinChangePercent] = useState(1.5);
  const [cooldownSeconds, setCooldownSeconds] = useState(1.5);
  const [maxReqPerMin, setMaxReqPerMin] = useState(20);
  const [jpegQuality, setJpegQuality] = useState(82);
  const [maxImageWidth, setMaxImageWidth] = useState(1600);
  const [useLocalOcr, setUseLocalOcr] = useState(false);
  const [cacheEnabled, setCacheEnabled] = useState(true);
  const [requireApproval, setRequireApproval] = useState(false);
  const [allowPreview, setAllowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !settings) return;
    setAiMode(settings.ai_mode);
    setIntervalVal(settings.capture_interval);
    setSimilarityThreshold(settings.similarity_threshold);
    setStabilityFrames(settings.stability_frames);
    setMinChangePercent(settings.min_change_percent);
    setCooldownSeconds(settings.cooldown_seconds);
    setMaxReqPerMin(settings.max_requests_per_minute);
    setJpegQuality(settings.jpeg_quality);
    setMaxImageWidth(settings.max_image_width);
    setUseLocalOcr(settings.use_local_ocr);
    setCacheEnabled(settings.cache_enabled);
    setRequireApproval(settings.require_device_approval);
    setAllowPreview(settings.allow_preview);
    setTestResult(null);
    setError(null);
  }, [open, settings]);

  if (!open || !settings) return null;

  const ocrAvailable = settings.capabilities?.local_ocr_available ?? false;

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave({
        ai_mode: aiMode,
        capture_interval: interval,
        similarity_threshold: similarityThreshold,
        stability_frames: stabilityFrames,
        min_change_percent: minChangePercent,
        cooldown_seconds: cooldownSeconds,
        max_requests_per_minute: maxReqPerMin,
        jpeg_quality: jpegQuality,
        max_image_width: maxImageWidth,
        use_local_ocr: useLocalOcr,
        cache_enabled: cacheEnabled,
        require_device_approval: requireApproval,
        allow_preview: allowPreview,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestAI = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.testAI();
      setTestResult({ ok: true, message: res.message });
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : 'Connection test failed.' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="app-surface flex max-h-[90vh] w-full max-w-2xl flex-col rounded-3xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b app-border px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold">Settings &amp; Privacy</h2>
            <p className="text-xs app-text-muted">Configure detection sensitivity, rate limits, AI mode, and security</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border app-border p-1.5 app-text-secondary hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-sm">
          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              {error}
            </div>
          )}

          {/* AI Provider Mode */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider app-text-secondary">AI Engine Mode</h3>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setAiMode('gemini')}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition cursor-pointer ${
                  aiMode === 'gemini'
                    ? 'border-blue-500 bg-blue-500/15'
                    : 'app-border app-elevated hover:border-blue-500/35'
                }`}
              >
                <Sparkles className="mt-0.5 h-4.5 w-4.5 shrink-0 text-blue-400" />
                <div>
                  <div className="font-semibold">Gemini AI (Live)</div>
                  <div className="mt-0.5 text-xs app-text-secondary">
                    Model: <code>{settings.gemini_model}</code>
                  </div>
                  <div className={`mt-1 text-[11px] font-medium ${settings.gemini_key_configured ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {settings.gemini_key_configured ? 'API key configured in backend/.env' : 'GEMINI_API_KEY missing in backend/.env'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setAiMode('mock')}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition cursor-pointer ${
                  aiMode === 'mock'
                    ? 'border-amber-500 bg-amber-500/15'
                    : 'app-border app-elevated hover:border-amber-500/35'
                }`}
              >
                <FlaskConical className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-400" />
                <div>
                  <div className="font-semibold">Mock AI Mode (Test)</div>
                  <div className="mt-0.5 text-xs app-text-secondary">
                    Returns clearly labeled sample answers with zero API credits.
                  </div>
                </div>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={testing}
                onClick={handleTestAI}
                className="inline-flex items-center gap-1.5 rounded-xl border app-border app-elevated px-3 py-1.5 text-xs font-medium hover:border-blue-500/40 cursor-pointer"
              >
                {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 text-blue-400" />}
                Test active AI connection
              </button>
              {testResult && (
                <span className={`text-xs ${testResult.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {testResult.message}
                </span>
              )}
            </div>
          </div>

          {/* Detection & Capture Parameters */}
          <div className="grid gap-4 sm:grid-cols-2 border-t app-border pt-4">
            <label className="space-y-1">
              <span className="text-xs font-medium app-text-secondary">Capture interval (seconds)</span>
              <select
                value={interval}
                onChange={(e) => setIntervalVal(Number(e.target.value))}
                className="w-full rounded-xl border app-border app-elevated px-3 py-2 text-sm"
              >
                {(settings.allowed_capture_intervals || [1, 2, 3, 5, 10]).map((v) => (
                  <option key={v} value={v}>
                    {v} seconds
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium app-text-secondary">
                Hash similarity threshold ({similarityThreshold}/64)
              </span>
              <input
                type="range"
                min={2}
                max={24}
                value={similarityThreshold}
                onChange={(e) => setSimilarityThreshold(Number(e.target.value))}
                className="w-full accent-blue-500"
              />
              <span className="block text-[11px] app-text-muted">Higher skips more minor visual changes.</span>
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium app-text-secondary">Stability frames before AI call</span>
              <input
                type="number"
                min={1}
                max={5}
                value={stabilityFrames}
                onChange={(e) => setStabilityFrames(Number(e.target.value))}
                className="w-full rounded-xl border app-border app-elevated px-3 py-2 text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium app-text-secondary">Minimum pixel diff (%)</span>
              <input
                type="number"
                step="0.1"
                min={0.1}
                max={25}
                value={minChangePercent}
                onChange={(e) => setMinChangePercent(Number(e.target.value))}
                className="w-full rounded-xl border app-border app-elevated px-3 py-2 text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium app-text-secondary">API cooldown (seconds)</span>
              <input
                type="number"
                step="0.5"
                min={0}
                max={30}
                value={cooldownSeconds}
                onChange={(e) => setCooldownSeconds(Number(e.target.value))}
                className="w-full rounded-xl border app-border app-elevated px-3 py-2 text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium app-text-secondary">Max Gemini requests / minute</span>
              <input
                type="number"
                min={1}
                max={120}
                value={maxReqPerMin}
                onChange={(e) => setMaxReqPerMin(Number(e.target.value))}
                className="w-full rounded-xl border app-border app-elevated px-3 py-2 text-sm"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium app-text-secondary">JPEG compression quality ({jpegQuality}%)</span>
              <input
                type="range"
                min={50}
                max={95}
                value={jpegQuality}
                onChange={(e) => setJpegQuality(Number(e.target.value))}
                className="w-full accent-blue-500"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs font-medium app-text-secondary">Max image width (px)</span>
              <input
                type="number"
                min={640}
                max={2560}
                step={80}
                value={maxImageWidth}
                onChange={(e) => setMaxImageWidth(Number(e.target.value))}
                className="w-full rounded-xl border app-border app-elevated px-3 py-2 text-sm"
              />
            </label>
          </div>

          {/* Toggles */}
          <div className="space-y-2.5 border-t app-border pt-4">
            <label className="flex items-center justify-between gap-3 rounded-xl app-elevated p-3 cursor-pointer">
              <div>
                <div className="font-medium">Reuse cached answers for repeated questions</div>
                <div className="text-xs app-text-muted">Saves Gemini API quota when a previously answered question reappears.</div>
              </div>
              <input
                type="checkbox"
                checked={cacheEnabled}
                onChange={(e) => setCacheEnabled(e.target.checked)}
                className="h-4.5 w-4.5 accent-blue-500"
              />
            </label>

            <label className="flex items-center justify-between gap-3 rounded-xl app-elevated p-3 cursor-pointer">
              <div>
                <div className="font-medium">Optional local OCR pre-filter (Tesseract)</div>
                <div className="text-xs app-text-muted">
                  {ocrAvailable
                    ? 'Tesseract OCR detected and ready.'
                    : 'Not installed on this PC — automatically falls back to Gemini Vision.'}
                </div>
              </div>
              <input
                type="checkbox"
                checked={useLocalOcr}
                onChange={(e) => setUseLocalOcr(e.target.checked)}
                className="h-4.5 w-4.5 accent-blue-500"
              />
            </label>

            <label className="flex items-center justify-between gap-3 rounded-xl app-elevated p-3 cursor-pointer">
              <div>
                <div className="font-medium">Require manual laptop approval after pairing code</div>
                <div className="text-xs app-text-muted">Adds a second approval button click for every newly paired phone.</div>
              </div>
              <input
                type="checkbox"
                checked={requireApproval}
                onChange={(e) => setRequireApproval(e.target.checked)}
                className="h-4.5 w-4.5 accent-blue-500"
              />
            </label>

            <label className="flex items-center justify-between gap-3 rounded-xl app-elevated p-3 cursor-pointer">
              <div>
                <div className="font-medium">Enable laptop-only local preview</div>
                <div className="text-xs app-text-muted">Never stored on disk and never transmitted to mobile browsers.</div>
              </div>
              <input
                type="checkbox"
                checked={allowPreview}
                onChange={(e) => setAllowPreview(e.target.checked)}
                className="h-4.5 w-4.5 accent-blue-500"
              />
            </label>
          </div>

          {/* Privacy Disclosure */}
          <div className="rounded-xl border border-blue-500/25 bg-blue-500/8 p-3.5 text-xs leading-relaxed">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-blue-300">
              <Shield className="h-4 w-4" />
              Privacy &amp; Local Network Disclosure
            </div>
            <p className="app-text-secondary">{settings.privacy_notice}</p>
            <p className="mt-1.5 app-text-muted">
              Transport: {settings.tls_enabled ? 'HTTPS enabled with configured local certificate.' : 'Local HTTP (use only on trusted private Wi-Fi/hotspot; optional HTTPS script available in scripts/generate_cert.py).'}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t app-border px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border app-border px-4 py-2 text-sm font-medium app-text-secondary hover:border-slate-500 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-2 text-sm font-semibold text-white hover:from-blue-500 hover:to-violet-500 disabled:opacity-60 cursor-pointer"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
