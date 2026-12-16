import { CheckCircle2, Cpu, FlaskConical, Gauge, Loader2, Shield, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../services/api';
import type { AIMode, AppSettings } from '../types';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings | null;
  onClose: () => void;
  onSave: (patch: Partial<AppSettings>) => Promise<AppSettings>;
}

const FALLBACK_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
];

const OLLAMA_PRESETS = ['qwen2.5vl', 'gemma3:4b', 'llama3.2-vision'];

export function SettingsModal({ open, settings, onClose, onSave }: SettingsModalProps) {
  const [aiMode, setAiMode] = useState<AIMode>('gemini');
  const [geminiModel, setGeminiModel] = useState('gemini-3.5-flash-lite');
  const [customGeminiModel, setCustomGeminiModel] = useState(false);
  const [autoFallback, setAutoFallback] = useState(true);
  const [ollamaUrl, setOllamaUrl] = useState('http://127.0.0.1:11434');
  const [ollamaModel, setOllamaModel] = useState('qwen2.5vl');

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
  const [presetApplied, setPresetApplied] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const knownModels = settings?.available_gemini_models || FALLBACK_GEMINI_MODELS;
  const backupOrder =
    settings?.backup_gemini_models && settings.backup_gemini_models.length > 0
      ? settings.backup_gemini_models
      : ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'];

  useEffect(() => {
    if (!open || !settings) return;
    setAiMode(settings.ai_mode);
    const currentModel = settings.gemini_model || 'gemini-3.5-flash-lite';
    setGeminiModel(currentModel);
    setCustomGeminiModel(!knownModels.includes(currentModel));
    setAutoFallback(settings.auto_fallback_on_quota ?? true);
    setOllamaUrl(settings.ollama_url || 'http://127.0.0.1:11434');
    setOllamaModel(settings.ollama_model || 'qwen2.5vl');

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
    setPresetApplied(false);
    setTestResult(null);
    setError(null);
  }, [open, settings]);

  if (!open || !settings) return null;

  const ocrAvailable = settings.capabilities?.local_ocr_available ?? false;

  const applyQuotaSaverPreset = () => {
    setIntervalVal(5);
    setStabilityFrames(2);
    setCooldownSeconds(5);
    setMaxImageWidth(1024);
    setJpegQuality(75);
    setSimilarityThreshold(10);
    setCacheEnabled(true);
    setAutoFallback(true);
    setPresetApplied(true);
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave({
        ai_mode: aiMode,
        gemini_model: geminiModel.trim() || 'gemini-3.5-flash-lite',
        auto_fallback_on_quota: autoFallback,
        ollama_url: ollamaUrl.trim() || 'http://127.0.0.1:11434',
        ollama_model: ollamaModel.trim() || 'qwen2.5vl',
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
      const res = await api.testAI({
        ai_mode: aiMode,
        gemini_model: geminiModel.trim() || 'gemini-3.5-flash-lite',
        ollama_url: ollamaUrl.trim() || 'http://127.0.0.1:11434',
        ollama_model: ollamaModel.trim() || 'qwen2.5vl',
      });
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
            <p className="text-xs app-text-muted">Configure AI engine, model fallback, quota saving, and security</p>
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
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider app-text-secondary">AI Engine Mode</h3>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => {
                  setAiMode('gemini');
                  setTestResult(null);
                }}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition cursor-pointer ${
                  aiMode === 'gemini'
                    ? 'border-blue-500 bg-blue-500/15'
                    : 'app-border app-elevated hover:border-blue-500/35'
                }`}
              >
                <Sparkles className="mt-0.5 h-4.5 w-4.5 shrink-0 text-blue-400" />
                <div className="min-w-0">
                  <div className="font-semibold text-sm">Gemini AI</div>
                  <div className="mt-0.5 text-[11px] app-text-secondary">Fast cloud vision</div>
                  <div className={`mt-1 text-[11px] font-medium ${settings.gemini_key_configured ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {settings.gemini_key_configured ? 'Key configured' : 'Key missing'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAiMode('ollama');
                  setTestResult(null);
                }}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition cursor-pointer ${
                  aiMode === 'ollama'
                    ? 'border-emerald-500 bg-emerald-500/15'
                    : 'app-border app-elevated hover:border-emerald-500/35'
                }`}
              >
                <Cpu className="mt-0.5 h-4.5 w-4.5 shrink-0 text-emerald-400" />
                <div className="min-w-0">
                  <div className="font-semibold text-sm">Local Ollama</div>
                  <div className="mt-0.5 text-[11px] app-text-secondary">Unlimited, $0 offline AI</div>
                  <div className="mt-1 text-[11px] font-medium text-emerald-400">No API quota</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAiMode('mock');
                  setTestResult(null);
                }}
                className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition cursor-pointer ${
                  aiMode === 'mock'
                    ? 'border-amber-500 bg-amber-500/15'
                    : 'app-border app-elevated hover:border-amber-500/35'
                }`}
              >
                <FlaskConical className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-400" />
                <div className="min-w-0">
                  <div className="font-semibold text-sm">Mock Mode</div>
                  <div className="mt-0.5 text-[11px] app-text-secondary">Sample test fixtures</div>
                  <div className="mt-1 text-[11px] font-medium text-amber-400">Offline test</div>
                </div>
              </button>
            </div>

            {/* Gemini Model & Auto-Fallback */}
            {aiMode === 'gemini' && (
              <div className="space-y-3 rounded-xl border app-border app-elevated p-3.5">
                <div className={`grid gap-3 items-end ${customGeminiModel ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
                  <label className="space-y-1">
                    <span className="text-xs font-medium app-text-secondary">Primary Gemini Model</span>
                    <select
                      value={customGeminiModel ? '__custom__' : geminiModel}
                      onChange={(e) => {
                        if (e.target.value === '__custom__') {
                          setCustomGeminiModel(true);
                        } else {
                          setCustomGeminiModel(false);
                          setGeminiModel(e.target.value);
                        }
                        setTestResult(null);
                      }}
                      className="w-full rounded-xl border app-border bg-[var(--bg-surface)] px-3 py-2 text-sm"
                    >
                      {knownModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                          {m === 'gemini-3.5-flash-lite' ? ' (High quota)' : ''}
                        </option>
                      ))}
                      <option value="__custom__">Custom model ID...</option>
                    </select>
                  </label>

                  {customGeminiModel && (
                    <label className="space-y-1">
                      <span className="text-xs font-medium app-text-secondary">Custom Model ID</span>
                      <input
                        type="text"
                        value={geminiModel}
                        onChange={(e) => setGeminiModel(e.target.value)}
                        placeholder="e.g. gemini-3.5-flash-lite"
                        className="w-full rounded-xl border app-border bg-[var(--bg-surface)] px-3 py-2 text-sm"
                      />
                    </label>
                  )}
                </div>

                <label className="flex items-start justify-between gap-3 cursor-pointer">
                  <div>
                    <div className="text-xs font-medium">Auto-switch to backup Gemini model on 429 quota/rate limit</div>
                    <div className="text-[11px] app-text-muted">
                      Fallback order: {backupOrder.join(' → ')}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoFallback}
                    onChange={(e) => setAutoFallback(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-blue-500"
                  />
                </label>
              </div>
            )}

            {/* Local Ollama Options */}
            {aiMode === 'ollama' && (
              <div className="space-y-3 rounded-xl border border-emerald-500/25 app-elevated p-3.5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="text-xs font-medium app-text-secondary">Ollama Server URL</span>
                    <input
                      type="url"
                      value={ollamaUrl}
                      onChange={(e) => setOllamaUrl(e.target.value)}
                      placeholder="http://127.0.0.1:11434"
                      className="w-full rounded-xl border app-border bg-[var(--bg-surface)] px-3 py-2 text-sm font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-xs font-medium app-text-secondary">Local Vision Model</span>
                    <input
                      type="text"
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      placeholder="qwen2.5vl"
                      className="w-full rounded-xl border app-border bg-[var(--bg-surface)] px-3 py-2 text-sm font-mono"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="app-text-muted">Presets:</span>
                  {OLLAMA_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setOllamaModel(preset)}
                      className={`rounded-lg border px-2 py-0.5 font-mono cursor-pointer ${
                        ollamaModel === preset
                          ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                          : 'app-border app-text-secondary hover:border-emerald-500/35'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                  <span className="app-text-muted ml-1">
                    (Install Ollama &amp; run <code>ollama pull {ollamaModel || 'qwen2.5vl'}</code>)
                  </span>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={testing}
                onClick={handleTestAI}
                className="inline-flex items-center gap-1.5 rounded-xl border app-border app-elevated px-3 py-1.5 text-xs font-medium hover:border-blue-500/40 cursor-pointer"
              >
                {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 text-blue-400" />}
                Test selected AI connection
              </button>
              {testResult && (
                <span className={`text-xs ${testResult.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {testResult.message}
                </span>
              )}
            </div>
          </div>

          {/* Detection & Capture Parameters */}
          <div className="space-y-3 border-t app-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider app-text-secondary">
                Detection &amp; Quota Saving
              </h3>
              <button
                type="button"
                onClick={applyQuotaSaverPreset}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-500/35 bg-blue-500/12 px-3 py-1.5 text-xs font-medium text-blue-300 transition hover:bg-blue-500/20 cursor-pointer"
              >
                <Gauge className="h-3.5 w-3.5" />
                Apply Quota-Saver Preset
              </button>
            </div>
            {presetApplied && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                Quota-Saver defaults loaded (5s interval, 2 stability frames, 5s cooldown, 1024px width, 75% JPEG, frame + text caching). Click <strong>Save Settings</strong> to apply.
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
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
          </div>

          {/* Toggles */}
          <div className="space-y-2.5 border-t app-border pt-4">
            <label className="flex items-center justify-between gap-3 rounded-xl app-elevated p-3 cursor-pointer">
              <div>
                <div className="font-medium">Visual + Question Answer Cache (0-token repeats)</div>
                <div className="text-xs app-text-muted">
                  Reuses cached answers immediately when switching back to a previously answered screen or repeated question.
                </div>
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
                    : 'Not installed on this PC — automatically falls back to Vision.'}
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
