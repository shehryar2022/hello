import React, { memo, useCallback, useEffect, useState } from 'react';
import {
  fetchBuddyCoinAdminOnline,
  reviewBuddyCoinFlagOnline,
  type BuddyCoinAdminInspection,
  type BuddyCoinFlagEntry,
  type BuddyCoinFlagStatus,
} from '../../firebase/api';
import { formatBuddyCoins } from '../../game/rules';
import { BuddyCoinIcon, RefreshCw, Search, ShieldAlert } from '../GameIcons';

interface BuddyCoinAdminModalProps {
  open: boolean;
  onClose: () => void;
  onToast: (text: string) => void;
}

const ADMIN_TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function formatAdminTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  try {
    return ADMIN_TIME_FORMATTER.format(new Date(ms));
  } catch {
    return '—';
  }
}

function statusLabel(status: BuddyCoinFlagStatus): string {
  switch (status) {
    case 'reviewed_cleared':
      return 'Cleared';
    case 'reviewed_monitoring':
      return 'Monitoring';
    case 'resolved':
      return 'Resolved';
    default:
      return 'Flagged for Review';
  }
}

function statusPillClass(status: BuddyCoinFlagStatus): string {
  switch (status) {
    case 'reviewed_cleared':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    case 'reviewed_monitoring':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
    case 'resolved':
      return 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30';
    default:
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
  }
}

function severityPillClass(severity: 'low' | 'medium' | 'high'): string {
  if (severity === 'high') {
    return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
  }
  if (severity === 'medium') {
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
  }
  return 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30';
}

