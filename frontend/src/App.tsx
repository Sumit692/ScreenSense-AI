import { Loader2 } from 'lucide-react';
import { PairingScreen } from './components/PairingScreen';
import { usePreferences } from './hooks/usePreferences';
import { useScreenSense } from './hooks/useScreenSense';
import { LaptopDashboard } from './pages/LaptopDashboard';
import { MobileDashboard } from './pages/MobileDashboard';

export default function App() {
  const state = useScreenSense();
  const isMobileRoute = window.location.pathname.startsWith('/mobile');
  const forceDark = state.auth.role === 'laptop' && !isMobileRoute;
  const prefs = usePreferences(forceDark);

  if (state.auth.loading) {
    return (
      <div className="ambient-bg flex min-h-screen items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-sm app-text-secondary">
          <Loader2 className="h-7 w-7 animate-spin text-blue-400" />
          Connecting to ScreenSense AI...
        </div>
      </div>
    );
  }

  if (!state.auth.authenticated) {
    return (
      <PairingScreen
        pendingApproval={state.auth.status === 'pending'}
        revokedMessage={state.sessionRevokedMessage}
        onPair={state.pairDevice}
        onLogout={state.auth.status === 'pending' ? state.logoutMobile : undefined}
      />
    );
  }

  const showMobileView = state.auth.role === 'mobile' || isMobileRoute;

  return (
    <>
      {showMobileView ? (
        <MobileDashboard state={state} prefs={prefs} />
      ) : (
        <LaptopDashboard state={state} />
      )}

      {state.toast && (
        <div
          className={`fixed bottom-16 sm:bottom-5 right-4 left-4 sm:left-auto z-50 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur-md ${
            state.toast.kind === 'error'
              ? 'border-rose-500/40 bg-rose-950/90 text-rose-200'
              : state.toast.kind === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-200'
                : 'border-blue-500/40 bg-slate-900/90 text-slate-100'
          }`}
        >
          {state.toast.text}
        </div>
      )}
    </>
  );
}
