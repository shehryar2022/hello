import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Bell,
  Bitcoin,
  Building2,
  Car,
  FileText,
  HelpCircle,
  Home,
  Landmark,
  LineChart,
  MessageSquare,
  ReceiptText,
  Send,
  Settings,
  Smartphone,
  Sparkles,
  Store,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { PREMIUM_THEMES, formatCompactCurrency, formatCurrency, formatDurationRemaining } from '../config';
import type { EmpireGameController } from '../useEmpireGame';
import type { EmpireSectionId, PhoneAppId } from '../types';

interface InGamePhoneProps {
  game: EmpireGameController;
  mode: 'mobile' | 'desktop';
  onClose: () => void;
  onJumpSection: (sec: EmpireSectionId) => void;
}

const APP_LIST: Array<{ id: PhoneAppId; label: string; icon: React.ReactNode }> = [
  { id: 'wallet', label: 'Wallet', icon: <Wallet size={19} /> },
  { id: 'exchange', label: 'Exchange', icon: <ArrowRightLeft size={19} /> },
  { id: 'bank', label: 'Bank', icon: <Landmark size={19} /> },
  { id: 'stocks', label: 'Stocks', icon: <LineChart size={19} /> },
  { id: 'crypto', label: 'Crypto', icon: <Bitcoin size={19} /> },
  { id: 'businesses', label: 'Business', icon: <Building2 size={19} /> },
  { id: 'properties', label: 'Properties', icon: <Home size={19} /> },
  { id: 'dealership', label: 'Dealership', icon: <Store size={19} /> },
  { id: 'garage', label: 'Garage', icon: <Car size={19} /> },
  { id: 'messages', label: 'Messages', icon: <MessageSquare size={19} /> },
  { id: 'contacts', label: 'Contacts', icon: <Users size={19} /> },
  { id: 'sim', label: 'SIM Plans', icon: <Smartphone size={19} /> },
  { id: 'purchase_history', label: 'Purchases', icon: <ReceiptText size={19} /> },
  { id: 'documents', label: 'Documents', icon: <FileText size={19} /> },
  { id: 'leaderboard', label: 'Standings', icon: <Trophy size={19} /> },
  { id: 'profile', label: 'Profile', icon: <UserCheck size={19} /> },
  { id: 'notifications', label: 'Alerts', icon: <Bell size={19} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={19} /> },
  { id: 'whats_new', label: "What's New", icon: <Sparkles size={19} /> },
  { id: 'support', label: 'Support', icon: <HelpCircle size={19} /> },
];

const SECTION_BRIDGE: Partial<Record<PhoneAppId, EmpireSectionId>> = {
  wallet: 'wallet',
  exchange: 'exchange',
  bank: 'bank',
  stocks: 'stocks',
  crypto: 'crypto',
  businesses: 'businesses',
  properties: 'properties',
  dealership: 'dealership',
  garage: 'garage',
  sim: 'phone',
  purchase_history: 'purchase_history',
  documents: 'documents',
  profile: 'profile',
  leaderboard: 'leaderboard',
  notifications: 'notifications',
  settings: 'settings',
  whats_new: 'whats_new',
  support: 'support',
};