export const BuddyCoinAdminModal: React.FC<BuddyCoinAdminModalProps> = memo(({
  open,
  onClose,
  onToast,
}) => {
  const [lookupInput, setLookupInput] = useState('');
  const [activeLookup, setActiveLookup] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flags, setFlags] = useState<BuddyCoinFlagEntry[]>([]);
  const [inspection, setInspection] = useState<BuddyCoinAdminInspection | null>(null);
  const [updatingFlagId, setUpdatingFlagId] = useState<string | null>(null);

  const loadAdminData = useCallback(async (lookupQuery?: string) => {
    setLoading(true);
    setError(null);
    const cleaned = (lookupQuery ?? '').trim();
    const res = await fetchBuddyCoinAdminOnline(cleaned || undefined);
    setLoading(false);
    if (!res.ok) {
      setError(res.error || 'Failed to load Buddy Coins monitor.');
      return;
    }
    setActiveLookup(cleaned);
    setFlags(Array.isArray(res.flags) ? res.flags : []);
    setInspection(res.playerInspection ?? null);
  }, []);

  useEffect(() => {
    if (!open) return;
    void loadAdminData('');
  }, [open, loadAdminData]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void loadAdminData(lookupInput);
  };

  const handleInspectUid = (uid: string) => {
    setLookupInput(uid);
    void loadAdminData(uid);
  };

  const handleReviewFlag = async (flagId: string, status: BuddyCoinFlagStatus) => {
    setUpdatingFlagId(flagId);
    const res = await reviewBuddyCoinFlagOnline({ flagId, status });
    setUpdatingFlagId(null);
    if (!res.ok || !res.flag) {
      onToast(res.error || 'Unable to update review status.');
      return;
    }
    const updatedFlag = res.flag;
    setFlags((prev) => prev.map((f) => (f.flagId === flagId ? updatedFlag : f)));
    setInspection((prev) =>
      prev
        ? {
            ...prev,
            flags: prev.flags.map((f) => (f.flagId === flagId ? updatedFlag : f)),
          }
        : null,
    );
    onToast(`Flag marked as ${statusLabel(status)}. No player balance was altered.`);
  };

  return (
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      aria-label="Buddy Coins & Anti-Cheat Monitor"
      onClick={onClose}
    >
      <div
        className="card settings-modal-card settings-wide max-h-[90vh] flex flex-col overflow-hidden"
        data-testid="buddy-coin-admin-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-hdr shrink-0">
          <span className="settings-hdr-ic" aria-hidden="true">
            <ShieldAlert size={18} color="#d97706" />
          </span>
          <h2>Buddy Coins &amp; Anti-Cheat Monitor</h2>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              className="btn sm"
              disabled={loading}
              onClick={() => void loadAdminData(activeLookup)}
              title="Refresh monitor"
            >
              <RefreshCw size={14} />
              <span>{loading ? 'Loading…' : 'Refresh'}</span>
            </button>
            <button type="button" className="btn sm ghost" onClick={onClose}>
              Close
            </button>
          </div>
        </div>

        <div className="overflow-y-auto pr-1 space-y-4">
          <div className="gxc text-xs leading-relaxed">
            <b>Evidence-Based Review Only:</b> Unusual balance jumps, duplicate reward claims, unauthorized client change attempts, and impossible earning rates are logged for investigation. Flagged entries do not auto-confirm cheating or reset player balances.
          </div>

          <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <input
                type="text"
                value={lookupInput}
                onChange={(e) => setLookupInput(e.target.value)}
                placeholder="Inspect player by UID or exact username…"
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-white/80 dark:bg-slate-900/70 px-3 py-2 text-sm outline-none focus:border-blue-500"
                data-testid="buddy-admin-lookup-input"
              />
            </div>
            <button
              type="submit"
              className="btn sm primary"
              disabled={loading || !lookupInput.trim()}
              data-testid="buddy-admin-inspect-btn"
            >
              <Search size={14} />
              <span>Inspect Player</span>
            </button>
            {activeLookup && (
              <button
                type="button"
                className="btn sm"
                disabled={loading}
                onClick={() => {
                  setLookupInput('');
                  void loadAdminData('');
                }}
              >
                Clear
              </button>
            )}
          </form>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {inspection && (
            <div className="gxc space-y-3" data-testid="buddy-admin-player-inspection">
              {!inspection.found ? (
                <p className="dim text-sm">No player found matching &ldquo;{activeLookup}&rdquo;.</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-sm">
                        {inspection.username || 'Unnamed Leader'}{' '}
                        {inspection.countryName ? (
                          <span className="dim font-normal">· {inspection.countryName}</span>
                        ) : null}
                      </div>
                      <div className="text-xs dim font-mono break-all">UID: {inspection.uid}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                        inspection.inSync
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                      }`}
                    >
                      {inspection.inSync ? 'Server Synced' : 'Doc Sync Mismatch'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="rounded-lg border border-black/10 dark:border-white/10 p-2 bg-white/50 dark:bg-slate-900/40">
                      <div className="dim">Authoritative</div>
                      <div className="font-bold text-sm flex items-center gap-1 mt-0.5">
                        <BuddyCoinIcon size={14} />
                        <span>{formatBuddyCoins(inspection.authoritativeBuddyCoins ?? 0)}</span>
                      </div>
                    </div>
                    <div className="rounded-lg border border-black/10 dark:border-white/10 p-2 bg-white/50 dark:bg-slate-900/40">
                      <div className="dim">Private Wallet</div>
                      <div className="font-bold text-sm mt-0.5">
                        {inspection.walletBuddyCoins === null || inspection.walletBuddyCoins === undefined
                          ? '—'
                          : formatBuddyCoins(inspection.walletBuddyCoins)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-black/10 dark:border-white/10 p-2 bg-white/50 dark:bg-slate-900/40">
                      <div className="dim">Public Profile</div>
                      <div className="font-bold text-sm mt-0.5">
                        {inspection.publicProfileBuddyCoins === null ||
                        inspection.publicProfileBuddyCoins === undefined
                          ? '—'
                          : formatBuddyCoins(inspection.publicProfileBuddyCoins)}
                      </div>
                    </div>
                    <div className="rounded-lg border border-black/10 dark:border-white/10 p-2 bg-white/50 dark:bg-slate-900/40">
                      <div className="dim">Cloud Save</div>
                      <div className="font-bold text-sm mt-0.5">
                        {inspection.saveBuddyCoins === null || inspection.saveBuddyCoins === undefined
                          ? '—'
                          : formatBuddyCoins(inspection.saveBuddyCoins)}
                      </div>
                    </div>
                  </div>

                  <div>
                    <div className="font-bold text-xs uppercase tracking-wide dim mb-1.5">
                      Transaction History ({inspection.transactions.length})
                    </div>
                    {inspection.transactions.length === 0 ? (
                      <p className="dim text-xs">No Buddy Coin transactions recorded yet for this player.</p>
                    ) : (
                      <div className="max-h-60 overflow-y-auto rounded-lg border border-black/10 dark:border-white/10 divide-y divide-black/10 dark:divide-white/10 bg-white/40 dark:bg-slate-950/30">
                        {inspection.transactions.map((tx) => {
                          const deltaSign = tx.signedDelta > 0 ? '+' : tx.signedDelta < 0 ? '-' : '';
                          const deltaColor =
                            tx.signedDelta > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : tx.signedDelta < 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'dim';
                          return (
                            <div
                              key={tx.txId}
                              className="px-2.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold truncate">
                                  {tx.sourceLabel || tx.source}
                                </div>
                                <div className="dim text-[11px] font-mono break-all">
                                  {formatAdminTime(tx.createdAtMs)} · {tx.txId}
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <div className={`font-bold ${deltaColor}`}>
                                  {deltaSign}
                                  {formatBuddyCoins(Math.abs(tx.signedDelta || tx.amount))}
                                </div>
                                <div className="dim text-[11px]">
                                  {formatBuddyCoins(tx.previousBalance)} →{' '}
                                  {formatBuddyCoins(tx.updatedBalance)}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="gxc space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <b className="text-sm">
                Recent Economy Flags ({flags.length})
              </b>
            </div>

            {flags.length === 0 ? (
              <p className="dim text-xs">
                No suspicious Buddy Coin activity flagged.
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {flags.map((flag) => {
                  const busy = updatingFlagId === flag.flagId;
                  return (
                    <div
                      key={flag.flagId}
                      className="rounded-xl border border-black/10 dark:border-white/10 p-2.5 bg-white/50 dark:bg-slate-900/40 space-y-1.5 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-bold uppercase ${severityPillClass(flag.severity)}`}
                        >
                          {flag.severity}
                        </span>
                        <span className="font-mono font-semibold text-[11px]">{flag.code}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ml-auto ${statusPillClass(flag.status)}`}
                        >
                          {statusLabel(flag.status)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <b>{flag.username || 'Player'}</b>{' '}
                          <span className="dim font-mono">({flag.uid})</span>
                        </div>
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => handleInspectUid(flag.uid)}
                        >
                          Inspect
                        </button>
                      </div>

                      <div>{flag.reason}</div>
                      <div className="dim text-[11px]">
                        Flagged: {formatAdminTime(flag.createdAtMs)}
                        {flag.reviewedByEmail ? ` · Reviewed by ${flag.reviewedByEmail}` : ''}
                      </div>

                      {flag.evidence && Object.keys(flag.evidence).length > 0 && (
                        <details className="text-[11px]">
                          <summary className="cursor-pointer dim">View Evidence</summary>
                          <pre className="mt-1 p-2 rounded bg-black/5 dark:bg-black/30 overflow-x-auto text-[10px]">
                            {JSON.stringify(flag.evidence, null, 2)}
                          </pre>
                        </details>
                      )}

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <button
                          type="button"
                          className="btn sm"
                          disabled={busy || flag.status === 'reviewed_cleared'}
                          onClick={() => void handleReviewFlag(flag.flagId, 'reviewed_cleared')}
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          className="btn sm"
                          disabled={busy || flag.status === 'reviewed_monitoring'}
                          onClick={() => void handleReviewFlag(flag.flagId, 'reviewed_monitoring')}
                        >
                          Monitor
                        </button>
                        <button
                          type="button"
                          className="btn sm primary"
                          disabled={busy || flag.status === 'resolved'}
                          onClick={() => void handleReviewFlag(flag.flagId, 'resolved')}
                        >
                          Resolve
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});
