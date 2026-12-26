import React, { useEffect } from 'react';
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
  MessageSquare,
  ReceiptText,
  Settings,
  Smartphone,
  Sparkles,
  Store,
  Trophy,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { BE_ECONOMY_CONFIG, formatCompactCurrency } from './config';
import type { EmpireSectionId } from './types';
import type { EmpireGameController } from './useEmpireGame';
import { Crown3DIcon } from './components/EmpireIcons';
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

interface DesktopGameShellProps {
  game: EmpireGameController;
}

interface SidebarNavItem {
  id: EmpireSectionId;
  label: string;
  icon: React.ReactNode;
}

const SIDEBAR_ITEMS: SidebarNavItem[] = [
  { id: 'home', label: 'Home', icon: <Home size={16} /> },
  { id: 'wallet', label: 'Wallet', icon: <Wallet size={16} /> },
  { id: 'exchange', label: 'Currency Exchange', icon: <ArrowRightLeft size={16} /> },
  { id: 'businesses', label: 'Business', icon: <Briefcase size={16} /> },
  { id: 'properties', label: 'Properties', icon: <House size={16} /> },
  { id: 'bank', label: 'Bank', icon: <Landmark size={16} /> },
  { id: 'stocks', label: 'Stock Market', icon: <LineChart size={16} /> },
  { id: 'crypto', label: 'Crypto Market', icon: <Bitcoin size={16} /> },
  { id: 'dealership', label: 'Dealership', icon: <Store size={16} /> },
  { id: 'garage', label: 'Garage', icon: <Car size={16} /> },
  { id: 'phone', label: 'Phone & SIM', icon: <Smartphone size={16} /> },
  { id: 'purchase_history', label: 'Purchase History', icon: <ReceiptText size={16} /> },
  { id: 'documents', label: 'Documents', icon: <FileText size={16} /> },
  { id: 'leaderboard', label: 'Leaderboard', icon: <Trophy size={16} /> },
  { id: 'profile', label: 'Profile', icon: <UserCheck size={16} /> },
  { id: 'notifications', label: 'Notifications', icon: <Bell size={16} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={16} /> },
  { id: 'whats_new', label: "What's New", icon: <Sparkles size={16} /> },
  { id: 'support', label: 'Support & Reports', icon: <HelpCircle size={16} /> },
];

const KEY_MAP: Record<string, EmpireSectionId> = {
  '1': 'home',
  w: 'wallet',
  W: 'wallet',
  e: 'exchange',
  E: 'exchange',
  '2': 'businesses',
  '3': 'properties',
  '4': 'bank',
  '5': 'stocks',
  '6': 'crypto',
  '7': 'dealership',
  g: 'garage',
  G: 'garage',
  '8': 'phone',
  h: 'purchase_history',
  H: 'purchase_history',
  d: 'documents',
  D: 'documents',
  '9': 'leaderboard',
  f: 'profile',
  F: 'profile',
  n: 'notifications',
  N: 'notifications',
  '0': 'settings',
};

