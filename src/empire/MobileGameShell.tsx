import React, { useState } from 'react';
import {
  ArrowRightLeft,
  Bell,
  Bitcoin,
  Briefcase,
  Car,
  FileText,
  HelpCircle,
  Home,
  House,
  Landmark,
  LineChart,
  Menu,
  MessageSquare,
  ReceiptText,
  Settings,
  Smartphone,
  Sparkles,
  Store,
  Trophy,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { BE_ECONOMY_CONFIG, formatCompactCurrency } from './config';
import type { EmpireSectionId } from './types';
import type { EmpireGameController } from './useEmpireGame';
import { InGamePhone } from './components/InGamePhone';
import { ToastBar } from './components/ToastBar';
import {
  BusinessesView,
  ExchangeShopView,
  HomeView,
  WalletView,
} from './components/views/EmpireViews';
import {
  DealershipView,
  DocumentsView,
  GarageView,
  PropertiesView,
  PurchaseHistoryView,
} from './components/views/AssetViews';
import { MarketView } from './components/views/MarketViews';
import {
  BankView,
  LeaderboardView,
  NotificationsView,
  PhoneAndSimView,
  ProfileView,
  SettingsView,
  SupportView,
  WhatsNewView,
} from './components/views/SocialViews';

interface MobileGameShellProps {
  game: EmpireGameController;
}

const ALL_MOBILE_SECTIONS: Array<{
  id: EmpireSectionId;
  label: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  { id: 'home', label: 'Home', desc: 'Overview', icon: <Home size={18} /> },
  { id: 'wallet', label: 'Wallet', desc: 'Balances & ledger', icon: <Wallet size={18} /> },
  { id: 'exchange', label: 'Currency Exchange', desc: '100 BC = 25 WC', icon: <ArrowRightLeft size={18} /> },
  { id: 'businesses', label: 'Business', desc: '10 sectors', icon: <Briefcase size={18} /> },
  { id: 'properties', label: 'Properties', desc: 'NPC rentals', icon: <House size={18} /> },
  { id: 'bank', label: 'Bank', desc: '0.20%/hr interest', icon: <Landmark size={18} /> },
  { id: 'stocks', label: 'Stock Market', desc: 'Equities in WC', icon: <LineChart size={18} /> },
  { id: 'crypto', label: 'Crypto Market', desc: 'Tokens in BC', icon: <Bitcoin size={18} /> },
  { id: 'dealership', label: 'Dealership', desc: 'Vehicle store', icon: <Store size={18} /> },
  { id: 'garage', label: 'Garage', desc: 'Owned fleet', icon: <Car size={18} /> },
  { id: 'phone', label: 'Phone & SIM', desc: 'Messages & P2P', icon: <Smartphone size={18} /> },
  { id: 'purchase_history', label: 'Purchase History', desc: 'Checkouts & status', icon: <ReceiptText size={18} /> },
  { id: 'documents', label: 'Documents', desc: 'Official deeds', icon: <FileText size={18} /> },
  { id: 'leaderboard', label: 'Leaderboard', desc: 'Global standings', icon: <Trophy size={18} /> },
  { id: 'profile', label: 'Profile', desc: 'Portfolio & perks', icon: <UserCheck size={18} /> },
  { id: 'notifications', label: 'Notifications', desc: 'All game alerts', icon: <Bell size={18} /> },
  { id: 'settings', label: 'Settings', desc: 'Graphics & account', icon: <Settings size={18} /> },
  { id: 'whats_new', label: "What's New", desc: `v${BE_ECONOMY_CONFIG.GAME_VERSION}`, icon: <Sparkles size={18} /> },
  { id: 'support', label: 'Support & Reports', desc: 'Bug report & FAQ', icon: <HelpCircle size={18} /> },
];

export const MobileGameShell: React.FC<MobileGameShellProps> = ({ game }) => {
  const state = game.state!;
  const [moreOpen, setMoreOpen] = useState(false);

  const navigate = (next: EmpireSectionId) => {
    game.setSection(next);
    setMoreOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isMarkets = game.section === 'stocks' || game.section === 'crypto';
  const unreadCount = game.summary.unreadNotifs;
  const initials = state.username.slice(0, 2).toUpperCase();

  return (
    <div className="min-h-[100dvh] w-full be-navy-canvas text-[#f3f5f8] overflow-x-clip flex flex-col">
      {/* Compact Android Mobile Header */}
      <header className="sticky top-0 z-40 be-glass border-x-0 border-t-0 pt-[env(safe-area-inset-top)]">
        <div className="px-3.5 h-14 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('profile')}
            className="flex items-center gap-2.5 min-w-0 text-left"
          >
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#2a6fff] to-[#0b2358] border-2 border-[#f5b741]/70 flex items-center justify-center font-bold text-xs text-white shrink-0">
              {initials}
            </div>
            <div className="min-w-0 leading-tight">
              <div className="text-[13px] font-bold text-white truncate max-w-[130px]">
                {state.username}
              </div>
              <div className="flex items-center gap-1 text-[10px] text-[#9cb8e4]">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    game.isOnline ? 'bg-[#4ade80]' : 'bg-[#f87171]'
                  }`}
                />
                <span>{game.isOnline ? 'Online' : 'Offline'}</span>
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => navigate('wallet')}
              className="px-2.5 h-9 rounded-full bg-[#071534]/90 border border-[#56a5ff]/30 flex items-center gap-1.5 text-[11px] font-mono font-bold text-[#4ade80] active:scale-95 transition"
              title="Open Wallet"
            >
              <Wallet size={13} className="text-[#f5b741]" />
              <span>{formatCompactCurrency(game.summary.netWorth, 'whiteCash').replace(/^WC\s*/, '')}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('phone')}
              aria-label="Phone and Messages"
              className="w-9 h-9 rounded-full bg-[#0b1c43]/90 border border-[#56a5ff]/35 flex items-center justify-center text-[#dce9ff] active:scale-95 transition"
            >
              <MessageSquare size={15} />
            </button>
            <button
              type="button"
              onClick={() => navigate('notifications')}
              aria-label="Notifications"
              className="relative w-9 h-9 rounded-full bg-[#0b1c43]/90 border border-[#56a5ff]/35 flex items-center justify-center text-[#dce9ff] active:scale-95 transition"
            >
              <Bell size={15} />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#ef4444] text-white text-[9px] font-bold leading-[15px] text-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => navigate('settings')}
              aria-label="Settings"
              className="w-9 h-9 rounded-full bg-[#0b1c43]/90 border border-[#56a5ff]/35 flex items-center justify-center text-[#dce9ff] active:scale-95 transition"
            >
              <Settings size={15} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Mobile Workspace */}
      <main className="flex-1 w-full px-3.5 pt-3.5 pb-[calc(88px+env(safe-area-inset-bottom))] overflow-x-clip">
        {isMarkets && (
          <div className="mb-3.5 grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#071534]/90 border border-[#56a5ff]/25">
            <button
              type="button"
              onClick={() => navigate('stocks')}
              className={`min-h-[42px] rounded-xl text-xs font-bold transition ${
                game.section === 'stocks' ? 'be-gold-btn' : 'text-[#9cb8e4]'
              }`}
            >
              Stock Market
            </button>
            <button
              type="button"
              onClick={() => navigate('crypto')}
              className={`min-h-[42px] rounded-xl text-xs font-bold transition ${
                game.section === 'crypto' ? 'be-gold-btn' : 'text-[#9cb8e4]'
              }`}
            >
              Crypto Market
            </button>
          </div>
        )}

        {game.section === 'home' && <HomeView game={game} compact />}
        {game.section === 'wallet' && <WalletView game={game} compact />}
        {game.section === 'exchange' && <ExchangeShopView game={game} compact />}
        {game.section === 'businesses' && <BusinessesView game={game} compact />}
        {game.section === 'properties' && <PropertiesView game={game} compact />}
        {game.section === 'bank' && <BankView game={game} compact />}
        {game.section === 'stocks' && <MarketView game={game} mode="stock" />}
        {game.section === 'crypto' && <MarketView game={game} mode="crypto" />}
        {game.section === 'dealership' && <DealershipView game={game} compact />}
        {game.section === 'garage' && <GarageView game={game} compact />}
        {game.section === 'phone' && <PhoneAndSimView game={game} compact />}
        {game.section === 'purchase_history' && <PurchaseHistoryView game={game} compact />}
        {game.section === 'documents' && <DocumentsView game={game} compact />}
        {game.section === 'leaderboard' && <LeaderboardView game={game} compact />}
        {game.section === 'profile' && <ProfileView game={game} compact />}
        {game.section === 'notifications' && <NotificationsView game={game} compact />}
        {game.section === 'settings' && <SettingsView game={game} compact />}
        {game.section === 'whats_new' && <WhatsNewView game={game} compact />}
        {game.section === 'support' && <SupportView game={game} compact />}
      </main>

      {/* Thumb-Zone 5-Tab Bottom Navigation */}
      <nav
        aria-label="Primary mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 be-glass border-x-0 border-b-0 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-16 px-1">
          <button
            type="button"
            onClick={() => navigate('home')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-[11px] font-semibold transition ${
              game.section === 'home' ? 'text-[#f5b741]' : 'text-[#9cb8e4]'
            }`}
          >
            <Home size={19} />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('wallet')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-[11px] font-semibold transition ${
              game.section === 'wallet' ? 'text-[#f5b741]' : 'text-[#9cb8e4]'
            }`}
          >
            <Wallet size={19} />
            <span>Wallet</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('businesses')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-[11px] font-semibold transition ${
              game.section === 'businesses' ? 'text-[#f5b741]' : 'text-[#9cb8e4]'
            }`}
          >
            <Briefcase size={19} />
            <span>Business</span>
          </button>

          <button
            type="button"
            onClick={() => navigate(isMarkets ? game.section : 'stocks')}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-[11px] font-semibold transition ${
              isMarkets ? 'text-[#f5b741]' : 'text-[#9cb8e4]'
            }`}
          >
            <LineChart size={19} />
            <span>Market</span>
          </button>

          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] rounded-xl text-[11px] font-semibold transition ${
              moreOpen ||
              !['home', 'wallet', 'businesses', 'stocks', 'crypto'].includes(game.section)
                ? 'text-[#f5b741]'
                : 'text-[#9cb8e4]'
            }`}
          >
            <Menu size={19} />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Expandable Bottom Sheet for All 19 Sections */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-[60] bg-[#030816]/80 backdrop-blur-sm flex items-end"
          onClick={() => setMoreOpen(false)}
        >
          <div
            role="dialog"
            aria-label="All game sections"
            className="w-full max-h-[84dvh] overflow-y-auto be-glass border-x-0 border-b-0 rounded-t-3xl p-4 pb-[calc(24px+env(safe-area-inset-bottom))] space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-1">
              <div>
                <div className="text-sm font-bold text-white">All Game Sections</div>
                <div className="text-[11px] text-[#8baad8]">
                  Business Empire — v{BE_ECONOMY_CONFIG.GAME_VERSION}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close navigation drawer"
                className="w-10 h-10 rounded-xl bg-[#0d1f48] border border-[#56a5ff]/30 flex items-center justify-center text-[#dce9ff]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {ALL_MOBILE_SECTIONS.map((item) => {
                const active = game.section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`min-h-[60px] p-3 rounded-2xl border text-left flex items-start gap-2.5 transition active:scale-[0.98] ${
                      active ? 'be-glass-active text-white' : 'be-clay-card text-[#dce9ff]'
                    }`}
                  >
                    <span className={active ? 'text-[#f5b741] mt-0.5' : 'text-[#8baad8] mt-0.5'}>
                      {item.icon}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[12px] font-semibold truncate">{item.label}</span>
                      <span className="block text-[10px] text-[#8baad8] truncate">{item.desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {game.phoneOpen && (
        <InGamePhone
          game={game}
          mode="mobile"
          onClose={() => game.setPhoneOpen(false)}
          onJumpSection={navigate}
        />
      )}

      <ToastBar toasts={game.toasts} onDismiss={game.dismissToast} mobile />
    </div>
  );
};
