interface BrandLogoProps {
  compact?: boolean;
}

export function BrandLogo({ compact = false }: BrandLogoProps) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500/20 to-violet-500/25 border border-blue-400/30 shadow-sm shadow-blue-500/15">
        <svg viewBox="0 0 32 32" className="h-5 w-5" fill="none" aria-hidden="true">
          <rect x="4" y="6" width="24" height="16" rx="3.5" stroke="url(#ss-grad)" strokeWidth="2.4" />
          <path d="M11 26h10" stroke="#93c5fd" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="16" cy="14" r="3.4" fill="url(#ss-grad)" />
          <defs>
            <linearGradient id="ss-grad" x1="4" y1="6" x2="28" y2="22" gradientUnits="userSpaceOnUse">
              <stop stopColor="#60a5fa" />
              <stop offset="1" stopColor="#a78bfa" />
            </linearGradient>
          </defs>
        </svg>
      </div>
      {!compact && (
        <div className="leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="text-base font-semibold tracking-tight">ScreenSense</span>
            <span className="rounded-md bg-gradient-to-r from-blue-500 to-violet-500 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
              AI
            </span>
          </div>
          <p className="text-[11px] app-text-secondary">Real-time screen assistant</p>
        </div>
      )}
    </div>
  );
}
