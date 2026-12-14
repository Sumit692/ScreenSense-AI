import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  HelpCircle,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Wifi,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import type { NetworkInfo, PairedDevice, PairingInfo } from '../types';

interface ConnectionPanelProps {
  network: NetworkInfo | null;
  pairing: PairingInfo | null;
  devices: PairedDevice[];
  onRefreshNetwork: () => void;
  onRegenerateCode: () => void;
  onApproveDevice: (id: string) => void;
  onDisconnectDevice: (id: string) => void;
  onRevokeAll: () => void;
}

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function ConnectionPanel({
  network,
  pairing,
  devices,
  onRefreshNetwork,
  onRegenerateCode,
  onApproveDevice,
  onDisconnectDevice,
  onRevokeAll,
}: ConnectionPanelProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const copyText = async (text: string, setter: (v: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      window.setTimeout(() => setter(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setter(true);
        window.setTimeout(() => setter(false), 1800);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  return (
    <section className="app-surface rounded-2xl p-5 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-500/15 border border-blue-500/25 text-blue-400">
            <Wifi className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-base font-semibold">Mobile Connection</h2>
            <p className="text-xs app-text-muted">Same Wi-Fi or hotspot required</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRefreshNetwork}
          title="Refresh local IP and QR code"
          className="rounded-lg border app-border p-1.5 app-text-secondary transition hover:border-blue-500/40 hover:text-blue-400 cursor-pointer"
        >
          <RefreshCw className="h-4 w-4" />
        </button>
      </div>

      {/* Warning if only loopback detected */}
      {network && !network.lan_reachable && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-300">
          No private Wi-Fi IPv4 address detected (showing <code>127.0.0.1</code>). Connect this laptop to Wi-Fi or enable a mobile hotspot, then click Refresh.
        </div>
      )}

      {/* QR Code & IP Metadata */}
      <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
        <div className="shrink-0 flex h-[136px] w-[136px] items-center justify-center rounded-2xl bg-white p-2 shadow-md">
          {network?.qr_code_data_uri ? (
            <img
              src={network.qr_code_data_uri}
              alt="QR code for ScreenSense AI mobile access URL"
              className="h-full w-full object-contain"
            />
          ) : (
            <span className="text-xs text-slate-500">Loading QR...</span>
          )}
        </div>

        <div className="flex-1 space-y-2.5 min-w-0 text-center sm:text-left">
          <div>
            <div className="text-[11px] font-medium uppercase tracking-wider app-text-muted">
              Laptop Local IPv4
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold text-blue-400">
              {network?.local_ip || '—'}
              {network?.tls_enabled && (
                <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                  HTTPS
                </span>
              )}
            </div>
          </div>

          <p className="text-xs app-text-secondary leading-relaxed">
            Scan with your phone&apos;s normal camera app or open the link below, then enter the 6-digit pairing code.
          </p>
        </div>
      </div>

      {/* Full-Width Mobile Access URL (no truncation) */}
      <div>
        <div className="text-[11px] font-medium uppercase tracking-wider app-text-muted">
          Mobile Access URL
        </div>
        <div className="mt-1 flex items-center gap-2">
          <div className="flex-1 min-w-0 break-all rounded-xl border app-border app-elevated px-3 py-2 font-mono text-xs select-all">
            {network?.mobile_url || 'Detecting...'}
          </div>
          <button
            type="button"
            disabled={!network?.mobile_url}
            onClick={() => network?.mobile_url && copyText(network.mobile_url, setCopiedUrl)}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border app-border px-2.5 py-2 text-xs font-medium app-text-secondary transition hover:border-blue-500/40 hover:text-blue-400 cursor-pointer"
          >
            {copiedUrl ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedUrl ? 'Copied' : 'Copy'}
          </button>
        </div>
        {network && network.alternate_urls.length > 0 && (
          <p className="mt-1 text-[11px] app-text-muted break-all">
            Other interfaces: {network.alternate_urls.join(', ')}
          </p>
        )}
      </div>

      {/* Pairing Code */}
      <div className="rounded-xl border border-violet-500/25 bg-gradient-to-r from-blue-500/8 to-violet-500/10 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-violet-300">
            <KeyRound className="h-3.5 w-3.5" />
            Temporary Pairing Code
          </div>
          <span className="text-[11px] app-text-muted tabular-nums">
            Expires in {pairing ? formatCountdown(pairing.expires_in_seconds) : '—'}
          </span>
        </div>
        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="font-mono text-2xl font-bold tracking-[0.28em] text-slate-100 select-all">
            {pairing?.pairing_code || '------'}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!pairing?.pairing_code}
              onClick={() => pairing?.pairing_code && copyText(pairing.pairing_code, setCopiedCode)}
              className="rounded-lg border app-border px-2 py-1.5 text-xs app-text-secondary hover:text-blue-400 cursor-pointer"
              title="Copy pairing code"
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={onRegenerateCode}
              className="inline-flex items-center gap-1 rounded-lg border app-border px-2.5 py-1.5 text-xs font-medium app-text-secondary transition hover:border-violet-500/40 hover:text-violet-300 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              New Code
            </button>
          </div>
        </div>
      </div>

      {/* Connected / Paired Devices */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider app-text-secondary">
            <Smartphone className="h-3.5 w-3.5" />
            Paired Devices ({devices.length})
          </div>
          {devices.length > 0 && (
            <button
              type="button"
              onClick={onRevokeAll}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-rose-400 transition hover:bg-rose-500/15 cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Revoke all sessions
            </button>
          )}
        </div>

        {devices.length === 0 ? (
          <div className="rounded-xl border border-dashed app-border px-3 py-4 text-center text-xs app-text-muted">
            No mobile devices paired yet. Scan the QR code on your phone and enter the 6-digit code.
          </div>
        ) : (
          <ul className="space-y-2 max-h-48 overflow-y-auto pr-1">
            {devices.map((dev) => (
              <li
                key={dev.device_id}
                className="flex items-center justify-between gap-2 rounded-xl border app-border app-elevated px-3 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        dev.status === 'pending'
                          ? 'bg-amber-400'
                          : dev.connected
                            ? 'bg-emerald-400'
                            : 'bg-slate-500'
                      }`}
                    />
                    <span className="truncate text-sm font-medium">{dev.device_name}</span>
                    {dev.status === 'pending' && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                        PENDING
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] app-text-muted font-mono">
                    {dev.ip_address} · {dev.connected ? 'Live' : 'Offline'}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {dev.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => onApproveDevice(dev.device_id)}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 cursor-pointer"
                    >
                      Approve
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDisconnectDevice(dev.device_id)}
                    title="Disconnect device"
                    className="rounded-lg p-1.5 text-rose-400 transition hover:bg-rose-500/15 cursor-pointer"
                  >
                    <XCircle className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Troubleshooting Accordion */}
      <div className="border-t app-border pt-3">
        <button
          type="button"
          onClick={() => setShowHelp((v) => !v)}
          className="flex w-full items-center justify-between text-xs font-medium app-text-secondary hover:text-blue-400 cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <HelpCircle className="h-3.5 w-3.5" />
            Wi-Fi &amp; Windows Firewall troubleshooting
          </span>
          {showHelp ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showHelp && (
          <div className="mt-3 space-y-2.5">
            {(network?.troubleshooting || []).map((item) => (
              <div key={item.title} className="rounded-xl app-elevated p-3 text-xs">
                <div className="font-semibold text-slate-200">{item.title}</div>
                <p className="mt-1 app-text-secondary leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
