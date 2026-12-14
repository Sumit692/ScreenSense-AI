import { AlertCircle, Clock, Loader2, ShieldCheck, Smartphone } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../services/api';
import { BrandLogo } from './BrandLogo';

interface PairingScreenProps {
  pendingApproval: boolean;
  revokedMessage: string | null;
  onPair: (code: string, deviceName: string) => Promise<unknown>;
  onLogout?: () => void;
}

function guessDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return 'iPhone Browser';
  if (/iPad/i.test(ua)) return 'iPad Browser';
  if (/Android/i.test(ua)) return 'Android Phone';
  return 'Mobile Browser';
}

export function PairingScreen({ pendingApproval, revokedMessage, onPair, onLogout }: PairingScreenProps) {
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState(guessDeviceName);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) {
      setError('Enter the 6-digit pairing code shown on your laptop dashboard.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onPair(digits, deviceName.trim() || 'Mobile Device');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to reach the laptop server. Verify both devices share the same Wi-Fi network.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (pendingApproval) {
    return (
      <div className="ambient-bg flex min-h-screen items-center justify-center p-4">
        <div className="app-surface w-full max-w-md rounded-3xl p-6 text-center shadow-2xl shadow-slate-950/40">
          <div className="mb-5 flex justify-center">
            <BrandLogo />
          </div>
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-400">
            <Clock className="h-7 w-7" />
          </div>
          <h1 className="text-xl font-semibold">Waiting for Approval</h1>
          <p className="mt-2 text-sm app-text-secondary">
            Your device is paired with the valid code. Click <strong>Approve</strong> next to this device on your laptop dashboard to start receiving live answers.
          </p>
          <div className="mt-5 flex items-center justify-center gap-2 text-xs app-text-muted">
            <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
            Checking approval status automatically...
          </div>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="mt-6 w-full rounded-xl border app-border py-2.5 text-sm font-medium app-text-secondary hover:border-slate-500 cursor-pointer"
            >
              Cancel &amp; Disconnect
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="ambient-bg flex min-h-screen items-center justify-center p-4">
      <div className="app-surface w-full max-w-md rounded-3xl p-6 sm:p-8 shadow-2xl shadow-slate-950/40">
        <div className="mb-6 flex justify-center">
          <BrandLogo />
        </div>

        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-500/15 border border-blue-500/30 text-blue-400">
            <Smartphone className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">Pair Your Phone</h1>
          <p className="mt-1.5 text-sm app-text-secondary">
            Enter the 6-digit temporary code shown on your laptop&apos;s ScreenSense AI dashboard.
          </p>
        </div>

        {revokedMessage && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>{revokedMessage}</span>
          </div>
        )}

        {error && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="pairing-code" className="mb-1.5 block text-xs font-medium app-text-secondary">
              6-Digit Pairing Code
            </label>
            <input
              id="pairing-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-full rounded-xl border app-border app-elevated px-4 py-3.5 text-center font-mono text-2xl font-bold tracking-[0.4em] outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/25"
              required
            />
          </div>

          <div>
            <label htmlFor="device-name" className="mb-1.5 block text-xs font-medium app-text-secondary">
              Device Name (optional)
            </label>
            <input
              id="device-name"
              type="text"
              maxLength={60}
              placeholder="My Phone"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              className="w-full rounded-xl border app-border app-elevated px-3.5 py-2.5 text-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/25"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || code.length !== 6}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
            {submitting ? 'Pairing...' : 'Connect Device'}
          </button>
        </form>

        <p className="mt-5 text-center text-[11px] app-text-muted leading-relaxed">
          Use only on trusted private Wi-Fi or mobile hotspots. Screen content is never sent to your phone — only detected questions and generated answers.
        </p>
      </div>
    </div>
  );
}