export const InGamePhone: React.FC<InGamePhoneProps> = ({
  game,
  mode,
  onClose,
  onJumpSection,
}) => {
  const state = game.state!;
  const app = game.phoneApp;
  const setApp = game.setPhoneApp;
  const theme =
    PREMIUM_THEMES.find((t) => t.id === state.activeThemeId) || PREMIUM_THEMES[0];

  const [msgTargetUid, setMsgTargetUid] = useState(state.contacts[0]?.uid || '');
  const [msgDraft, setMsgDraft] = useState('');
  const [newContactUid, setNewContactUid] = useState('');
  const [newContactName, setNewContactName] = useState('');

  const handleOpenApp = (id: PhoneAppId) => {
    if (SECTION_BRIDGE[id] && mode === 'desktop') {
      onJumpSection(SECTION_BRIDGE[id]!);
      return;
    }
    if (id === 'notifications') {
      game.actions.markNotificationsRead();
    }
    setApp(id);
  };

  const simStatus = game.summary.simStatus;

  const content = (
    <div
      className="flex flex-col h-full text-[#f3f5f8] overflow-hidden"
      style={{ background: theme.surface }}
    >
      {/* Phone Status Header */}
      <div className="px-4 py-3 flex items-center justify-between border-b border-[#56a5ff]/25 bg-[#06122d]/85 shrink-0">
        <div className="flex items-center gap-2">
          {app !== 'home' ? (
            <button
              type="button"
              onClick={() => setApp('home')}
              aria-label="Back to phone home"
              className="w-8 h-8 rounded-lg bg-[#0d1f48] border border-[#56a5ff]/25 flex items-center justify-center hover:brightness-125"
            >
              <ArrowLeft size={16} />
            </button>
          ) : (
            <Smartphone size={16} style={{ color: theme.accent }} />
          )}
          <span className="text-sm font-semibold capitalize">
            {app === 'home' ? 'Downfall OS' : app.replace(/_/g, ' ')}
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="text-[11px] font-mono text-[#8baad8]">
            {simStatus.active ? `${state.activeSim?.tradesRemaining}T` : 'No SIM'}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close in-game phone"
            className="w-8 h-8 rounded-lg bg-[#0d1f48] border border-[#56a5ff]/25 flex items-center justify-center hover:brightness-125"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Phone Body */}
      <div className="flex-1 overflow-y-auto p-4">
        {app === 'home' && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-[#071534]/85 border border-[#56a5ff]/30 space-y-2">
              <div className="text-xs text-[#8baad8]">Quick Balances</div>
              <div className="font-mono tabular-nums text-lg font-semibold text-[#4ade80]">
                {formatCompactCurrency(state.whiteCash, 'whiteCash')}
              </div>
              <div className="flex justify-between text-xs font-mono tabular-nums">
                <span className="text-[#dce9ff]">
                  {formatCompactCurrency(state.blackCash, 'blackCash')}
                </span>
                <span style={{ color: theme.accent }}>
                  {formatCurrency(state.be, 'be')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {APP_LIST.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleOpenApp(item.id)}
                  className="be-clay-card min-h-[68px] p-2 rounded-2xl flex flex-col items-center justify-center gap-1.5 hover:brightness-110 active:scale-[0.97] transition"
                >
                  <span
                    style={{
                      color:
                        item.id === 'notifications' && game.summary.unreadNotifs > 0
                          ? theme.accent
                          : '#dce9ff',
                    }}
                  >
                    {item.icon}
                  </span>
                  <span className="text-[10px] font-medium text-[#cbdcf5] whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {app === 'wallet' && (
          <div className="space-y-3">
            <div className="p-4 rounded-xl bg-[#071534]/85 border border-[#56a5ff]/25 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-[#8baad8]">Black Cash</span>
                <span className="font-mono tabular-nums text-white">{formatCurrency(state.blackCash, 'blackCash')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8baad8]">White Cash</span>
                <span className="font-mono tabular-nums text-[#4ade80]">{formatCurrency(state.whiteCash, 'whiteCash')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#8baad8]">BE Currency</span>
                <span className="font-mono tabular-nums" style={{ color: theme.accent }}>
                  {formatCurrency(state.be, 'be')}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onJumpSection('exchange');
                onClose();
              }}
              className="be-gold-btn w-full min-h-[44px] rounded-xl font-bold text-xs"
            >
              Open Currency Exchange
            </button>
            <div className="text-xs font-medium text-[#8baad8] pt-2">Latest Activity</div>
            <div className="divide-y divide-white/[0.06]">
              {state.transactions.slice(0, 8).map((tx) => (
                <div key={tx.id} className="py-2 flex justify-between gap-2 text-xs">
                  <span className="text-[#cbdcf5] truncate">{tx.label}</span>
                  <span className="font-mono tabular-nums shrink-0 text-white">
                    {tx.amount >= 0 ? '+' : ''}
                    {formatCompactCurrency(tx.amount, tx.currency)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {app === 'messages' && (
          <div className="space-y-3 h-full flex flex-col">
            <div className="text-xs text-[#8baad8] font-mono">
              {simStatus.active
                ? `SIM Messages left: ${state.activeSim?.messagesRemaining}`
                : 'Active SIM required to send messages.'}
            </div>
            <input
              type="text"
              value={msgTargetUid}
              onChange={(e) => setMsgTargetUid(e.target.value)}
              placeholder="Recipient UID"
              className="min-h-[40px] px-3 rounded-xl bg-[#071534]/85 border border-[#56a5ff]/25 text-xs text-white"
            />
            <div className="flex-1 overflow-y-auto space-y-2 min-h-[160px] p-2 rounded-xl bg-[#061128]/70 border border-[#56a5ff]/20">
              {state.messages.length === 0 ? (
                <div className="text-xs text-[#7a97c7] text-center py-6">
                  No direct messages yet.
                </div>
              ) : (
                state.messages.slice(0, 30).map((m) => (
                  <div
                    key={m.id}
                    className={`p-2.5 rounded-xl text-xs ${
                      m.fromUid === state.uid
                        ? 'bg-[#1946a8]/45 ml-6 text-white'
                        : 'bg-[#0b1b3e]/90 mr-6 text-[#cbdcf5]'
                    }`}
                  >
                    <div className="font-medium text-[11px] opacity-75 mb-0.5">{m.fromName}</div>
                    <div>{m.text}</div>
                  </div>
                ))
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={msgDraft}
                onChange={(e) => setMsgDraft(e.target.value)}
                placeholder="Write a message…"
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#071534]/85 border border-[#56a5ff]/25 text-xs text-white"
              />
              <button
                type="button"
                disabled={!simStatus.active || !simStatus.canMessage || !msgTargetUid.trim()}
                onClick={async () => {
                  const ok = await game.actions.sendDirectMessage(msgTargetUid, msgDraft);
                  if (ok) setMsgDraft('');
                }}
                className="be-gold-btn min-h-[42px] px-3.5 rounded-xl font-bold disabled:opacity-40"
                aria-label="Send message"
              >
                <Send size={15} />
              </button>
            </div>
          </div>
        )}

        {app === 'contacts' && (
          <div className="space-y-4">
            <div className="space-y-2">
              <input
                type="text"
                value={newContactName}
                onChange={(e) => setNewContactName(e.target.value)}
                placeholder="Contact name"
                className="w-full min-h-[40px] px-3 rounded-xl bg-[#071534]/85 border border-[#56a5ff]/25 text-xs text-white"
              />
              <input
                type="text"
                value={newContactUid}
                onChange={(e) => setNewContactUid(e.target.value)}
                placeholder="Player Firebase UID"
                className="w-full min-h-[40px] px-3 rounded-xl bg-[#071534]/85 border border-[#56a5ff]/25 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => {
                  game.actions.addContact(newContactUid, newContactName);
                  setNewContactUid('');
                  setNewContactName('');
                }}
                className="be-gold-btn w-full min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <UserPlus size={14} /> Add Contact
              </button>
            </div>
            <div className="divide-y divide-white/[0.06]">
              {state.contacts.map((c) => {
                const blocked = state.blockedUids.includes(c.uid);
                return (
                  <div key={c.uid} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-white font-medium truncate">{c.username}</div>
                      <div className="text-[#7a97c7] font-mono truncate">{c.uid}</div>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setMsgTargetUid(c.uid);
                          setApp('messages');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#1d63ff]/30 text-white"
                      >
                        Chat
                      </button>
                      <button
                        type="button"
                        onClick={() => game.actions.toggleBlockContact(c.uid)}
                        className="px-2.5 py-1 rounded-lg bg-[#0d1f48] text-[#f5b741]"
                      >
                        {blocked ? 'Unblock' : 'Block'}
                      </button>
                    </div>
                  </div>
                );
              })}
              {state.contacts.length === 0 && (
                <div className="text-xs text-[#7a97c7] text-center py-4">No saved contacts yet.</div>
              )}
            </div>
          </div>
        )}

        {app === 'notifications' && (
          <div className="divide-y divide-white/[0.06]">
            {state.notifications.map((n) => (
              <div key={n.id} className="py-3 space-y-0.5">
                <div className="text-xs font-semibold text-white">{n.title}</div>
                <div className="text-xs text-[#9cb8e4]">{n.body}</div>
                <div className="text-[11px] text-[#7a97c7]">
                  {new Date(n.tsMs).toLocaleString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    month: 'short',
                    day: 'numeric',
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {!['home', 'wallet', 'messages', 'contacts', 'notifications'].includes(app) && (
          <div className="space-y-4 text-center py-8">
            <div className="text-sm text-[#cbdcf5] capitalize">
              Open <span className="font-semibold text-white">{app.replace(/_/g, ' ')}</span> in the main workspace?
            </div>
            {state.activeSim && app === 'sim' && (
              <div className="text-xs font-mono text-[#8baad8]">
                {state.activeSim.name} · {formatDurationRemaining(simStatus.remainingMs)}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                if (SECTION_BRIDGE[app]) onJumpSection(SECTION_BRIDGE[app]!);
                onClose();
              }}
              className="be-gold-btn min-h-[44px] px-5 rounded-xl font-bold text-xs capitalize"
            >
              Launch {app.replace(/_/g, ' ')}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (mode === 'mobile') {
    return (
      <div className="fixed inset-0 z-[80] be-navy-canvas flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
        {content}
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="In-game phone"
      className="fixed right-6 bottom-6 z-[70] w-[340px] h-[560px] rounded-[28px] border border-[#56a5ff]/40 shadow-[0_24px_80px_rgba(4,12,38,0.85)] overflow-hidden"
    >
      {content}
    </div>
  );
};
