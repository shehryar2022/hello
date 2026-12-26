import React from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { DocumentViewerModal } from './components/DocumentViewerModal';
import { LoginScreen } from './components/LoginScreen';
import { PurchaseFlowModal } from './components/PurchaseFlowModal';
import { WhatsNewModal } from './components/WhatsNewModal';
import { DesktopGameShell } from './DesktopGameShell';
import { MobileGameShell } from './MobileGameShell';
import { useEmpireGame, useIsDesktop } from './useEmpireGame';

export const EmpireApp: React.FC = () => {
  const game = useEmpireGame();
  const isDesktop = useIsDesktop(960);

  if (!game.authReady) {
    return (
      <div className="min-h-[100dvh] w-full be-navy-canvas text-[#f3f5f8] flex flex-col items-center justify-center p-6">
        <div className="w-12 h-12 rounded-2xl be-clay-icon bg-[#f5b741]/15 border border-[#f5b741]/45 flex items-center justify-center text-sm font-bold text-[#f5b741] mb-4">
          BE
        </div>
        <div className="font-[Outfit,sans-serif] text-lg font-semibold tracking-tight text-white">
          Business Empire — By Downfall
        </div>
        <div className="text-xs text-[#8baad8] mt-1">Initializing account &amp; ledger…</div>
      </div>
    );
  }

  if (!game.state) {
    return (
      <LoginScreen
        onGuestLogin={game.loginGuest}
        onGoogleLogin={game.loginGoogle}
        busy={game.authBusy}
        error={game.authError}
      />
    );
  }

  return (
    <div className={game.state.reducedGlassMode ? 'be-lite' : ''}>
      {/* Offline / Reconnecting Banner */}
      {(!game.isOnline || game.reconnecting) && (
        <div
          role="status"
          className={`fixed top-2 left-1/2 -translate-x-1/2 z-[90] px-4 py-2 rounded-full text-xs font-semibold flex items-center gap-2 shadow-xl border ${
            !game.isOnline
              ? 'bg-[#2a1518] border-[#e05d5d]/45 text-[#f4b6b6]'
              : 'bg-[#12261c] border-[#22c55e]/45 text-[#4ade80]'
          }`}
        >
          {!game.isOnline ? (
            <>
              <WifiOff size={14} />
              <span>Offline Mode — Local saves active</span>
            </>
          ) : (
            <>
              <RefreshCw size={14} className="animate-spin" />
              <span>Reconnecting & synchronizing…</span>
            </>
          )}
        </div>
      )}

      {isDesktop ? <DesktopGameShell game={game} /> : <MobileGameShell game={game} />}

      {/* Universal Mandatory Checkout Flow (Purchase Agreement + Fingerprint Hold + Tap-to-Pay) */}
      <PurchaseFlowModal
        request={game.pendingPurchase}
        playerName={game.state.username}
        balances={{
          blackCash: game.state.blackCash,
          whiteCash: game.state.whiteCash,
          be: game.state.be,
        }}
        soundEnabled={game.state.soundEnabled}
        onExecute={game.executePendingPurchase}
        onRecordDeclined={game.recordDeclinedPurchase}
        onViewReceipt={(r) => game.setViewingReceipt(r)}
        onClose={() => game.setPendingPurchase(null)}
      />

      {/* Reopenable Digital Receipt / Official Ownership Deed Viewer */}
      <DocumentViewerModal
        receipt={game.viewingReceipt}
        onClose={() => game.setViewingReceipt(null)}
      />

      {/* What's New Launch Notes */}
      <WhatsNewModal
        open={game.whatsNewOpen}
        onClose={game.actions.markWhatsNewSeen}
      />
    </div>
  );
};

export default EmpireApp;
