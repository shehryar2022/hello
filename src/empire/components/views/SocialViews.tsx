import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Award,
  Bell,
  BookOpen,
  CheckCheck,
  Copy,
  Globe,
  HelpCircle,
  Landmark,
  Link2,
  LogOut,
  MessageSquare,
  Music,
  Palette,
  Radio,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BANK_UPGRADE_TIERS,
  BE_ECONOMY_CONFIG,
  PREMIUM_THEMES,
  SIM_PACKAGES,
  WHATS_NEW_RELEASES,
  formatCurrency,
  formatDurationRemaining,
} from '../../config';
import { computeEmpireAchievements, getBankHourlyRate } from '../../engine';
import type { EmpireGameController } from '../../useEmpireGame';
import type {
  EconomyAdminOverrides,
  EmpireNotification,
  EmpireSectionId,
  ErrorReportEntry,
  LeaderboardEntry,
} from '../../types';

interface ViewProps {
  game: EmpireGameController;
  compact?: boolean;
}

/* ==================== F. BANK (PERSONAL WHITE CASH BANKING — SEPARATE FROM BANK BUSINESS) ==================== */
export const BankView: React.FC<ViewProps> = ({ game }) => {
  const { state, actions } = game;
  const [amountInput, setAmountInput] = useState('1000');
  const [historyTab, setHistoryTab] = useState<'deposits' | 'withdrawals' | 'interest'>('deposits');
  if (!state) return null;

  const rate = getBankHourlyRate(state.bank.upgradeLevel);
  const currentTier = BANK_UPGRADE_TIERS[state.bank.upgradeLevel] || BANK_UPGRADE_TIERS[0];
  const nextTier = BANK_UPGRADE_TIERS[state.bank.upgradeLevel + 1] || null;
  const amt = Math.max(0, Math.floor(Number(amountInput) || 0));

  const bankLogs = state.transactions.filter((t) =>
    historyTab === 'deposits'
      ? t.kind === 'bank_deposit'
      : historyTab === 'withdrawals'
        ? t.kind === 'bank_withdraw'
        : t.kind === 'bank_interest',
  );

  return (
    <div className="space-y-4">
      <div className="be-glass rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl be-clay-icon bg-[#1d63ff]/20 border border-[#56a5ff]/40 flex items-center justify-center text-[#78b9ff]">
              <Landmark size={24} />
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-[0.16em] text-[#f5b741] font-semibold">
                Personal Reserve Vault
              </div>
              <h2 className="font-[Outfit,sans-serif] text-xl font-bold text-white">
                Business Empire Bank
              </h2>
              <p className="text-xs text-[#9cb8e4]">
                {currentTier.label} · {(rate * 100).toFixed(2)}%/hr simple interest strictly on deposited principal
              </p>
            </div>
          </div>
          <div className="be-clay-card rounded-2xl px-4 py-2.5 text-right">
            <div className="text-[11px] text-[#8baad8]">Pocket White Cash</div>
            <div className="font-mono text-base font-bold text-[#4ade80]">
              {formatCurrency(state.whiteCash, 'whiteCash')}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="be-clay-card rounded-2xl p-4">
            <div className="text-xs text-[#8baad8]">Deposited Principal</div>
            <div className="font-mono text-xl font-bold text-white mt-1">
              {formatCurrency(state.bank.principalWhiteCash, 'whiteCash')}
            </div>
          </div>
          <div className="be-clay-card rounded-2xl p-4">
            <div className="text-xs text-[#8baad8]">Accrued Simple Interest</div>
            <div className="font-mono text-xl font-bold text-[#4ade80] mt-1">
              {formatCurrency(state.bank.accruedInterestWhiteCash, 'whiteCash')}
            </div>
          </div>
          <div className="be-clay-card rounded-2xl p-4">
            <div className="text-xs text-[#8baad8]">Lifetime Interest Paid</div>
            <div className="font-mono text-xl font-bold text-[#f5b741] mt-1">
              {formatCurrency(state.bank.lifetimeInterestWhiteCash, 'whiteCash')}
            </div>
          </div>
        </div>

        {/* Quick Preset Chips + Action Controls */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            {[500, 2500, 10000, 50000].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAmountInput(String(preset))}
                className="px-3 py-1.5 rounded-lg bg-[#0c1c3e]/80 border border-[#56a5ff]/25 text-[11px] font-mono text-[#cbe0ff] hover:border-[#f5b741]/60 transition"
              >
                WC {preset.toLocaleString()}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setAmountInput(String(Math.floor(state.whiteCash)))}
              className="px-3 py-1.5 rounded-lg bg-[#0c1c3e]/80 border border-[#56a5ff]/25 text-[11px] font-mono text-[#4ade80] hover:border-[#4ade80]/60 transition"
            >
              Max Pocket
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_auto_auto] gap-2.5 items-center">
            <input
              type="number"
              min={1}
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              aria-label="Bank transfer amount in White Cash"
              className="min-h-[46px] rounded-xl bg-[#07122b]/85 border border-[#56a5ff]/30 px-4 font-mono text-sm text-white focus:outline-none focus:border-[#f5b741]"
            />
            <button
              type="button"
              disabled={amt < 1}
              onClick={() => void actions.bankDeposit(amt)}
              className="be-clay-btn min-h-[46px] px-5 bg-[#22c55e] text-[#05120a] text-xs font-bold disabled:opacity-45"
            >
              Deposit WC
            </button>
            <button
              type="button"
              disabled={amt < 1 || state.bank.principalWhiteCash < amt}
              onClick={() => void actions.bankWithdraw(amt)}
              className="be-clay-btn min-h-[46px] px-5 bg-[#122652] border border-[#56a5ff]/35 text-white text-xs font-semibold disabled:opacity-45"
            >
              Withdraw
            </button>
            <button
              type="button"
              disabled={state.bank.accruedInterestWhiteCash <= 0}
              onClick={() => void actions.bankClaimInterest()}
              className="be-gold-btn min-h-[46px] px-5 text-xs font-bold disabled:opacity-45"
            >
              Claim Interest
            </button>
          </div>
        </div>

        {nextTier && (
          <div className="be-clay-card rounded-2xl p-4 border-[#f5b741]/35 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <div className="font-semibold text-white">
                Upgrade Vault Charter → {nextTier.label} ({(nextTier.hourlyRate * 100).toFixed(2)}%/hr)
              </div>
              <div className="text-[#9cb8e4] mt-0.5">{nextTier.description}</div>
            </div>
            <button
              type="button"
              onClick={() =>
                actions.requestPurchase({
                  action: 'bank_upgrade',
                  itemId: `bank_tier_${nextTier.level}`,
                  itemName: nextTier.label,
                  itemCategory: 'Banking Charter Upgrade',
                  itemDescription: nextTier.description,
                  currency: 'be',
                  amount: nextTier.beCost,
                  payload: {},
                })
              }
              className="be-gold-btn min-h-[42px] px-4 text-xs font-bold"
            >
              Upgrade ({formatCurrency(nextTier.beCost, 'be')})
            </button>
          </div>
        )}
      </div>

      {/* Bank Ledgers */}
      <div className="be-glass rounded-3xl p-5 space-y-3">
        <div className="flex flex-wrap gap-2">
          {(['deposits', 'withdrawals', 'interest'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setHistoryTab(t)}
              className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold capitalize transition ${
                historyTab === t
                  ? 'be-gold-btn'
                  : 'bg-[#0b1939]/75 border border-[#56a5ff]/20 text-[#9cb8e4]'
              }`}
            >
              {t} History
            </button>
          ))}
        </div>
        {bankLogs.length === 0 ? (
          <div className="text-xs text-[#8baad8] py-4 text-center">No {historyTab} entries yet.</div>
        ) : (
          <div className="space-y-2">
            {bankLogs.slice(0, 25).map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-3 rounded-xl bg-[#07132f]/75 border border-[#56a5ff]/15 px-3.5 py-2.5 text-xs"
              >
                <div>
                  <div className="text-[#dce9ff] font-medium">{entry.label}</div>
                  <div className="text-[11px] text-[#7a97c7]">
                    {new Date(entry.tsMs).toLocaleString()}
                  </div>
                </div>
                <span className="font-mono font-bold text-white shrink-0">
                  {formatCurrency(Math.abs(entry.amount), entry.currency)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/* ==================== K. PHONE & SIM (UNIFIED TELECOM, MESSAGES, CONTACTS & P2P TRANSFERS) ==================== */
export const PhoneAndSimView: React.FC<ViewProps> = ({ game }) => {
  const { state, summary, actions } = game;
  const [tab, setTab] = useState<'messages' | 'sim' | 'p2p'>('messages');
  const [targetUid, setTargetUid] = useState(state?.contacts[0]?.uid || '');
  const [msgDraft, setMsgDraft] = useState('');
  const [newContactUid, setNewContactUid] = useState('');
  const [newContactName, setNewContactName] = useState('');
  const [currency, setCurrency] = useState<'blackCash' | 'whiteCash'>('whiteCash');
  const [amount, setAmount] = useState('500');
  if (!state) return null;

  const p2pLogs = state.transactions.filter(
    (t) => t.kind === 'p2p_send' || t.kind === 'p2p_receive',
  );

  return (
    <div className="space-y-4">
      {/* Active SIM Header Card */}
      <div className="be-glass rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl be-clay-icon bg-[#f5b741]/15 border border-[#f5b741]/40 flex items-center justify-center text-[#f5b741]">
            <Radio size={22} />
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-[0.16em] text-[#f5b741] font-semibold">
              Downfall Telecom & SIM Network
            </div>
            <h2 className="font-[Outfit,sans-serif] text-xl font-bold text-white">
              {state.activeSim ? state.activeSim.name : 'No Active SIM Package'}
            </h2>
            <p className="text-xs text-[#9cb8e4]">
              {summary.simStatus.active
                ? `${formatDurationRemaining(summary.simStatus.remainingMs)} left · ${state.activeSim?.messagesRemaining} SMS · ${state.activeSim?.tradesRemaining} P2P transfers`
                : 'Activate a SIM plan to unlock direct player messages and P2P cash transfers.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'messages', label: 'Messages & Contacts', icon: <MessageSquare size={14} /> },
              { id: 'sim', label: 'SIM Plans', icon: <Smartphone size={14} /> },
              { id: 'p2p', label: 'P2P Transfers', icon: <Send size={14} /> },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                tab === item.id
                  ? 'be-gold-btn'
                  : 'bg-[#0b1939]/80 border border-[#56a5ff]/25 text-[#cbe0ff]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Tab 1: Direct Messages & Contacts */}
      {tab === 'messages' && (
        <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-4">
          {/* Messaging Feed */}
          <div className="be-glass rounded-3xl p-5 flex flex-col gap-3 min-h-[380px]">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-white flex items-center gap-2">
                <MessageSquare size={16} className="text-[#f5b741]" />
                <span>Direct Encrypted Chat</span>
              </div>
              <span className="font-mono text-[11px] text-[#8baad8]">
                {summary.simStatus.active
                  ? `${state.activeSim?.messagesRemaining} SMS remaining`
                  : 'SIM required'}
              </span>
            </div>

            <input
              type="text"
              value={targetUid}
              onChange={(e) => setTargetUid(e.target.value)}
              placeholder="Recipient Player UID (or tap Chat on a contact)"
              className="min-h-[42px] rounded-xl bg-[#07122b]/85 border border-[#56a5ff]/30 px-3.5 text-xs text-white focus:outline-none focus:border-[#f5b741]"
            />

            <div className="flex-1 max-h-[280px] overflow-y-auto space-y-2 rounded-2xl bg-[#061128]/70 border border-[#56a5ff]/15 p-3">
              {state.messages.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#7a97c7]">
                  No messages exchanged yet. Add a contact by UID to message other players.
                </div>
              ) : (
                state.messages.slice(0, 40).map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-2xl p-3 text-xs ${
                      m.fromUid === state.uid
                        ? 'bg-[#1946a8]/50 border border-[#56a5ff]/35 ml-8 text-white'
                        : 'bg-[#0b1b3e]/90 border border-white/10 mr-8 text-[#d8e6ff]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] text-[#8baad8] mb-0.5">
                      <span className="font-semibold text-[#f5b741]">{m.fromName}</span>
                      <span>{new Date(m.tsMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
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
                placeholder={summary.simStatus.canMessage ? 'Write encrypted message…' : 'Activate a SIM plan to send messages'}
                className="flex-1 min-h-[44px] rounded-xl bg-[#07122b]/85 border border-[#56a5ff]/30 px-3.5 text-xs text-white focus:outline-none focus:border-[#f5b741]"
              />
              <button
                type="button"
                disabled={!summary.simStatus.canMessage || !targetUid.trim() || !msgDraft.trim()}
                onClick={async () => {
                  const ok = await actions.sendDirectMessage(targetUid.trim(), msgDraft);
                  if (ok) setMsgDraft('');
                }}
                className="be-gold-btn min-h-[44px] px-4 text-xs font-bold flex items-center gap-1.5 disabled:opacity-45"
              >
                <Send size={14} />
                <span>Send</span>
              </button>
            </div>
          </div>

          {/* Contacts Directory */}
          <div className="be-glass rounded-3xl p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Users size={16} className="text-[#78b9ff]" />
              <span>Contacts Directory ({state.contacts.length})</span>
            </div>

            <div className="space-y-2">
              <input
                type="text"
                value={newContactName}
                onChange={(e) => setNewContactName(e.target.value)}
                placeholder="Contact display name"
                className="w-full min-h-[40px] rounded-xl bg-[#07122b]/85 border border-[#56a5ff]/25 px-3 text-xs text-white"
              />
              <input
                type="text"
                value={newContactUid}
                onChange={(e) => setNewContactUid(e.target.value)}
                placeholder="Player Firebase UID"
                className="w-full min-h-[40px] rounded-xl bg-[#07122b]/85 border border-[#56a5ff]/25 px-3 text-xs text-white font-mono"
              />
              <button
                type="button"
                disabled={!newContactUid.trim()}
                onClick={() => {
                  actions.addContact(newContactUid.trim(), newContactName.trim() || 'Partner');
                  setNewContactUid('');
                  setNewContactName('');
                }}
                className="be-gold-btn w-full min-h-[42px] text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-45"
              >
                <UserPlus size={14} />
                <span>Save Contact</span>
              </button>
            </div>

            <div className="space-y-2 max-h-[240px] overflow-y-auto">
              {state.contacts.length === 0 ? (
                <div className="text-xs text-[#7a97c7] text-center py-6">No saved contacts yet.</div>
              ) : (
                state.contacts.map((c) => {
                  const blocked = state.blockedUids.includes(c.uid);
                  return (
                    <div
                      key={c.uid}
                      className="be-clay-card rounded-2xl p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">{c.username}</div>
                        <div className="font-mono text-[10px] text-[#7a97c7] truncate">{c.uid}</div>
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setTargetUid(c.uid)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#1d63ff]/25 border border-[#56a5ff]/35 text-white font-medium"
                        >
                          Select
                        </button>
                        <button
                          type="button"
                          onClick={() => actions.toggleBlockContact(c.uid)}
                          className="px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/10 text-[#f5b741]"
                        >
                          {blocked ? 'Unblock' : 'Block'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: SIM Marketplace */}
      {tab === 'sim' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {SIM_PACKAGES.map((pkg) => (
            <div key={pkg.id} className="be-glass rounded-3xl p-5 flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="uppercase tracking-wider text-[#f5b741] font-bold">
                    {pkg.tier} SIM
                  </span>
                  <span className="font-mono text-[#9cb8e4]">{pkg.durationHours}h validity</span>
                </div>
                <div className="text-base font-bold text-white">{pkg.name}</div>
                <p className="text-xs text-[#9cb8e4] mt-1">{pkg.highlights}</p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-[#56a5ff]/20">
                <span className="font-mono text-sm font-bold text-white">
                  {formatCurrency(pkg.price, pkg.currency)}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    actions.requestPurchase({
                      action: 'sim_buy',
                      itemId: pkg.id,
                      itemName: pkg.name,
                      itemCategory: `Telecom · ${pkg.tier.toUpperCase()}`,
                      itemDescription: pkg.highlights,
                      currency: pkg.currency,
                      amount: pkg.price,
                      payload: { packageId: pkg.id },
                    })
                  }
                  className="be-gold-btn min-h-[40px] px-4 text-xs font-bold"
                >
                  Activate SIM
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tab 3: Direct P2P Cash Transfers + History */}
      {tab === 'p2p' && (
        <div className="space-y-4">
          <div className="be-glass rounded-3xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-base font-semibold text-white">
                <Send size={18} className="text-[#f5b741]" />
                <span>Direct Player-to-Player Cash Transfer</span>
              </div>
              <span className="font-mono text-xs text-[#8baad8]">
                {summary.simStatus.active
                  ? `${state.activeSim?.tradesRemaining} transfers remaining`
                  : 'Active SIM required'}
              </span>
            </div>
            <p className="text-xs text-[#9cb8e4]">
              Only direct Black Cash and White Cash transfers exist between players (no BE transfers or marketplace auctions). Failed transfers preserve your SIM quota.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                placeholder="Recipient UID"
                value={targetUid}
                onChange={(e) => setTargetUid(e.target.value)}
                className="min-h-[44px] rounded-xl bg-[#07122b]/85 border border-[#56a5ff]/30 px-3.5 text-xs text-white font-mono"
              />
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value === 'blackCash' ? 'blackCash' : 'whiteCash')}
                className="min-h-[44px] rounded-xl bg-[#07122b]/85 border border-[#56a5ff]/30 px-3 text-xs text-white"
              >
                <option value="whiteCash">White Cash</option>
                <option value="blackCash">Black Cash</option>
              </select>
              <input
                type="number"
                min={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="min-h-[44px] rounded-xl bg-[#07122b]/85 border border-[#56a5ff]/30 px-3.5 font-mono text-xs text-white"
              />
              <button
                type="button"
                disabled={!summary.simStatus.canTrade || !targetUid.trim()}
                onClick={() => void actions.sendP2pTransfer(targetUid.trim(), currency, Number(amount) || 0)}
                className="be-clay-btn min-h-[44px] px-4 bg-[#22c55e] text-[#05120a] text-xs font-bold disabled:opacity-45"
              >
                Send Cash Now
              </button>
            </div>
          </div>

          <div className="be-glass rounded-3xl p-5 space-y-3">
            <div className="text-sm font-semibold text-white">P2P Transfer History</div>
            {p2pLogs.length === 0 ? (
              <div className="text-xs text-[#7a97c7] py-4 text-center">
                No direct P2P cash transfers yet.
              </div>
            ) : (
              <div className="space-y-2">
                {p2pLogs.slice(0, 20).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-[#07132f]/75 border border-[#56a5ff]/15 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <div className="text-white font-medium">{entry.label}</div>
                      <div className="text-[11px] text-[#7a97c7]">
                        {new Date(entry.tsMs).toLocaleString()}
                      </div>
                    </div>
                    <span
                      className={`font-mono font-bold ${
                        entry.kind === 'p2p_receive' ? 'text-[#4ade80]' : 'text-[#f87171]'
                      }`}
                    >
                      {entry.kind === 'p2p_receive' ? '+' : '-'}
                      {formatCurrency(Math.abs(entry.amount), entry.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ==================== N. LEADERBOARD (NO LEVEL / NO XP / NO RANK SYSTEM) ==================== */
type LeaderboardCategory = 'netWorth' | 'businesses' | 'stocks' | 'crypto' | 'properties';

function getCategoryScore(row: LeaderboardEntry, cat: LeaderboardCategory): number {
  switch (cat) {
    case 'businesses':
      return row.businessCount || 0;
    case 'stocks':
      return row.stockValueWhiteCash || 0;
    case 'crypto':
      return row.cryptoValueBlackCash || 0;
    case 'properties':
      return row.propertyCount || 0;
    default:
      return row.netWorthWhiteCash || 0;
  }
}

export const LeaderboardView: React.FC<ViewProps> = ({ game }) => {
  const { leaderboard, lbLoading, actions } = game;
  const [cat, setCat] = useState<LeaderboardCategory>('netWorth');

  const sorted = useMemo(
    () => [...leaderboard].sort((a, b) => getCategoryScore(b, cat) - getCategoryScore(a, cat)),
    [leaderboard, cat],
  );

  return (
    <div className="space-y-4">
      <div className="be-glass rounded-3xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-[0.16em] text-[#f5b741] font-semibold">
            Public Valuation Index
          </div>
          <h2 className="font-[Outfit,sans-serif] text-xl font-bold text-white">
            Global Empire Standings
          </h2>
          <p className="text-xs text-[#9cb8e4]">
            Compare verified net worth, businesses, stock &amp; crypto holdings, and real estate — private cash &amp; deeds stay hidden.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void actions.refreshLeaderboard()}
          className="be-gold-btn min-h-[42px] px-4 text-xs font-bold flex items-center gap-1.5"
        >
          <RefreshCw size={14} className={lbLoading ? 'animate-spin' : ''} />
          <span>Refresh Standings</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'netWorth', label: 'Net Worth' },
            { id: 'businesses', label: 'Businesses' },
            { id: 'stocks', label: 'Stock Portfolio' },
            { id: 'crypto', label: 'Crypto Portfolio' },
            { id: 'properties', label: 'Properties' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCat(tab.id)}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition ${
              cat === tab.id
                ? 'be-gold-btn'
                : 'bg-[#0b1939]/80 border border-[#56a5ff]/25 text-[#cbe0ff]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="be-glass rounded-3xl p-4 sm:p-5 space-y-2.5">
        {sorted.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#9cb8e4]">
            <Trophy size={28} className="mx-auto text-[#f5b741] mb-2" />
            Sign in with Google or stay online to synchronize live global standings.
          </div>
        ) : (
          sorted.map((row, idx) => {
            let rightLabel = formatCurrency(row.netWorthWhiteCash, 'whiteCash');
            if (cat === 'businesses') rightLabel = `${row.businessCount} Businesses`;
            else if (cat === 'properties') rightLabel = `${row.propertyCount} Properties`;
            else if (cat === 'stocks') {
              rightLabel = formatCurrency(row.stockValueWhiteCash || 0, 'whiteCash');
            } else if (cat === 'crypto') {
              rightLabel = formatCurrency(row.cryptoValueBlackCash || 0, 'blackCash');
            }

            return (
              <div
                key={row.uid}
                className={`rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3 transition ${
                  row.isSelf
                    ? 'be-glass-active'
                    : 'bg-[#07132f]/70 border border-[#56a5ff]/20'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-[#0b1b3e] border border-[#56a5ff]/30 flex items-center justify-center font-mono text-xs font-bold text-[#f5b741] shrink-0">
                    #{idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {row.username} {row.isSelf ? '(You)' : ''}
                    </div>
                    <div className="text-[11px] text-[#8baad8]">
                      {row.businessCount} businesses · {row.propertyCount} properties
                      {typeof row.vehicleCount === 'number' ? ` · ${row.vehicleCount} vehicles` : ''}
                    </div>
                  </div>
                </div>
                <div className="font-mono text-sm font-bold text-[#4ade80] shrink-0">
                  {rightLabel}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

/* ==================== O. PROFILE (STRICTLY NO LEVEL / NO XP / NO RANK) ==================== */
export const ProfileView: React.FC<ViewProps> = ({ game }) => {
  const { state, nowMs, summary, isAnonymousOrGuest, notify } = game;
  if (!state) return null;
  const achievements = computeEmpireAchievements(state, nowMs);
  const completedCount = achievements.filter((a) => a.done).length;

  const copyUid = () => {
    try {
      void navigator.clipboard.writeText(state.uid);
      notify('Player UID copied.', 'success');
    } catch {
      notify('Copy unavailable on this browser.', 'info');
    }
  };

  return (
    <div className="space-y-4">
      <div className="be-glass rounded-3xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="text-[11px] uppercase tracking-[0.16em] text-[#f5b741] font-semibold">
            Operator Dossier
          </div>
          <h2 className="font-[Outfit,sans-serif] text-2xl font-bold text-white">
            {state.username}
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#8baad8]">
            <span className="font-mono">UID: {state.uid}</span>
            <button
              type="button"
              onClick={copyUid}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#0d1f48] border border-[#56a5ff]/30 text-[#cbe0ff] hover:text-white"
            >
              <Copy size={11} />
              <span>Copy</span>
            </button>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#22c55e]/15 text-[#4ade80]">
              <ShieldCheck size={12} />
              <span>{isAnonymousOrGuest ? 'Guest Session' : 'Google Linked'}</span>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs w-full lg:w-auto">
          <div className="be-clay-card rounded-2xl p-3.5">
            <div className="text-[#8baad8]">Net Worth</div>
            <div className="font-mono font-bold text-white mt-0.5">
              {formatCurrency(summary.netWorth, 'whiteCash')}
            </div>
          </div>
          <div className="be-clay-card rounded-2xl p-3.5">
            <div className="text-[#8baad8]">Businesses</div>
            <div className="font-mono font-bold text-[#f5b741] mt-0.5">
              {state.businesses.length}
            </div>
          </div>
          <div className="be-clay-card rounded-2xl p-3.5">
            <div className="text-[#8baad8]">Properties</div>
            <div className="font-mono font-bold text-[#4ade80] mt-0.5">
              {state.properties.length}
            </div>
          </div>
          <div className="be-clay-card rounded-2xl p-3.5">
            <div className="text-[#8baad8]">Fleet</div>
            <div className="font-mono font-bold text-white mt-0.5">
              {state.vehicles.length}
            </div>
          </div>
        </div>
      </div>

      {/* Achievements / Milestones */}
      <div className="be-glass rounded-3xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-base font-semibold text-white">
            <Award size={18} className="text-[#f5b741]" />
            <span>Empire Milestones</span>
          </div>
          <span className="font-mono text-xs text-[#9cb8e4]">
            {completedCount} / {achievements.length} Earned
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {achievements.map((a) => (
            <div
              key={a.id}
              className={`be-clay-card rounded-2xl p-4 border ${
                a.done ? 'border-[#22c55e]/45' : 'border-[#56a5ff]/20 opacity-80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-semibold text-white">{a.title}</div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-lg ${
                    a.done ? 'bg-[#22c55e]/20 text-[#4ade80]' : 'bg-[#0d1f48] text-[#8baad8]'
                  }`}
                >
                  {a.done ? 'EARNED' : 'IN PROGRESS'}
                </span>
              </div>
              <p className="text-xs text-[#9cb8e4] mt-1.5">{a.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ==================== P. NOTIFICATIONS (CATEGORIZED FULL ALERT CENTER) ==================== */
type NotifCat = 'all' | 'business' | 'payment' | 'bank' | 'market' | 'system';

function categorizeNotif(n: EmpireNotification): Exclude<NotifCat, 'all'> {
  if (n.app === 'businesses' || /business|sector|be cycle|profit/i.test(n.title)) return 'business';
  if (n.app === 'bank' || /bank|interest|deposit/i.test(n.title)) return 'bank';
  if (n.app === 'stocks' || n.app === 'crypto' || /stock|crypto|market/i.test(n.title)) return 'market';
  if (n.app === 'purchase_history' || /approved|declined|payment|upgrade|deed/i.test(n.title)) return 'payment';
  return 'system';
}

function notifTargetSection(n: EmpireNotification): EmpireSectionId | null {
  switch (n.app) {
    case 'wallet':
    case 'exchange':
    case 'businesses':
    case 'properties':
    case 'bank':
    case 'stocks':
    case 'crypto':
    case 'dealership':
    case 'garage':
    case 'purchase_history':
    case 'documents':
    case 'leaderboard':
    case 'profile':
    case 'settings':
    case 'whats_new':
    case 'support':
      return n.app;
    case 'messages':
    case 'contacts':
    case 'sim':
      return 'phone';
    default:
      return null;
  }
}

export const NotificationsView: React.FC<ViewProps> = ({ game }) => {
  const { state, summary, actions, setSection } = game;
  const [cat, setCat] = useState<NotifCat>('all');
  if (!state) return null;

  const filtered = useMemo(
    () =>
      state.notifications.filter((n) => (cat === 'all' ? true : categorizeNotif(n) === cat)),
    [state.notifications, cat],
  );

  return (
    <div className="space-y-4">
      <div className="be-glass rounded-3xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl be-clay-icon bg-[#f5b741]/15 border border-[#f5b741]/40 flex items-center justify-center text-[#f5b741]">
            <Bell size={20} />
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-[0.16em] text-[#f5b741] font-semibold">
              Alert Stream
            </div>
            <h2 className="font-[Outfit,sans-serif] text-xl font-bold text-white">
              Notifications ({summary.unreadNotifs} unread)
            </h2>
          </div>
        </div>
        <button
          type="button"
          onClick={actions.markNotificationsRead}
          disabled={summary.unreadNotifs === 0}
          className="be-gold-btn min-h-[40px] px-4 text-xs font-bold flex items-center gap-1.5 disabled:opacity-45"
        >
          <CheckCheck size={14} />
          <span>Mark All Read</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'all', label: 'All Alerts' },
            { id: 'business', label: 'Business' },
            { id: 'payment', label: 'Payment & Deeds' },
            { id: 'bank', label: 'Banking' },
            { id: 'market', label: 'Markets' },
            { id: 'system', label: 'System' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCat(tab.id)}
            className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition ${
              cat === tab.id
                ? 'be-gold-btn'
                : 'bg-[#0b1939]/80 border border-[#56a5ff]/25 text-[#cbe0ff]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="be-glass rounded-3xl p-4 sm:p-5 space-y-2.5">
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#8baad8]">
            No notifications in this category.
          </div>
        ) : (
          filtered.map((n) => {
            const target = notifTargetSection(n);
            return (
              <div
                key={n.id}
                className={`rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 border ${
                  n.read
                    ? 'bg-[#07132f]/60 border-[#56a5ff]/15'
                    : 'bg-[#0d2252]/85 border-[#f5b741]/45'
                }`}
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {!n.read && <span className="w-2 h-2 rounded-full bg-[#f5b741]" />}
                    <span className="text-sm font-semibold text-white">{n.title}</span>
                    <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-[#0c1d44] text-[#9cb8e4]">
                      {categorizeNotif(n)}
                    </span>
                  </div>
                  <p className="text-xs text-[#b8cef0]">{n.body}</p>
                  <div className="text-[11px] text-[#7a97c7]">
                    {new Date(n.tsMs).toLocaleString()}
                  </div>
                </div>
                {target && (
                  <button
                    type="button"
                    onClick={() => {
                      actions.markNotificationsRead();
                      setSection(target);
                    }}
                    className="min-h-[36px] px-3 rounded-xl bg-[#122a5e] border border-[#56a5ff]/35 text-xs font-semibold text-white inline-flex items-center gap-1 hover:border-[#f5b741]"
                  >
                    <span>Open</span>
                    <ArrowUpRight size={13} />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

/* ==================== Q. SETTINGS (GRAPHICS, SOUND, MUSIC, LANGUAGE, ACCOUNT, THEMES, LEGACY) ==================== */
const AdminEconomyPanel: React.FC<{ game: EmpireGameController }> = ({ game }) => {
  const { adminEconomy, actions } = game;
  const [draft, setDraft] = useState<EconomyAdminOverrides>(() => ({ ...adminEconomy.overrides }));
  const [note, setNote] = useState('');

  React.useEffect(() => {
    setDraft({ ...adminEconomy.overrides });
  }, [adminEconomy.overrides]);

  if (!adminEconomy.authorized) return null;

  const numField = (
    key: keyof Omit<
      EconomyAdminOverrides,
      'activeMarketEventLabel' | 'updatedAtMs' | 'updatedByEmail'
    >,
    label: string,
    step: number,
    min: number,
    max: number,
  ) => (
    <label className="be-clay-card rounded-2xl p-3.5 text-xs space-y-1.5 block">
      <div className="text-[#9cb8e4] font-medium">{label}</div>
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={Number(draft[key] ?? 0)}
        onChange={(e) =>
          setDraft((prev) => ({
            ...prev,
            [key]: Number(e.target.value),
          }))
        }
        className="w-full min-h-[38px] rounded-lg bg-[#050e24] border border-[#56a5ff]/30 px-3 font-mono text-white"
      />
    </label>
  );

  return (
    <div className="be-glass rounded-3xl p-5 sm:p-6 space-y-4 border border-[#f5b741]/45">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[11px] uppercase tracking-[0.16em] text-[#f5b741] font-semibold">
            Server-Verified Admin Console
          </div>
          <h3 className="text-base font-bold text-white">Live Economy Tuning Controls</h3>
        </div>
        <button
          type="button"
          onClick={() => void actions.loadAdminEconomy()}
          className="min-h-[36px] px-3 rounded-xl bg-[#0e2252] border border-[#56a5ff]/30 text-xs text-white"
        >
          Reload Config
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {numField('businessPriceMult', 'Business Price Multiplier (0.5 - 3.0)', 0.05, 0.5, 3)}
        {numField('businessRevenueMult', 'Business Revenue Multiplier (0.5 - 2.5)', 0.05, 0.5, 2.5)}
        {numField('businessExpenseMult', 'Business Expense Multiplier (0.5 - 2.5)', 0.05, 0.5, 2.5)}
        {numField('propertyPriceMult', 'Property Price Multiplier (0.5 - 3.0)', 0.05, 0.5, 3)}
        {numField('propertyRentMult', 'Property Rent Multiplier (0.5 - 2.5)', 0.05, 0.5, 2.5)}
        {numField('bankInterestBonusPct', 'Bank Interest Bonus (0 - 0.5)', 0.05, 0, 0.5)}
        {numField('stockVolatilityMult', 'Stock Volatility Multiplier (0.4 - 2.5)', 0.1, 0.4, 2.5)}
        {numField('cryptoVolatilityMult', 'Crypto Volatility Multiplier (0.4 - 2.5)', 0.1, 0.4, 2.5)}
        {numField('stockFeeRate', 'Stock Trading Fee Rate (0 - 0.05)', 0.001, 0, 0.05)}
        {numField('cryptoFeeRate', 'Crypto Trading Fee Rate (0 - 0.05)', 0.001, 0, 0.05)}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <input
          type="text"
          maxLength={64}
          placeholder="Optional global market event headline override"
          value={draft.activeMarketEventLabel || ''}
          onChange={(e) =>
            setDraft((prev) => ({
              ...prev,
              activeMarketEventLabel: e.target.value,
            }))
          }
          className="min-h-[42px] rounded-xl bg-[#050e24] border border-[#56a5ff]/30 px-3.5 text-white"
        />
        <input
          type="text"
          maxLength={140}
          placeholder="Audit log note (e.g., Holiday volatility rebalance)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="min-h-[42px] rounded-xl bg-[#050e24] border border-[#56a5ff]/30 px-3.5 text-white"
        />
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={adminEconomy.saving}
          onClick={() =>
            void actions.saveAdminEconomy(draft, note.trim() || 'Admin economy update')
          }
          className="be-gold-btn min-h-[42px] px-5 text-xs font-bold disabled:opacity-50"
        >
          {adminEconomy.saving ? 'Saving…' : 'Save Economy Config & Audit'}
        </button>
      </div>

      {adminEconomy.auditLogs.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-[#56a5ff]/20">
          <div className="text-xs font-semibold text-[#9cb8e4]">Recent Admin Audit Log</div>
          {adminEconomy.auditLogs.slice(0, 6).map((log) => (
            <div
              key={log.id}
              className="rounded-xl bg-[#07132f]/80 border border-[#56a5ff]/15 px-3 py-2 text-[11px] flex flex-wrap justify-between gap-2"
            >
              <span className="text-white">{log.summary}</span>
              <span className="font-mono text-[#8baad8]">
                {new Date(log.tsMs).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const SettingsView: React.FC<ViewProps> = ({ game }) => {
  const { state, isAnonymousOrGuest, authBusy, actions, linkGoogle, logout } = game;
  const [nameInput, setNameInput] = useState(state?.username || '');
  if (!state) return null;

  const lang = state.language || 'en';
  const musicOn = state.musicEnabled ?? false;
  const notifsOn = state.notificationsEnabled ?? true;
  const compactOn = state.compactMode ?? false;

  return (
    <div className="space-y-4">
      <div className="be-glass rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5 text-lg font-bold text-white">
          <Settings size={20} className="text-[#f5b741]" />
          <span>Account & System Preferences</span>
        </div>

        {/* Display Name */}
        <div className="flex flex-wrap gap-2.5 items-center">
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            maxLength={20}
            aria-label="Operator display name"
            className="flex-1 min-w-[200px] min-h-[44px] rounded-xl bg-[#07122b]/85 border border-[#56a5ff]/30 px-3.5 text-sm text-white"
          />
          <button
            type="button"
            onClick={() => actions.updateUsername(nameInput)}
            className="be-gold-btn min-h-[44px] px-5 text-xs font-bold"
          >
            Save Name
          </button>
        </div>

        {/* Preferences Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={actions.toggleReducedGlass}
            className="be-clay-card rounded-2xl p-4 text-left flex items-center justify-between gap-2"
          >
            <div>
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Smartphone size={14} className="text-[#f5b741]" />
                Graphics Quality (Android Lite)
              </div>
              <div className="text-[11px] text-[#9cb8e4] mt-0.5">
                {state.reducedGlassMode ? 'Performance Lite — zero blur' : 'Ultra Sapphire Glass Blur'}
              </div>
            </div>
            <span className="text-xs font-mono font-bold text-[#f5b741]">
              {state.reducedGlassMode ? 'LITE' : 'HIGH'}
            </span>
          </button>

          <button
            type="button"
            onClick={actions.toggleSound}
            className="be-clay-card rounded-2xl p-4 text-left flex items-center justify-between gap-2"
          >
            <div>
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                {state.soundEnabled ? (
                  <Volume2 size={14} className="text-[#4ade80]" />
                ) : (
                  <VolumeX size={14} className="text-[#f87171]" />
                )}
                Terminal & UI Sound
              </div>
              <div className="text-[11px] text-[#9cb8e4] mt-0.5">
                {state.soundEnabled ? 'NFC chimes & clicks enabled' : 'Muted'}
              </div>
            </div>
            <span className="text-xs font-mono font-bold text-[#f5b741]">
              {state.soundEnabled ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={actions.toggleMusic}
            className="be-clay-card rounded-2xl p-4 text-left flex items-center justify-between gap-2"
          >
            <div>
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Music size={14} className="text-[#78b9ff]" />
                Ambient Music
              </div>
              <div className="text-[11px] text-[#9cb8e4] mt-0.5">
                {musicOn ? 'Background atmosphere on' : 'Music off'}
              </div>
            </div>
            <span className="text-xs font-mono font-bold text-[#f5b741]">
              {musicOn ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={actions.toggleNotificationsPref}
            className="be-clay-card rounded-2xl p-4 text-left flex items-center justify-between gap-2"
          >
            <div>
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Bell size={14} className="text-[#f5b741]" />
                Alert Banners
              </div>
              <div className="text-[11px] text-[#9cb8e4] mt-0.5">
                {notifsOn ? 'Toast & notification feed active' : 'Quiet mode'}
              </div>
            </div>
            <span className="text-xs font-mono font-bold text-[#f5b741]">
              {notifsOn ? 'ON' : 'OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={actions.toggleCompactMode}
            className="be-clay-card rounded-2xl p-4 text-left flex items-center justify-between gap-2"
          >
            <div>
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Palette size={14} className="text-[#78b9ff]" />
                Interface Density
              </div>
              <div className="text-[11px] text-[#9cb8e4] mt-0.5">
                {compactOn ? 'Compact cards enabled' : 'Standard spacious layout'}
              </div>
            </div>
            <span className="text-xs font-mono font-bold text-[#f5b741]">
              {compactOn ? 'COMPACT' : 'NORMAL'}
            </span>
          </button>

          <div className="be-clay-card rounded-2xl p-4 flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                <Globe size={14} className="text-[#78b9ff]" />
                Language
              </div>
              <div className="text-[11px] text-[#9cb8e4] mt-0.5">Display locale</div>
            </div>
            <select
              value={lang}
              onChange={(e) =>
                actions.setLanguage(
                  e.target.value === 'ur' ? 'ur' : e.target.value === 'es' ? 'es' : 'en',
                )
              }
              aria-label="Select display language"
              className="rounded-lg bg-[#07122b] border border-[#56a5ff]/35 px-2.5 py-1.5 text-xs text-white"
            >
              <option value="en">English</option>
              <option value="ur">Urdu (Roman)</option>
              <option value="es">Español</option>
            </select>
          </div>
        </div>

        {/* Account Linking & Sign Out */}
        <div className="flex flex-wrap gap-2.5 pt-3 border-t border-[#56a5ff]/20">
          {isAnonymousOrGuest ? (
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void linkGoogle()}
              className="be-gold-btn min-h-[44px] px-4 text-xs font-bold flex items-center gap-2"
            >
              <Link2 size={15} />
              <span>Link Guest Account to Google (Keep UID)</span>
            </button>
          ) : (
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#22c55e]/15 border border-[#22c55e]/30 text-[#4ade80] text-xs font-semibold">
              <UserCheck size={15} />
              <span>Google Account Linked ({state.uid})</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => void logout()}
            className="be-clay-btn min-h-[44px] px-4 bg-[#2a1518] border border-[#e05d5d]/40 text-[#f87171] text-xs font-semibold flex items-center gap-2"
          >
            <LogOut size={15} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* BE Phone Themes */}
      <div className="be-glass rounded-3xl p-5 space-y-3">
        <div className="text-base font-semibold text-white">BE Phone Themes</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {PREMIUM_THEMES.map((thm) => {
            const owned = state.ownedThemes.includes(thm.id);
            const equipped = state.activeThemeId === thm.id;
            return (
              <div key={thm.id} className="be-clay-card rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span
                    className="w-5 h-5 rounded-full border border-white/30"
                    style={{ backgroundColor: thm.accent }}
                  />
                  <span className="font-mono text-xs font-semibold text-[#f5b741]">
                    {owned ? (equipped ? 'Active' : 'Owned') : formatCurrency(thm.beCost, 'be')}
                  </span>
                </div>
                <div className="text-xs font-semibold text-white">{thm.name}</div>
                <button
                  type="button"
                  disabled={equipped}
                  onClick={() => {
                    if (owned) {
                      void actions.equipOwnedTheme(thm.id, thm.name);
                    } else {
                      actions.requestPurchase({
                        action: 'theme_buy',
                        itemId: thm.id,
                        itemName: `${thm.name} Theme`,
                        itemCategory: 'Premium Customization',
                        itemDescription: thm.previewNote,
                        currency: 'be',
                        amount: thm.beCost,
                        payload: { themeId: thm.id },
                      });
                    }
                  }}
                  className={`w-full min-h-[38px] rounded-xl text-xs font-bold disabled:opacity-50 ${
                    equipped || !owned
                      ? 'be-gold-btn'
                      : 'bg-[#122652] border border-[#56a5ff]/30 text-white'
                  }`}
                >
                  {equipped ? 'Equipped' : owned ? 'Equip' : 'Unlock with BE'}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Admin-Only Server-Verified Economy Controls */}
      <AdminEconomyPanel game={game} />

      {/* Legacy CETY Read-Only Archive */}
      {state.legacyArchive?.hadLegacySave && (
        <div className="be-glass rounded-3xl p-5 space-y-2 border border-[#f5b741]/30">
          <div className="text-xs font-bold uppercase tracking-wider text-[#f5b741]">
            Legacy CETY Account Record (Read-Only Preservation)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-[#dce9ff]">
            <div>Country: {state.legacyArchive.legacyCountryName || 'N/A'}</div>
            <div>Legacy Cash: {state.legacyArchive.legacyCash?.toLocaleString() ?? 'N/A'}</div>
            <div>Legacy Gems: {state.legacyArchive.legacyGems?.toLocaleString() ?? 'N/A'}</div>
            <div>Legacy Level: {state.legacyArchive.legacyLevel ?? 'N/A'}</div>
          </div>
          <div className="text-[11px] text-[#8baad8]">
            Original Firebase UID and legacy documents remain safely preserved in `/players` and `/saves`.
          </div>
        </div>
      )}
    </div>
  );
};

/* ==================== R. WHAT'S NEW (DEDICATED RELEASE NOTES SCREEN) ==================== */
export const WhatsNewView: React.FC<ViewProps> = ({ game }) => {
  return (
    <div className="space-y-4">
      <div className="be-glass rounded-3xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl be-clay-icon bg-[#f5b741]/15 border border-[#f5b741]/40 flex items-center justify-center text-[#f5b741]">
            <Sparkles size={22} />
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-[0.16em] text-[#f5b741] font-semibold">
              Game Release Log
            </div>
            <h2 className="font-[Outfit,sans-serif] text-xl font-bold text-white">
              What&apos;s New in Business Empire — v{BE_ECONOMY_CONFIG.GAME_VERSION}
            </h2>
            <p className="text-xs text-[#9cb8e4]">
              Verified economy changes, seasonal updates, and mobile/desktop workspace upgrades.
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        {WHATS_NEW_RELEASES.map((release, index) => (
          <div
            key={release.version}
            className={`be-glass rounded-3xl p-5 sm:p-6 space-y-3 ${
              index === 0 ? 'border-[#f5b741]/45' : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="inline-block px-2.5 py-0.5 rounded-lg bg-[#f5b741]/20 border border-[#f5b741]/40 text-[#f5b741] font-mono text-[11px] font-bold">
                  v{release.version}
                </span>
                <h3 className="font-[Outfit,sans-serif] text-lg font-bold text-white mt-1.5">
                  {release.title}
                </h3>
              </div>
            </div>
            <ul className="space-y-2 text-xs sm:text-sm text-[#cbdcf5] list-disc pl-5">
              {release.notes.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => game.setSection('businesses')}
          className="be-gold-btn min-h-[44px] px-5 text-xs font-bold"
        >
          Explore 10 Business Sectors →
        </button>
      </div>
    </div>
  );
};

/* ==================== S. SUPPORT & REPORTS (ISSUE REPORTING + SUBMITTED LOGS + GAME GUIDE) ==================== */
export const SupportView: React.FC<ViewProps> = ({ game }) => {
  const { state, actions } = game;
  const [errCat, setErrCat] = useState<ErrorReportEntry['category']>('bug');
  const [errMsg, setErrMsg] = useState('');
  if (!state) return null;

  return (
    <div className="space-y-4">
      <div className="be-glass rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl be-clay-icon bg-[#f5b741]/15 border border-[#f5b741]/40 flex items-center justify-center text-[#f5b741]">
            <HelpCircle size={22} />
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-[0.16em] text-[#f5b741] font-semibold">
              Operator Support Desk
            </div>
            <h2 className="font-[Outfit,sans-serif] text-xl font-bold text-white">
              Support &amp; Error Reports
            </h2>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
            <AlertTriangle size={14} className="text-[#f5b741]" />
            <span>Submit an Issue Report</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr_auto] gap-2.5">
            <select
              value={errCat}
              onChange={(e) => setErrCat(e.target.value as ErrorReportEntry['category'])}
              className="min-h-[44px] rounded-xl bg-[#07122b]/85 border border-[#56a5ff]/30 px-3 text-xs text-white"
            >
              <option value="bug">Gameplay Bug</option>
              <option value="economy">Economy Balance</option>
              <option value="payment">Payment / Deed</option>
              <option value="ui">Mobile / Desktop UI</option>
              <option value="other">Other</option>
            </select>
            <input
              type="text"
              placeholder="Describe the bug, transaction issue, or layout problem..."
              value={errMsg}
              onChange={(e) => setErrMsg(e.target.value)}
              maxLength={300}
              className="min-h-[44px] rounded-xl bg-[#07122b]/85 border border-[#56a5ff]/30 px-3.5 text-xs text-white"
            />
            <button
              type="button"
              disabled={!errMsg.trim()}
              onClick={() => {
                void actions.submitErrorReport(errCat, errMsg, game.section);
                setErrMsg('');
              }}
              className="be-gold-btn min-h-[44px] px-5 text-xs font-bold disabled:opacity-45"
            >
              Submit Report
            </button>
          </div>
        </div>
      </div>

      {/* Economy Rules & Troubleshooting FAQ */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="be-glass rounded-3xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <BookOpen size={16} className="text-[#78b9ff]" />
            <span>Economy &amp; Checkout Reference</span>
          </div>
          <div className="space-y-2.5 text-xs text-[#b8cef0]">
            <div className="be-clay-card rounded-2xl p-3.5">
              <div className="font-semibold text-white">1. Exchange &amp; Currencies</div>
              <p className="mt-1">
                Businesses earn Black Cash (or BE after a 24h wait cycle). Convert Black Cash to White Cash strictly at Exchange (100 BC = 25 WC, 2% tax, BC 500,000 daily UTC limit).
              </p>
            </div>
            <div className="be-clay-card rounded-2xl p-3.5">
              <div className="font-semibold text-white">2. Purchase Flow &amp; Deeds</div>
              <p className="mt-1">
                Every asset purchase runs through Agreement → Fingerprint Hold → Tap-to-Pay NFC. Approved deeds are archived permanently in Purchase History &amp; Documents.
              </p>
            </div>
            <div className="be-clay-card rounded-2xl p-3.5">
              <div className="font-semibold text-white">3. Simple Interest &amp; P2P</div>
              <p className="mt-1">
                Bank interest is simple interest on deposited principal only. P2P transfers support White Cash and Black Cash only and require an active SIM card.
              </p>
            </div>
          </div>
        </div>

        {/* Submitted Reports Log */}
        <div className="be-glass rounded-3xl p-5 space-y-3">
          <div className="text-sm font-semibold text-white">
            Your Submitted Reports ({state.errorReports.length})
          </div>
          {state.errorReports.length === 0 ? (
            <div className="text-xs text-[#7a97c7] py-8 text-center">
              No issue reports logged on this account.
            </div>
          ) : (
            <div className="space-y-2 max-h-[300px] overflow-y-auto">
              {state.errorReports.map((rep) => {
                const status = rep.status || 'open';
                const statusLabel =
                  status === 'resolved'
                    ? 'Resolved'
                    : status === 'reviewing'
                      ? 'Under Review'
                      : 'Open';
                const statusClass =
                  status === 'resolved'
                    ? 'bg-[#0e2d25] text-[#4ade80] border-[#22c55e]/35'
                    : status === 'reviewing'
                      ? 'bg-[#2a230b] text-[#fdd766] border-[#f5b741]/35'
                      : 'bg-[#10244d] text-[#9dc0f5] border-[#56a5ff]/35';

                return (
                  <div
                    key={rep.id}
                    className="be-clay-card rounded-2xl p-3.5 text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="uppercase tracking-wider font-bold text-[#f5b741]">
                          {rep.category}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold ${statusClass}`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                      <span className="text-[11px] text-[#7a97c7]">
                        {new Date(rep.tsMs).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-[#dce9ff]">{rep.message}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