export const DesktopGameShell: React.FC<DesktopGameShellProps> = ({ game }) => {
  const state = game.state!;
  const unreadCount = game.summary.unreadNotifs;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const sec = KEY_MAP[e.key];
      if (sec) {
        e.preventDefault();
        game.setSection(sec);
        return;
      }
      if (e.key === 'p' || e.key === 'P') {
        e.preventDefault();
        game.setPhoneOpen((v) => !v);
        return;
      }
      if (e.key === 'Escape' && game.phoneOpen) {
        e.preventDefault();
        game.setPhoneOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [game.phoneOpen, game.setPhoneOpen, game.setSection]);

  const initials = state.username.slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen w-full be-navy-canvas text-[#f3f5f8] flex overflow-x-clip">
      {/* Persistent Sapphire Glass Sidebar */}
      <aside className="w-[244px] shrink-0 p-3 pr-0 sticky top-0 h-screen flex flex-col">
        <div className="be-glass rounded-3xl flex-1 flex flex-col overflow-hidden">
          {/* Crest Header */}
          <div className="px-4 pt-4 pb-3 border-b border-[#56a5ff]/20 flex flex-col items-center text-center shrink-0">
            <Crown3DIcon size={34} />
            <div className="font-[Outfit,sans-serif] text-[15px] font-extrabold tracking-wide text-white mt-1 leading-tight">
              BUSINESS EMPIRE
            </div>
            <div className="text-[10px] font-semibold tracking-[0.22em] text-[#f5b741] uppercase mt-0.5">
              — BY DOWNFALL —
            </div>
          </div>

          {/* 19 Authoritative Sections */}
          <nav
            className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-1"
            aria-label="Desktop navigation"
          >
            {SIDEBAR_ITEMS.map((item) => {
              const active = game.section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => game.setSection(item.id)}
                  className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2 text-[13px] font-medium transition ${
                    active
                      ? 'be-glass-active text-white'
                      : 'text-[#b8cef0] border border-transparent hover:bg-[#142d66]/45 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className={active ? 'text-[#f5b741]' : 'text-[#8baad8]'}>{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'notifications' && unreadCount > 0 && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#f5b741] text-[#090b10] text-[10px] font-bold flex items-center justify-center">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Footer Version Card + Quick Phone Overlay Toggle */}
          <div className="p-2.5 border-t border-[#56a5ff]/20 space-y-2 shrink-0">
            <button
              type="button"
              onClick={() => game.setPhoneOpen((v) => !v)}
              className="w-full h-9 px-3 rounded-xl bg-[#0b1b3e]/90 border border-[#56a5ff]/30 hover:border-[#f5b741]/60 text-xs font-semibold text-[#dce9ff] flex items-center justify-between transition"
            >
              <span className="inline-flex items-center gap-2">
                <Smartphone size={14} className="text-[#f5b741]" />
                <span>{game.phoneOpen ? 'Hide Phone Dock' : 'Downfall Phone'}</span>
              </span>
              <kbd className="font-mono text-[10px] text-[#8baad8]">P</kbd>
            </button>

            <button
              type="button"
              onClick={() => game.setSection('whats_new')}
              className="w-full px-3 py-2 rounded-xl bg-[#071430]/85 border border-[#56a5ff]/20 flex items-center gap-2.5 text-left hover:border-[#56a5ff]/45 transition"
            >
              <span
                className={`w-3.5 h-3.5 rounded-full shrink-0 ${
                  game.isOnline
                    ? 'bg-[#22c55e] shadow-[0_0_8px_rgba(34,197,94,0.8)]'
                    : 'bg-[#94a3b8]'
                }`}
              />
              <div className="min-w-0 leading-tight">
                <div className="text-[11px] font-semibold text-white">Game Version</div>
                <div className="text-[10px] font-mono text-[#8baad8]">
                  v{BE_ECONOMY_CONFIG.GAME_VERSION}
                </div>
              </div>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Player & Currencies Header */}
        <header className="sticky top-0 z-30 px-6 pt-3 pb-2 shrink-0">
          <div className="be-glass rounded-2xl px-4 py-2.5 flex items-center justify-between gap-4">
            {/* Left: Player Capsule */}
            <button
              type="button"
              onClick={() => game.setSection('profile')}
              className="flex items-center gap-3 min-w-0 hover:opacity-90 transition text-left"
            >
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#2a6fff] to-[#0b2358] border-2 border-[#f5b741]/70 flex items-center justify-center font-bold text-xs text-white shrink-0 shadow-[0_4px_12px_rgba(37,99,235,0.45)]">
                {initials}
              </div>
              <div className="min-w-0 leading-tight">
                <div className="text-sm font-bold text-white truncate max-w-[160px]">
                  {state.username}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#9cb8e4]">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      game.isOnline ? 'bg-[#4ade80]' : 'bg-[#f87171]'
                    }`}
                  />
                  <span>{game.isOnline ? 'Online' : 'Offline'}</span>
                </div>
              </div>
            </button>

            {/* Center: Net Worth & Quick Wallet Access (All 3 currencies remain inside Wallet) */}
            <button
              type="button"
              onClick={() => game.setSection('wallet')}
              className="flex items-center gap-3.5 px-4 py-1.5 rounded-xl bg-[#071430]/80 border border-[#56a5ff]/25 hover:border-[#f5b741]/60 transition text-left"
            >
              <Wallet size={16} className="text-[#f5b741] shrink-0" />
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#8baad8]">Net Worth</div>
                <div className="font-mono tabular-nums text-[13px] font-bold text-[#4ade80]">
                  {formatCompactCurrency(game.summary.netWorth, 'whiteCash')}
                </div>
              </div>
              <span className="text-[11px] font-semibold text-[#dce9ff] pl-2 border-l border-[#56a5ff]/20">
                Open Wallet
              </span>
            </button>

            {/* Right: Working Utility Action Circles */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => game.setSection('phone')}
                aria-label="Open Phone and Messages"
                title="Phone & SIM"
                className={`relative w-10 h-10 rounded-full border flex items-center justify-center transition ${
                  game.section === 'phone'
                    ? 'bg-[#f5b741] text-[#090b10] border-[#f5b741]'
                    : 'bg-[#0b1c43]/90 border-[#56a5ff]/35 text-[#dce9ff] hover:border-[#f5b741]'
                }`}
              >
                <MessageSquare size={16} />
              </button>

              <button
                type="button"
                onClick={() => game.setSection('notifications')}
                aria-label="Open Notifications"
                title="Notifications"
                className={`relative w-10 h-10 rounded-full border flex items-center justify-center transition ${
                  game.section === 'notifications'
                    ? 'bg-[#f5b741] text-[#090b10] border-[#f5b741]'
                    : 'bg-[#0b1c43]/90 border-[#56a5ff]/35 text-[#dce9ff] hover:border-[#f5b741]'
                }`}
              >
                <Bell size={16} />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#ef4444] text-white text-[9px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => game.setSection('settings')}
                aria-label="Open Settings"
                title="Settings"
                className={`w-10 h-10 rounded-full border flex items-center justify-center transition ${
                  game.section === 'settings'
                    ? 'bg-[#f5b741] text-[#090b10] border-[#f5b741]'
                    : 'bg-[#0b1c43]/90 border-[#56a5ff]/35 text-[#dce9ff] hover:border-[#f5b741]'
                }`}
              >
                <Settings size={16} />
              </button>
            </div>
          </div>
        </header>

        {/* Active Dedicated Workspace View */}
        <main
          className={`flex-1 w-full max-w-[1440px] mx-auto px-6 ${
            state.compactMode ? 'py-3' : 'py-4 pb-8'
          }`}
        >
          {game.section === 'home' && <HomeView game={game} />}
          {game.section === 'wallet' && <WalletView game={game} />}
          {game.section === 'exchange' && <ExchangeShopView game={game} />}
          {game.section === 'businesses' && <BusinessesView game={game} />}
          {game.section === 'properties' && <PropertiesView game={game} />}
          {game.section === 'bank' && <BankView game={game} />}
          {game.section === 'stocks' && <MarketView game={game} mode="stock" />}
          {game.section === 'crypto' && <MarketView game={game} mode="crypto" />}
          {game.section === 'dealership' && <DealershipView game={game} />}
          {game.section === 'garage' && <GarageView game={game} />}
          {game.section === 'phone' && <PhoneAndSimView game={game} />}
          {game.section === 'purchase_history' && <PurchaseHistoryView game={game} />}
          {game.section === 'documents' && <DocumentsView game={game} />}
          {game.section === 'leaderboard' && <LeaderboardView game={game} />}
          {game.section === 'profile' && <ProfileView game={game} />}
          {game.section === 'notifications' && <NotificationsView game={game} />}
          {game.section === 'settings' && <SettingsView game={game} />}
          {game.section === 'whats_new' && <WhatsNewView game={game} />}
          {game.section === 'support' && <SupportView game={game} />}
        </main>
      </div>

      {game.phoneOpen && (
        <InGamePhone
          game={game}
          mode="desktop"
          onClose={() => game.setPhoneOpen(false)}
          onJumpSection={(sec) => {
            game.setSection(sec);
          }}
        />
      )}

      <ToastBar
        toasts={game.toasts}
        onDismiss={game.dismissToast}
        offsetForPhone={game.phoneOpen}
      />
    </div>
  );
};
