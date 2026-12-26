import React from 'react';
import { ShieldCheck, UserRound } from 'lucide-react';
import { HERO_IMAGE } from '../assetsMap';

interface LoginScreenProps {
  onGuestLogin: () => Promise<void>;
  onGoogleLogin: () => Promise<void>;
  busy: boolean;
  error: string | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onGuestLogin,
  onGoogleLogin,
  busy,
  error,
}) => {
  return (
    <div className="min-h-screen w-full be-navy-canvas text-[#f3f5f8] flex flex-col lg:grid lg:grid-cols-[1.25fr_1fr]">
      {/* Visual Hero Pane */}
      <div className="relative h-64 sm:h-72 lg:h-full w-full overflow-hidden bg-[#06112d] shrink-0">
        <img
          src={HERO_IMAGE}
          alt="Business Empire dark luxury skyline"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#040b1d] via-[#040b1d]/55 to-black/25 lg:bg-gradient-to-r lg:from-black/30 lg:via-[#040b1d]/50 lg:to-[#040b1d]" />
        <div className="relative z-10 h-full flex flex-col justify-between p-6 sm:p-10 lg:p-14">
          <div className="text-xs font-medium tracking-[0.18em] uppercase text-[#f5b741]">
            Downfall Interactive
          </div>
          <div className="max-w-xl">
            <h1 className="font-[Outfit,sans-serif] text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white [text-wrap:balance]">
              Business Empire — By Downfall
            </h1>
            <p className="mt-2 text-sm sm:text-base text-[#cbdcf5] max-w-md leading-relaxed">
              Operate ten commercial sectors, collect Black Cash or wait 24 hours for BE Currency, lease NPC properties, trade markets, and sign every acquisition on your terminal.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-[#9cb8e4]">
              <span>Black Cash</span>
              <span aria-hidden="true">·</span>
              <span>White Cash</span>
              <span aria-hidden="true">·</span>
              <span>BE Currency</span>
              <span aria-hidden="true">·</span>
              <span>100 BC = 25 WC (2% Tax)</span>
            </div>
          </div>
        </div>
      </div>

      {/* Authentication Pane */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <div className="w-full max-w-md be-glass rounded-3xl p-6 sm:p-8">
          <div className="text-xs font-medium tracking-[0.14em] uppercase text-[#f5b741] mb-2">
            By Downfall
          </div>
          <h2 className="font-[Outfit,sans-serif] text-2xl sm:text-3xl font-semibold text-white tracking-tight">
            Enter your empire
          </h2>
          <p className="mt-2 text-sm text-[#9cb8e4] leading-relaxed">
            Existing Google accounts keep their original Firebase UID with legacy CETY records safely archived read-only. Guest accounts link directly to Google later without reset.
          </p>

          {error && (
            <div
              role="alert"
              className="mt-5 p-3.5 rounded-xl bg-[#2a1518] border border-[#e05d5d]/35 text-sm text-[#f4b6b6]"
            >
              {error}
            </div>
          )}

          <div className="mt-7 space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void onGoogleLogin()}
              className="be-clay-btn w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#f3f5f8] text-[#090b10] font-semibold text-sm flex items-center justify-center gap-3 hover:bg-white transition disabled:opacity-60"
            >
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.8 6.1C12.3 13.6 17.7 9.5 24 9.5z" />
                <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
                <path fill="#FBBC05" d="M10.4 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.8-6.1z" />
                <path fill="#34A853" d="M24 48c6.2 0 11.4-2 15.2-5.5l-7.5-5.8c-2.1 1.4-4.7 2.3-7.7 2.3-6.3 0-11.7-4.1-13.6-9.8l-7.8 6.1C6.5 42.6 14.6 48 24 48z" />
              </svg>
              <span>{busy ? 'Connecting…' : 'Continue with Google'}</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void onGuestLogin()}
              className="be-gold-btn w-full min-h-[48px] px-5 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2.5 transition disabled:opacity-60"
            >
              <UserRound size={18} />
              <span>Play as Guest (Starts with BC 10,000)</span>
            </button>
          </div>

          <div className="mt-8 pt-6 border-t border-[#56a5ff]/20 space-y-2 text-xs text-[#8baad8]">
            <div className="flex items-start gap-2.5">
              <ShieldCheck size={15} className="text-[#d4a84f] shrink-0 mt-0.5" />
              <span>
                Guest UID progress saves immediately and links cleanly to Google in Settings without losing assets.
              </span>
            </div>
            <div className="pl-[23px] text-[#7c8798]">
              Exchange cap: BC 500,000/day · Base bank yield: 0.20%/hr simple
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
