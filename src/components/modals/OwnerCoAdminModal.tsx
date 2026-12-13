import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  fetchOwnerCoAdminAccountsOnline,
  type OwnerCoAdminAccount,
} from '../../firebase/api';
import { RefreshCw, Search, ShieldCheck, Users } from '../GameIcons';

interface OwnerCoAdminModalProps {
  open: boolean;
  onClose: () => void;
}

const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function formatDate(value: string | null): string {
  if (!value) return 'Never';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '—';
  try {
    return DATE_FORMATTER.format(date);
  } catch {
    return '—';
  }
}

function formatNumber(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat().format(value);
}

function providerLabel(providerIds: string[]): string {
  if (!providerIds.length) return 'Unknown';
  return providerIds.map((id) => {
    if (id === 'password') return 'Email / Password';
    if (id === 'google.com') return 'Google';
    if (id === 'phone') return 'Phone';
    return id;
  }).join(', ');
}

export const OwnerCoAdminModal: React.FC<OwnerCoAdminModalProps> = memo(({ open, onClose }) => {
  const [accounts, setAccounts] = useState<OwnerCoAdminAccount[]>([]);
  const [pageToken, setPageToken] = useState<string | null>(null);
  const [pageStack, setPageStack] = useState<Array<string | undefined>>([undefined]);
  const [pageIndex, setPageIndex] = useState(0);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const loadPage = useCallback(async (token?: string, nextIndex = 0) => {
    setLoading(true);
    setError(null);
    const result = await fetchOwnerCoAdminAccountsOnline(token);
    setLoading(false);
    if (!result.ok) {
      setError(result.error || 'Unable to load player accounts.');
      return;
    }
    setAccounts(result.accounts);
    setPageToken(result.nextPageToken || null);
    setPageIndex(nextIndex);
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setPageStack([undefined]);
    setPageIndex(0);
    setLoaded(false);
    void loadPage(undefined, 0);
  }, [open, loadPage]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filteredAccounts = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return accounts;
    return accounts.filter((account) => [
      account.username,
      account.email,
      account.uid,
      account.displayName,
      account.countryName,
      account.countryCode,
      ...account.providerIds,
    ].some((value) => String(value || '').toLowerCase().includes(term)));
  }, [accounts, search]);

  if (!open) return null;

  const handleNextPage = () => {
    if (!pageToken || loading) return;
    const nextStack = [...pageStack.slice(0, pageIndex + 1), pageToken];
    setPageStack(nextStack);
    void loadPage(pageToken, pageIndex + 1);
  };

  const handlePreviousPage = () => {
    if (pageIndex <= 0 || loading) return;
    const previousIndex = pageIndex - 1;
    void loadPage(pageStack[previousIndex], previousIndex);
  };

  return (
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      aria-label="Private Co-Admin Player Accounts"
      onClick={onClose}
    >
      <div
        className="card settings-modal-card settings-wide max-h-[90vh] flex flex-col overflow-hidden"
        data-testid="owner-coadmin-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="settings-hdr shrink-0">
          <span className="settings-hdr-ic" aria-hidden="true">
            <ShieldCheck size={18} color="#d97706" />
          </span>
          <div className="min-w-0">
            <h2>Private Co-Admin</h2>
            <div className="text-[10px] dim">Owner-only player account directory</div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              className="btn sm"
              disabled={loading}
              onClick={() => void loadPage(pageStack[pageIndex], pageIndex)}
              title="Refresh accounts"
            >
              <RefreshCw size={14} />
              <span>{loading ? 'Loading…' : 'Refresh'}</span>
            </button>
            <button type="button" className="btn sm ghost" onClick={onClose}>Close</button>
          </div>
        </div>

        <div className="overflow-y-auto pr-1 space-y-3">
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed">
            <b>Private account information.</b> This panel is available only to the verified owner Gmail configured on the production server. Firebase does not expose players' current passwords or password hashes; this panel never collects them.
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Users size={16} />
              Player accounts
              {loaded && <span className="dim text-xs font-normal">({accounts.length} on this page)</span>}
            </div>
            <div className="relative min-w-[220px] flex-1 max-w-[360px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 dim" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search username, email or UID…"
                className="w-full rounded-xl border border-black/15 dark:border-white/15 bg-white/80 dark:bg-slate-900/70 pl-9 pr-3 py-2 text-sm outline-none focus:border-blue-500"
                data-testid="owner-coadmin-search"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {loading && !loaded && <div className="dim text-sm py-8 text-center">Loading player accounts…</div>}

          {!loading && !error && loaded && filteredAccounts.length === 0 && (
            <div className="dim text-sm py-8 text-center">
              {accounts.length ? 'No accounts match that search.' : 'No Firebase Authentication accounts were returned.'}
            </div>
          )}

          <div className="space-y-2" data-testid="owner-coadmin-account-list">
            {filteredAccounts.map((account) => (
              <article key={account.uid} className="rounded-xl border border-black/10 dark:border-white/10 bg-white/55 dark:bg-slate-900/35 p-3 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm break-words">
                      {account.username || account.displayName || 'Unregistered player'}
                      {account.countryName ? <span className="dim font-normal"> · {account.countryName}</span> : null}
                    </div>
                    <div className="text-xs break-all">{account.email || 'No email provided'}</div>
                    <div className="text-[10px] dim font-mono break-all mt-1">UID: {account.uid}</div>
                  </div>
                  <div className="flex flex-wrap gap-1 text-[10px]">
                    <span className={`rounded-md border px-2 py-1 ${account.disabled ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}`}>
                      {account.disabled ? 'Disabled' : 'Active'}
                    </span>
                    <span className={`rounded-md border px-2 py-1 ${account.emailVerified ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>
                      {account.emailVerified ? 'Email verified' : 'Unverified'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="rounded-lg bg-black/[0.035] dark:bg-white/[0.04] p-2"><div className="dim">Login method</div><b>{providerLabel(account.providerIds)}</b></div>
                  <div className="rounded-lg bg-black/[0.035] dark:bg-white/[0.04] p-2"><div className="dim">Created</div><b>{formatDate(account.createdAt)}</b></div>
                  <div className="rounded-lg bg-black/[0.035] dark:bg-white/[0.04] p-2"><div className="dim">Last sign-in</div><b>{formatDate(account.lastSignIn)}</b></div>
                  <div className="rounded-lg bg-black/[0.035] dark:bg-white/[0.04] p-2"><div className="dim">Country / Level</div><b>{account.countryCode || '—'} / {formatNumber(account.level)}</b></div>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] dim">
                  <span>Cash: <b className="text-current">{formatNumber(account.cash)}</b></span>
                  <span>Gems: <b className="text-current">{formatNumber(account.gems)}</b></span>
                  <span>GDP: <b className="text-current">{formatNumber(account.gdp)}</b></span>
                  <span>Rank: <b className="text-current">{formatNumber(account.rank)}</b></span>
                </div>
              </article>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 pb-2">
            <button type="button" className="btn sm" disabled={loading || pageIndex <= 0} onClick={handlePreviousPage}>Previous</button>
            <span className="dim text-xs">Page {pageIndex + 1}</span>
            <button type="button" className="btn sm" disabled={loading || !pageToken} onClick={handleNextPage}>Next</button>
          </div>
        </div>
      </div>
    </div>
  );
});
