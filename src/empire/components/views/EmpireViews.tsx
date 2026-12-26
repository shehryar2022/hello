import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  FileCheck2,
  Landmark,
  PauseCircle,
  PlayCircle,
  Snowflake,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  HERO_IMAGE,
  SKYLINE_IMAGE,
  WINTER_BANNER_IMAGE,
  WINTER_SNOWMAN_IMAGE,
} from '../../assetsMap';
import {
  BUSINESS_CATALOG,
  CRYPTO_CATALOG,
  STOCK_CATALOG,
  formatCompactCurrency,
  formatCurrency,
  formatDurationRemaining,
} from '../../config';
import {
  computeBusinessFinancials,
  findBusinessDef,
  getBusinessBeCycleStatus,
  getBusinessUpgradeStatus,
  getExchangeDailyStatus,
  getMarketQuote,
  previewBlackToWhiteExchange,
} from '../../engine';
import type { OwnedBusiness } from '../../types';
import type { EmpireGameController } from '../../useEmpireGame';
import {
  Car3DIcon,
  CashStack3DIcon,
  Crown3DIcon,
  InvestBag3DIcon,
  Storefront3DIcon,
  Villa3DIcon,
} from '../EmpireIcons';

interface ViewProps {
  game: EmpireGameController;
  compact?: boolean;
}

/* ==================== A. HOME (OVERVIEW ONLY — NO DUPLICATE SYSTEMS) ==================== */
export const HomeView: React.FC<ViewProps> = ({ game, compact }) => {
  const { state, nowMs, summary, setSection, actions } = game;
  if (!state) return null;

  const stockAvgChange = useMemo(() => {
    const sum = STOCK_CATALOG.reduce((a, s) => a + getMarketQuote(s, nowMs, '24h').change24hPct, 0);
    return Math.round((sum / STOCK_CATALOG.length) * 10) / 10;
  }, [nowMs]);

  const cryptoAvgChange = useMemo(() => {
    const sum = CRYPTO_CATALOG.reduce((a, c) => a + getMarketQuote(c, nowMs, '24h').change24hPct, 0);
    return Math.round((sum / CRYPTO_CATALOG.length) * 10) / 10;
  }, [nowMs]);

  const investmentCount =
    Object.values(state.stocks).filter((h) => h.quantity > 0).length +
    Object.values(state.crypto).filter((h) => h.quantity > 0).length +
    (state.bank.principalWhiteCash > 0 ? 1 : 0);

  const primaryGrowAction = () => {
    if (state.businesses.length === 0 && state.whiteCash < 2_200) {
      setSection('exchange');
      return;
    }
    setSection('businesses');
  };

  const hourlyYieldPct =
    summary.netWorth > 0
      ? Math.round((summary.cashflow.netWhiteCashPerHour / summary.netWorth) * 1000) / 10
      : 0;

  return (
    <div className="space-y-4">
      {/* 1. Cinematic Welcome Hero + Floating Net Worth */}
      <section className="relative overflow-hidden rounded-2xl border border-[#4498ff]/35 shadow-[0_14px_38px_rgba(2,8,24,0.65)]">
        <img
          src={HERO_IMAGE}
          alt="Luxury city skyline and supercar estate"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#040a1a]/95 via-[#071535]/78 to-[#050d24]/88" />
        <div className="relative z-10 p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="max-w-xl space-y-2.5">
            <div className="flex items-center gap-2.5">
              <h2 className="font-[Outfit,sans-serif] text-2xl sm:text-3xl font-bold text-white tracking-tight [text-wrap:balance]">
                Welcome Back, {state.username}!
              </h2>
              <Crown3DIcon size={30} className="shrink-0" />
            </div>
            <p className="text-xs sm:text-sm text-[#c9daf5] max-w-md leading-relaxed">
              Build your commercial portfolio, manage Black & White cash settlements, and expand into real estate, banking, and markets.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={primaryGrowAction}
                className="be-clay-btn be-gold-btn min-h-[44px] px-5 text-sm font-bold inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <span>Let&apos;s Grow</span>
                <ArrowRight size={16} />
              </button>
              <button
                type="button"
                onClick={() => setSection('wallet')}
                className="be-clay-btn min-h-[44px] px-4 bg-[#0d224f]/85 text-[#dbe9ff] text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Open Wallet
              </button>
            </div>
          </div>

          {/* Floating Net Worth Card */}
          <div className="be-glass rounded-2xl p-4 sm:p-5 min-w-[230px] lg:min-w-[260px] flex items-center justify-between gap-4">
            <div>
              <div className="text-xs text-[#9dc0f5] font-medium flex items-center gap-1.5">
                <TrendingUp size={14} className="text-[#facc15]" />
                <span>Net Worth</span>
              </div>
              <div className="font-mono tabular-nums text-2xl sm:text-3xl font-bold text-white mt-1">
                {formatCompactCurrency(summary.netWorth, 'whiteCash')}
              </div>
              <div className="font-mono tabular-nums text-xs font-semibold text-[#4ade80] mt-0.5">
                {hourlyYieldPct >= 0 ? `+${hourlyYieldPct}%` : `${hourlyYieldPct}%`} / hr net WC
              </div>
            </div>
            <CashStack3DIcon size={46} className="shrink-0" />
          </div>
        </div>
      </section>

      {/* Onboarding Checklist (Compact Dismissible Bar for New Players) */}
      {!state.onboardingCompleted && (
        <section className="be-glass rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="text-xs font-semibold text-[#fdd766]">
              Quickstart Objectives · 3 Currencies Active
            </div>
            <button
              type="button"
              onClick={actions.completeOnboarding}
              className="text-xs text-[#9dc0f5] hover:text-white underline"
            >
              Dismiss
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {[
              {
                label: 'Exchange starter BC → WC',
                done: state.whiteCash > 0 || state.businesses.length > 0,
                go: () => setSection('exchange'),
              },
              {
                label: 'Acquire first Business Deed',
                done: state.businesses.length > 0,
                go: () => setSection('businesses'),
              },
              {
                label: 'Buy Property or Bank Deposit',
                done: state.properties.length > 0 || state.bank.principalWhiteCash > 0,
                go: () => setSection('properties'),
              },
            ].map((step, i) => (
              <button
                key={i}
                type="button"
                onClick={step.go}
                className="be-clay-card rounded-xl px-3.5 py-2.5 text-left flex items-center gap-2.5 hover:border-[#fdd766]/55 transition"
              >
                <CheckCircle2
                  size={17}
                  className={step.done ? 'text-[#4ade80] shrink-0' : 'text-[#6c8cc4] shrink-0'}
                />
                <span className="text-xs text-[#e3eeff]">{step.label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 2. Quick Overview + Active Winter Event + Recent Notifications */}
      <div className={`grid gap-4 ${compact ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-[1.25fr_0.9fr_1fr]'}`}>
        {/* Quick Overview (4 clickable 3D asset counters opening authoritative sections) */}
        <section className="be-glass rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-[Outfit,sans-serif] text-sm font-semibold text-white flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#fdd766]/20 text-[11px] font-bold text-[#fdd766]">
                BC
              </span>
              Quick Overview
            </h3>
            <span className="text-[11px] text-[#8db2ec]">Tap any module</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={() => setSection('businesses')}
              className="be-clay-card rounded-xl p-3 flex flex-col items-center text-center gap-1.5 hover:border-[#fdd766]/55 transition"
            >
              <Storefront3DIcon size={34} />
              <div className="text-[11px] text-[#b4cdf5]">Businesses</div>
              <div className="font-mono tabular-nums text-lg font-bold text-white">
                {state.businesses.length}
                <span className="text-[11px] text-[#7ea3df] font-normal">/10</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSection('properties')}
              className="be-clay-card rounded-xl p-3 flex flex-col items-center text-center gap-1.5 hover:border-[#fdd766]/55 transition"
            >
              <Villa3DIcon size={34} />
              <div className="text-[11px] text-[#b4cdf5]">Properties</div>
              <div className="font-mono tabular-nums text-lg font-bold text-white">
                {state.properties.length}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSection('garage')}
              className="be-clay-card rounded-xl p-3 flex flex-col items-center text-center gap-1.5 hover:border-[#fdd766]/55 transition"
            >
              <Car3DIcon size={34} />
              <div className="text-[11px] text-[#b4cdf5]">Vehicles</div>
              <div className="font-mono tabular-nums text-lg font-bold text-white">
                {state.vehicles.length}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSection('stocks')}
              className="be-clay-card rounded-xl p-3 flex flex-col items-center text-center gap-1.5 hover:border-[#fdd766]/55 transition"
            >
              <InvestBag3DIcon size={34} />
              <div className="text-[11px] text-[#b4cdf5]">Investments</div>
              <div className="font-mono tabular-nums text-lg font-bold text-white">
                {investmentCount}
              </div>
            </button>
          </div>

          {/* Pending Actions Bar (shortcuts to authoritative screens only) */}
          {(summary.pendingBizBlackCash >= 1 || summary.readyBeClaimsCount > 0 || summary.pendingPropRent >= 1) && (
            <div className="pt-2 border-t border-[#4498ff]/20 flex flex-wrap gap-2 text-[11px]">
              {summary.pendingBizBlackCash >= 1 && (
                <button
                  type="button"
                  onClick={() => setSection('businesses')}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0d2455] border border-[#4498ff]/35 text-[#dbe9ff] hover:border-[#fdd766]/60"
                >
                  Business Profit Ready: <strong className="font-mono text-[#fdd766]">{formatCompactCurrency(summary.pendingBizBlackCash, 'blackCash')}</strong>
                </button>
              )}
              {summary.readyBeClaimsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSection('businesses')}
                  className="px-2.5 py-1.5 rounded-lg bg-[#2a230b] border border-[#fdd766]/50 text-[#fdd766]"
                >
                  {summary.readyBeClaimsCount} Ready BE Claim
                </button>
              )}
              {summary.pendingPropRent >= 1 && (
                <button
                  type="button"
                  onClick={() => setSection('properties')}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0e2d25] border border-[#22c55e]/40 text-[#4ade80]"
                >
                  NPC Rent: <strong className="font-mono">{formatCompactCurrency(summary.pendingPropRent, 'whiteCash')}</strong>
                </button>
              )}
            </div>
          )}
        </section>

        {/* Active Winter Event Card */}
        <section className="relative overflow-hidden rounded-2xl border border-[#4498ff]/40 p-4 sm:p-5 flex flex-col justify-between">
          <img
            src={WINTER_BANNER_IMAGE}
            alt="Winter Event seasonal celebration"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#05102b]/95 via-[#091c48]/75 to-[#0a2154]/65" />
          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#bae6fd]">
              <Snowflake size={14} className="text-[#7dd3fc]" />
              <span>Active Event</span>
            </div>
            <span className="text-[11px] font-mono text-[#dbeafe]">Ends: 31 Dec 2026</span>
          </div>

          <div className="relative z-10 flex items-center gap-3 my-3">
            <img
              src={WINTER_SNOWMAN_IMAGE}
              alt="Winter mascot crest"
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover border border-[#7dd3fc]/40 shrink-0 shadow-lg"
            />
            <div>
              <h3 className="font-[Outfit,sans-serif] text-lg font-bold text-white">Winter Event</h3>
              <p className="text-xs text-[#cbdcf8] leading-snug">
                Seasonal BE operations across commercial sectors & luxury estates.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSection('businesses')}
            className="relative z-10 be-clay-btn be-gold-btn w-full min-h-[42px] text-xs font-bold inline-flex items-center justify-center gap-1.5"
          >
            <span>Join Now</span>
            <ArrowRight size={14} />
          </button>
        </section>

        {/* Recent Notifications Summary */}
        <section className="be-glass rounded-2xl p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <h3 className="font-[Outfit,sans-serif] text-sm font-semibold text-white flex items-center gap-2">
              <Bell size={16} className="text-[#fdd766]" />
              <span>Recent Notifications</span>
            </h3>
            <button
              type="button"
              onClick={() => setSection('notifications')}
              className="text-xs text-[#8db8ff] hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
            >
              <span>View All</span>
              <ArrowRight size={12} />
            </button>
          </div>

          <div className="space-y-2">
            {state.notifications.slice(0, 3).map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => setSection('notifications')}
                className="w-full text-left rounded-xl bg-[#091b42]/80 border border-[#4498ff]/22 px-3 py-2.5 hover:border-[#fdd766]/45 transition flex items-start justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-white truncate">{n.title}</div>
                  <div className="text-[11px] text-[#8faed9] truncate">{n.body}</div>
                </div>
                <span className="text-[10px] font-mono text-[#7a9bd1] shrink-0">
                  {new Date(n.tsMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* 3. Market Overview + Business Empire Skyline Banner */}
      <div className={`grid gap-4 ${compact ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-[1.2fr_1fr]'}`}>
        <section className="be-glass rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-[Outfit,sans-serif] text-sm font-semibold text-white">
              Market Overview
            </h3>
            <button
              type="button"
              onClick={() => setSection('stocks')}
              className="text-xs text-[#8db8ff] hover:text-white inline-flex items-center gap-1"
            >
              <span>View Details</span>
              <ArrowRight size={12} />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => setSection('stocks')}
              className="be-clay-card rounded-xl p-3 text-left hover:border-[#fdd766]/45 transition"
            >
              <div className="flex items-center gap-1.5 font-mono tabular-nums text-base font-bold text-white">
                {stockAvgChange >= 0 ? (
                  <TrendingUp size={16} className="text-[#4ade80]" />
                ) : (
                  <TrendingDown size={16} className="text-[#f87171]" />
                )}
                <span className={stockAvgChange >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}>
                  {stockAvgChange >= 0 ? '+' : ''}
                  {stockAvgChange}%
                </span>
              </div>
              <div className="text-xs text-[#c9daf5] mt-1">Stock Market</div>
            </button>

            <button
              type="button"
              onClick={() => setSection('crypto')}
              className="be-clay-card rounded-xl p-3 text-left hover:border-[#fdd766]/45 transition"
            >
              <div className="flex items-center gap-1.5 font-mono tabular-nums text-base font-bold text-white">
                {cryptoAvgChange >= 0 ? (
                  <TrendingUp size={16} className="text-[#4ade80]" />
                ) : (
                  <TrendingDown size={16} className="text-[#f87171]" />
                )}
                <span className={cryptoAvgChange >= 0 ? 'text-[#4ade80]' : 'text-[#f87171]'}>
                  {cryptoAvgChange >= 0 ? '+' : ''}
                  {cryptoAvgChange}%
                </span>
              </div>
              <div className="text-xs text-[#c9daf5] mt-1">Crypto Market</div>
            </button>

            <button
              type="button"
              onClick={() => setSection('businesses')}
              className="be-clay-card rounded-xl p-3 text-left hover:border-[#fdd766]/45 transition"
            >
              <div className="font-mono tabular-nums text-base font-bold text-[#fdd766]">
                +{formatCompactCurrency(summary.cashflow.bizNetBlackCash, 'blackCash')}/h
              </div>
              <div className="text-xs text-[#c9daf5] mt-1">Business Growth</div>
            </button>
          </div>
        </section>

        {/* Brand Identity Feature Card */}
        <section className="relative overflow-hidden rounded-2xl border border-[#4498ff]/35 p-5 flex flex-col justify-center items-center text-center min-h-[155px]">
          <img
            src={SKYLINE_IMAGE}
            alt="Business Empire luxury skyline"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-55"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#050d22]/92 via-[#071638]/75 to-[#06122f]/80" />
          <div className="relative z-10 flex flex-col items-center gap-1.5">
            <Crown3DIcon size={34} />
            <div className="font-[Outfit,sans-serif] text-xl font-bold tracking-wide text-[#fdd766]">
              BUSINESS EMPIRE
            </div>
            <div className="text-[11px] uppercase tracking-[0.25em] text-[#e2ecff]">
              By Downfall
            </div>
            <div className="text-xs text-[#b7cef5] mt-1">
              Build Your Empire · Invest Smart · Grow Rich
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

/* ==================== B. WALLET (CENTRAL CURRENCY MANAGEMENT) ==================== */
export const WalletView: React.FC<ViewProps> = ({ game }) => {
  const { state, summary, setSection } = game;
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'in' | 'out'>('all');
  if (!state) return null;

  const txs = state.transactions.filter((tx) =>
    ledgerFilter === 'all' ? true : ledgerFilter === 'in' ? tx.amount >= 0 : tx.amount < 0,
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-[1.05fr_1fr] gap-4">
        {/* Tap-to-Pay NFC Card */}
        <div className="rounded-2xl bg-gradient-to-br from-[#133270] via-[#0b1f49] to-[#050e25] border border-[#56a4ff]/45 p-6 flex flex-col justify-between min-h-[210px] shadow-[0_14px_34px_rgba(3,10,28,0.6)]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold tracking-[0.16em] text-[#fdd766]">
              <CreditCard size={16} />
              <span>BUSINESS EMPIRE BANK</span>
            </div>
            <span className="text-[11px] text-[#9dc0f5] font-mono">NFC ACTIVE</span>
          </div>
          <div className="font-mono tabular-nums text-lg sm:text-xl tracking-widest text-white my-5">
            4582 •••• •••• 4829
          </div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-[10px] uppercase text-[#8cb1e8]">Account Holder</div>
              <div className="text-sm font-semibold text-white uppercase">{state.username}</div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSection('exchange')}
                className="be-clay-btn be-gold-btn px-3.5 py-2 text-xs font-bold whitespace-nowrap"
              >
                Convert BC → WC
              </button>
              <button
                type="button"
                onClick={() => setSection('purchase_history')}
                className="be-clay-btn px-3.5 py-2 bg-[#0d2455] text-xs text-white font-semibold whitespace-nowrap"
              >
                Purchase History
              </button>
            </div>
          </div>
        </div>

        {/* Authoritative Available + Pending Summary */}
        <div className="be-glass rounded-2xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Wallet size={18} className="text-[#fdd766]" />
              <span>Authoritative Wallet Balances</span>
            </div>
            <span className="text-xs font-mono text-[#9dc0f5]">
              Net Worth: {formatCompactCurrency(summary.netWorth, 'whiteCash')}
            </span>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="be-clay-card rounded-xl px-4 py-3 flex justify-between items-center">
              <div>
                <div className="text-[#dbe9ff] font-medium">Black Cash</div>
                <div className="text-[11px] text-[#84a6da]">
                  Pending in Businesses: {formatCompactCurrency(summary.pendingBizBlackCash, 'blackCash')}
                </div>
              </div>
              <span className="font-mono tabular-nums font-bold text-white">
                {formatCurrency(state.blackCash, 'blackCash')}
              </span>
            </div>

            <div className="be-clay-card rounded-xl px-4 py-3 flex justify-between items-center">
              <div>
                <div className="text-[#dbe9ff] font-medium">White Cash</div>
                <div className="text-[11px] text-[#84a6da]">
                  Pending Rent + Interest: {formatCompactCurrency(summary.pendingPropRent + state.bank.accruedInterestWhiteCash, 'whiteCash')}
                </div>
              </div>
              <span className="font-mono tabular-nums font-bold text-[#4ade80]">
                {formatCurrency(state.whiteCash, 'whiteCash')}
              </span>
            </div>

            <div className="be-clay-card rounded-xl px-4 py-3 flex justify-between items-center">
              <div>
                <div className="text-[#dbe9ff] font-medium">BE Currency</div>
                <div className="text-[11px] text-[#84a6da]">
                  {summary.readyBeClaimsCount > 0 ? `${summary.readyBeClaimsCount} 24h BE claim ready` : 'Earned via Option B cycles'}
                </div>
              </div>
              <span className="font-mono tabular-nums font-bold text-[#fdd766]">
                {formatCurrency(state.be, 'be')}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Currency Activity Ledger */}
      <div className="be-glass rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-[Outfit,sans-serif] text-base font-semibold text-white">
            Currency Activity ({txs.length})
          </h3>
          <div className="inline-flex rounded-xl p-1 bg-[#06112b] border border-[#4498ff]/25">
            {(['all', 'in', 'out'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setLedgerFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                  ledgerFilter === f ? 'be-gold-btn' : 'text-[#9dc0f5] hover:text-white'
                }`}
              >
                {f === 'all' ? 'All Activity' : f === 'in' ? 'Credits' : 'Debits'}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
          {txs.map((tx) => (
            <div
              key={tx.id}
              className="flex items-center justify-between gap-3 rounded-xl bg-[#071433]/85 border border-[#4498ff]/20 px-4 py-3 text-xs"
            >
              <div className="min-w-0">
                <div className="text-white font-medium truncate">{tx.label}</div>
                <div className="text-[11px] text-[#7ea3df] mt-0.5">
                  {new Date(tx.tsMs).toLocaleString()}
                  {tx.docId ? ` · Deed ${tx.docId}` : ''}
                </div>
              </div>
              <div
                className={`font-mono tabular-nums font-semibold shrink-0 ${
                  tx.amount > 0
                    ? 'text-[#4ade80]'
                    : tx.amount < 0
                      ? 'text-[#f87171]'
                      : 'text-[#fdd766]'
                }`}
              >
                {tx.amount > 0 ? '+' : ''}
                {formatCurrency(tx.amount, tx.currency)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ==================== C. CURRENCY EXCHANGE (BC -> WC ONLY) ==================== */
export const ExchangeShopView: React.FC<ViewProps> = ({ game }) => {
  const { state, nowMs, actions } = game;
  const [amountInput, setAmountInput] = useState('10000');
  if (!state) return null;

  const submitted = Math.max(0, Math.floor(Number(amountInput) || 0));
  const preview = previewBlackToWhiteExchange(state, submitted, nowMs);
  const daily = getExchangeDailyStatus(state, nowMs);
  const pctUsed = Math.min(100, Math.round((daily.used / daily.limit) * 100));
  const presets = [100, 1000, 10000, 50000, 100000, 500000];
  const exchangeHistory = state.transactions.filter((t) => t.kind === 'convert');

  const handleOpenCheckout = () => {
    actions.requestPurchase({
      action: 'convert_black',
      itemId: 'currency_exchange_bc_wc',
      itemName: `Exchange to ${formatCurrency(preview.whiteReceived, 'whiteCash')}`,
      itemCategory: 'Currency Exchange Settlement',
      itemDescription: `Convert ${formatCurrency(preview.cleanSubmitted, 'blackCash')} (2% tax deducted first) into White Cash.`,
      currency: 'blackCash',
      amount: preview.cleanSubmitted,
      tax: preview.taxBlack,
      fees: 0,
      payload: { amount: preview.cleanSubmitted },
    });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-4">
      <div className="be-glass rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl be-clay-icon bg-[#fdd766]/15 border border-[#fdd766]/40 flex items-center justify-center text-[#fdd766]">
              <ArrowRightLeft size={22} />
            </div>
            <div>
              <h2 className="font-[Outfit,sans-serif] text-xl font-semibold text-white">
                Currency Exchange
              </h2>
              <p className="text-xs text-[#9dc0f5]">
                Black Cash → White Cash ONLY · 100 BC = 25 WC · 2% exchange tax
              </p>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[11px] text-[#9dc0f5]">Available Black Cash</div>
            <div className="font-mono tabular-nums text-base font-bold text-white">
              {formatCurrency(state.blackCash, 'blackCash')}
            </div>
          </div>
        </div>

        {/* Daily Limit Meter */}
        <div className="be-clay-card rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#dbe9ff] font-medium">Daily Player Conversion Limit</span>
            <span className="font-mono tabular-nums text-white">
              {formatCurrency(daily.used, 'blackCash')} / {formatCurrency(daily.limit, 'blackCash')}
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-[#040a18] overflow-hidden border border-[#4498ff]/25">
            <div
              className="h-full bg-gradient-to-r from-[#facc15] to-[#f59e0b] rounded-full transition-all"
              style={{ width: `${pctUsed}%` }}
            />
          </div>
          <div className="text-[11px] text-[#8db2ec]">
            Remaining today: <span className="text-[#fdd766] font-mono tabular-nums">{formatCurrency(daily.remaining, 'blackCash')}</span> (Failed attempts never deduct tax or quota)
          </div>
        </div>

        {/* Calculator */}
        <div className="space-y-3">
          <label className="block text-xs font-medium text-[#dbe9ff]">
            Black Cash Amount (multiples of 100 BC)
          </label>
          <input
            type="number"
            min={100}
            step={100}
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            className="w-full min-h-[48px] rounded-xl bg-[#050d22] border border-[#4498ff]/35 px-4 font-mono tabular-nums text-base text-white focus:outline-none focus:border-[#fdd766]"
          />
          <div className="flex flex-wrap gap-2">
            {presets.map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => setAmountInput(String(val))}
                className="be-clay-btn px-3 py-1.5 bg-[#0e2252] text-xs font-mono text-[#e2ecff]"
              >
                {val.toLocaleString()} BC
              </button>
            ))}
          </div>
        </div>

        <div className="be-clay-card rounded-2xl p-4 space-y-2 text-xs">
          <div className="flex justify-between text-[#9dc0f5]">
            <span>Submitted Black Cash</span>
            <span className="font-mono tabular-nums text-white">
              {formatCurrency(preview.cleanSubmitted, 'blackCash')}
            </span>
          </div>
          <div className="flex justify-between text-[#f87171]">
            <span>Exchange Tax (2%)</span>
            <span className="font-mono tabular-nums">-{formatCurrency(preview.taxBlack, 'blackCash')}</span>
          </div>
          <div className="flex justify-between text-[#9dc0f5]">
            <span>Net Black Cash Converted</span>
            <span className="font-mono tabular-nums text-white">
              {formatCurrency(preview.netBlackAfterTax, 'blackCash')}
            </span>
          </div>
          <div className="flex justify-between text-sm font-semibold text-[#4ade80] pt-2 border-t border-[#4498ff]/20">
            <span>White Cash Credited (100 BC = 25 WC)</span>
            <span className="font-mono tabular-nums">
              +{formatCurrency(preview.whiteReceived, 'whiteCash')}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={!preview.validBlock}
          onClick={handleOpenCheckout}
          className="be-clay-btn be-gold-btn w-full min-h-[48px] font-bold text-sm disabled:opacity-45"
        >
          {preview.validBlock ? 'Confirm & Sign Exchange Agreement' : 'Enter multiples of 100 BC'}
        </button>
      </div>

      {/* Dedicated Exchange History Panel */}
      <div className="be-glass rounded-2xl p-5 flex flex-col gap-3">
        <h3 className="font-[Outfit,sans-serif] text-base font-semibold text-white">
          Exchange History ({exchangeHistory.length})
        </h3>
        {exchangeHistory.length === 0 ? (
          <div className="text-xs text-[#8db2ec] py-6 text-center">
            No currency exchanges completed yet.
          </div>
        ) : (
          <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
            {exchangeHistory.map((ex) => (
              <div
                key={ex.id}
                className="rounded-xl bg-[#071433]/85 border border-[#4498ff]/20 px-3.5 py-2.5 text-xs flex justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-white font-medium truncate">{ex.label}</div>
                  <div className="text-[11px] text-[#7ea3df]">
                    {new Date(ex.tsMs).toLocaleString()}
                  </div>
                </div>
                <span className="font-mono tabular-nums text-[#4ade80] shrink-0">
                  {ex.amount >= 0 ? '+' : ''}
                  {formatCurrency(ex.amount, ex.currency)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/* ==================== D. BUSINESS (MARKETPLACE, MY BUSINESSES, DETAILS, UPGRADES) ==================== */
export const BusinessesView: React.FC<ViewProps> = ({ game }) => {
  const { state, nowMs, actions } = game;
  const [tab, setTab] = useState<'owned' | 'market'>(
    state && state.businesses.length > 0 ? 'owned' : 'market',
  );
  const [selectedBizId, setSelectedBizId] = useState<string | null>(
    state?.businesses[0]?.id || null,
  );
  const [detailSubTab, setDetailSubTab] = useState<'manage' | 'expenses' | 'upgrades'>('manage');

  if (!state) return null;

  const activeBiz: OwnedBusiness | null =
    state.businesses.find((b) => b.id === selectedBizId) || state.businesses[0] || null;
  const activeDef = activeBiz ? findBusinessDef(activeBiz.catalogId) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-[Outfit,sans-serif] text-xl font-semibold text-white">
            Business Operations
          </h2>
          <p className="text-xs text-[#9dc0f5]">
            10 commercial sectors · Manual Option A (Black Cash) vs Option B (24h BE Cycle) · Levels 1–10
          </p>
        </div>
        <div className="inline-flex rounded-xl p-1 bg-[#06112b] border border-[#4498ff]/30">
          <button
            type="button"
            onClick={() => setTab('owned')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
              tab === 'owned' ? 'be-gold-btn' : 'text-[#9dc0f5] hover:text-white'
            }`}
          >
            My Businesses ({state.businesses.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('market')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
              tab === 'market' ? 'be-gold-btn' : 'text-[#9dc0f5] hover:text-white'
            }`}
          >
            Marketplace (10)
          </button>
        </div>
      </div>

      {tab === 'owned' && (
        <>
          {state.businesses.length === 0 ? (
            <div className="be-glass rounded-2xl p-8 text-center space-y-3">
              <Storefront3DIcon size={46} className="mx-auto" />
              <div className="text-base font-semibold text-white">No businesses owned yet</div>
              <p className="text-xs text-[#9dc0f5] max-w-md mx-auto">
                All 10 business types are immediately accessible. Convert starter Black Cash to White Cash and acquire your first business.
              </p>
              <button
                type="button"
                onClick={() => setTab('market')}
                className="be-clay-btn be-gold-btn px-5 py-2.5 text-xs font-bold"
              >
                Open Business Marketplace
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 xl:grid-cols-[1.15fr_0.95fr] gap-4 items-start">
              {/* Left: Owned Business List */}
              <div className="space-y-3">
                {state.businesses.map((biz) => {
                  const def = findBusinessDef(biz.catalogId);
                  if (!def) return null;
                  const upg = getBusinessUpgradeStatus(biz, def, nowMs);
                  const beStatus = getBusinessBeCycleStatus(biz, nowMs);
                  const fin = computeBusinessFinancials(def, biz.level, upg.isUpgrading);
                  const selected = activeBiz?.id === biz.id;

                  return (
                    <div
                      key={biz.id}
                      onClick={() => setSelectedBizId(biz.id)}
                      className={`rounded-2xl p-4 cursor-pointer transition space-y-3 ${
                        selected ? 'be-glass be-glass-active' : 'be-glass hover:border-[#70b2ff]/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-xl be-clay-card flex items-center justify-center shrink-0">
                            {def.id === 'biz_bank' ? (
                              <Landmark size={20} className="text-[#fdd766]" />
                            ) : (
                              <Storefront3DIcon size={28} />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-[11px] text-[#9dc0f5]">
                              <span className="font-mono text-[#fdd766] font-semibold">
                                Lv. {biz.level}/10
                              </span>
                              <span>·</span>
                              <span className="truncate">{def.category}</span>
                              <span>·</span>
                              <span className={biz.operational ? 'text-[#4ade80]' : 'text-[#f87171]'}>
                                {biz.operational ? 'Operating' : 'Paused'}
                              </span>
                            </div>
                            <h3 className="font-[Outfit,sans-serif] text-base font-semibold text-white truncate">
                              {def.name}
                            </h3>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              actions.openDocument(biz.ownershipDocId || biz.id);
                            }}
                            title="Open Ownership Deed in Documents"
                            className="be-clay-btn p-2 bg-[#0d2252] text-[#fdd766]"
                          >
                            <FileCheck2 size={15} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void actions.toggleBusiness(biz.id);
                            }}
                            title={biz.operational ? 'Pause Operations' : 'Resume Operations'}
                            className="be-clay-btn p-2 bg-[#0d2252] text-white"
                          >
                            {biz.operational ? <PauseCircle size={15} /> : <PlayCircle size={15} />}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div className="be-clay-card rounded-xl p-2.5">
                          <div className="text-[10px] text-[#8db2ec]">Net / hr</div>
                          <div className="font-mono tabular-nums font-semibold text-[#4ade80]">
                            {formatCompactCurrency(fin.netPerHour, 'blackCash')}
                          </div>
                        </div>
                        <div className="be-clay-card rounded-xl p-2.5">
                          <div className="text-[10px] text-[#8db2ec]">
                            {beStatus.locked ? 'BE Cycle' : 'Ready BC'}
                          </div>
                          <div className="font-mono tabular-nums font-semibold text-[#fdd766]">
                            {beStatus.locked
                              ? beStatus.ready
                                ? `BE ${biz.pendingBeRewardAmount || def.beRewardPerCycle}`
                                : formatDurationRemaining(beStatus.remainingMs)
                              : formatCompactCurrency(biz.uncollectedProfitBlackCash, 'blackCash')}
                          </div>
                        </div>
                        <div className="be-clay-card rounded-xl p-2.5">
                          <div className="text-[10px] text-[#8db2ec]">Next Upgrade</div>
                          <div className="font-mono tabular-nums font-semibold text-white truncate">
                            {upg.isMaxLevel
                              ? 'Max Lv.10'
                              : upg.isUpgrading
                                ? formatDurationRemaining(upg.upgradeRemainingMs)
                                : upg.nextStep
                                  ? formatCompactCurrency(upg.nextStep.cost, upg.nextStep.currency)
                                  : '—'}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Right: Dedicated Business Detail, Collection & Upgrade Inspector */}
              {activeBiz && activeDef && (
                <div className="be-glass rounded-2xl p-5 space-y-4 sticky top-20">
                  <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#4498ff]/20">
                    <div>
                      <div className="text-xs text-[#fdd766] font-medium">{activeDef.businessModel}</div>
                      <h3 className="font-[Outfit,sans-serif] text-xl font-bold text-white">
                        {activeDef.name} (Lv. {activeBiz.level}/10)
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => actions.openDocument(activeBiz.ownershipDocId || activeBiz.id)}
                      className="text-xs text-[#8db8ff] hover:text-white inline-flex items-center gap-1"
                    >
                      <FileCheck2 size={14} /> View Deed
                    </button>
                  </div>

                  {/* Subsection Switcher */}
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#06112b] border border-[#4498ff]/25">
                    {(['manage', 'expenses', 'upgrades'] as const).map((sub) => (
                      <button
                        key={sub}
                        type="button"
                        onClick={() => setDetailSubTab(sub)}
                        className={`min-h-[36px] rounded-lg text-xs font-semibold capitalize ${
                          detailSubTab === sub ? 'be-gold-btn' : 'text-[#9dc0f5] hover:text-white'
                        }`}
                      >
                        {sub === 'manage' ? 'Profit & Status' : sub === 'expenses' ? 'Stats & Costs' : 'Upgrades'}
                      </button>
                    ))}
                  </div>

                  {detailSubTab === 'manage' && (() => {
                    const beStatus = getBusinessBeCycleStatus(activeBiz, nowMs);
                    return (
                      <div className="space-y-3">
                        <div className="be-clay-card rounded-xl p-4 space-y-3">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#dbe9ff] font-medium">
                              {beStatus.locked ? '24h BE Generation Active' : 'Manual Profit Collection Choice'}
                            </span>
                            <span className="font-mono tabular-nums font-bold text-[#fdd766]">
                              {beStatus.locked
                                ? beStatus.ready
                                  ? `BE ${activeBiz.pendingBeRewardAmount || activeDef.beRewardPerCycle} READY`
                                  : formatDurationRemaining(beStatus.remainingMs)
                                : formatCurrency(activeBiz.uncollectedProfitBlackCash, 'blackCash')}
                            </span>
                          </div>

                          {!beStatus.locked ? (
                            <div className="space-y-2">
                              <button
                                type="button"
                                disabled={!activeBiz.operational || activeBiz.uncollectedProfitBlackCash < 1}
                                onClick={() => void actions.collectBusinessBlackCash(activeBiz.id)}
                                className="be-clay-btn w-full min-h-[44px] bg-[#0f295e] text-white text-xs font-semibold disabled:opacity-45"
                              >
                                Option A: Collect Black Cash (0 BE)
                              </button>
                              <button
                                type="button"
                                disabled={!activeBiz.operational}
                                onClick={() => void actions.chooseBusinessBeCycle(activeBiz.id)}
                                className="be-clay-btn be-gold-btn w-full min-h-[44px] text-xs font-bold disabled:opacity-45"
                              >
                                Option B: Lock 24h for BE {activeDef.beRewardPerCycle} (0 Black Cash)
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={!beStatus.ready || !activeBiz.operational}
                              onClick={() => void actions.claimBusinessBeReward(activeBiz.id)}
                              className="be-clay-btn be-gold-btn w-full min-h-[44px] text-xs font-bold disabled:opacity-45"
                            >
                              {beStatus.ready
                                ? `Claim BE ${activeBiz.pendingBeRewardAmount || activeDef.beRewardPerCycle}`
                                : `24h Timer: ${formatDurationRemaining(beStatus.remainingMs)}`}
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="be-clay-card rounded-xl p-3">
                            <div className="text-[11px] text-[#8db2ec]">Lifetime Net Profit</div>
                            <div className="font-mono tabular-nums font-bold text-[#4ade80] mt-0.5">
                              {formatCurrency(activeBiz.lifetimeNetProfit, 'blackCash')}
                            </div>
                          </div>
                          <div className="be-clay-card rounded-xl p-3">
                            <div className="text-[11px] text-[#8db2ec]">Lifetime BE Earned</div>
                            <div className="font-mono tabular-nums font-bold text-[#fdd766] mt-0.5">
                              {formatCurrency(activeBiz.lifetimeBeEarned, 'be')}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={Boolean(activeBiz.pendingUpgrade)}
                          onClick={() => void actions.sellBusiness(activeBiz.id)}
                          className="be-clay-btn w-full min-h-[42px] bg-[#2a121b] border-[#e05d5d]/40 text-[#fca5a5] text-xs font-semibold disabled:opacity-40"
                        >
                          Sell Business ({Math.round(activeDef.resaleRate * 100)}% White Cash Liquidation)
                        </button>
                      </div>
                    );
                  })()}

                  {detailSubTab === 'expenses' && (() => {
                    const fin = computeBusinessFinancials(
                      activeDef,
                      activeBiz.level,
                      Boolean(activeBiz.pendingUpgrade),
                    );
                    return (
                      <div className="be-clay-card rounded-xl p-4 space-y-2 text-xs">
                        <div className="font-semibold text-white pb-1">
                          Hourly Operating Ledger (Lv.{activeBiz.level})
                        </div>
                        <div className="flex justify-between text-[#b4cdf5]">
                          <span>Gross Revenue</span>
                          <span className="font-mono tabular-nums text-white">{formatCurrency(fin.grossPerHour, 'blackCash')}</span>
                        </div>
                        <div className="flex justify-between text-[#f87171]">
                          <span>Staff Salaries</span>
                          <span className="font-mono tabular-nums">-{formatCurrency(fin.expenses.salaries, 'blackCash')}</span>
                        </div>
                        <div className="flex justify-between text-[#f87171]">
                          <span>Commercial Rent</span>
                          <span className="font-mono tabular-nums">-{formatCurrency(fin.expenses.rent, 'blackCash')}</span>
                        </div>
                        <div className="flex justify-between text-[#f87171]">
                          <span>Electricity & Utilities</span>
                          <span className="font-mono tabular-nums">-{formatCurrency(fin.expenses.electricity, 'blackCash')}</span>
                        </div>
                        <div className="flex justify-between text-[#f87171]">
                          <span>Maintenance & Upkeep</span>
                          <span className="font-mono tabular-nums">-{formatCurrency(fin.expenses.maintenance, 'blackCash')}</span>
                        </div>
                        <div className="flex justify-between text-[#f87171]">
                          <span>Other Overhead</span>
                          <span className="font-mono tabular-nums">-{formatCurrency(fin.expenses.other, 'blackCash')}</span>
                        </div>
                        <div className="flex justify-between text-[#f87171]">
                          <span>Corporate Tax ({Math.round(activeDef.taxRate * 100)}%)</span>
                          <span className="font-mono tabular-nums">-{formatCurrency(fin.taxPerHour, 'blackCash')}</span>
                        </div>
                        <div className="flex justify-between text-sm font-semibold text-[#4ade80] pt-2 border-t border-[#4498ff]/20">
                          <span>Net Hourly Profit</span>
                          <span className="font-mono tabular-nums">{formatCurrency(fin.netPerHour, 'blackCash')}</span>
                        </div>
                      </div>
                    );
                  })()}

                  {detailSubTab === 'upgrades' && (() => {
                    const upg = getBusinessUpgradeStatus(activeBiz, activeDef, nowMs);
                    return (
                      <div className="space-y-3">
                        <div className="be-clay-card rounded-xl p-3.5 text-xs space-y-2">
                          {upg.isMaxLevel && (
                            <div className="text-[#4ade80] font-semibold">Maximum Level 10 Reached</div>
                          )}
                          {upg.isUpgrading && (
                            <div className="text-[#fdd766] flex items-center gap-1.5 font-medium">
                              <Clock size={14} />
                              <span>
                                Expanding to Lv.{upg.nextStep?.toLevel} ({formatDurationRemaining(upg.upgradeRemainingMs)} left)
                              </span>
                            </div>
                          )}
                          {!upg.isMaxLevel && !upg.isUpgrading && upg.nextStep && (
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <div className="font-semibold text-white">
                                  Next Level {upg.nextStep.toLevel} ({formatCurrency(upg.nextStep.cost, upg.nextStep.currency)})
                                </div>
                                <div className="text-[11px] text-[#8db2ec]">
                                  {upg.eligibilityRemainingMs > 0
                                    ? `Operating eligibility in ${formatDurationRemaining(upg.eligibilityRemainingMs)}`
                                    : 'Eligible for upgrade contract'}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={!upg.eligible}
                                onClick={() =>
                                  actions.requestPurchase({
                                    action: 'business_upgrade',
                                    itemId: `${activeDef.id}_lv${upg.nextStep!.toLevel}`,
                                    itemName: `${activeDef.name} Lv.${upg.nextStep!.toLevel}`,
                                    itemCategory: 'Business Expansion Contract',
                                    itemDescription: `Timer: ${upg.nextStep!.upgradeDurationMinutes}m · Rev ${upg.nextStep!.revenueMultiplier}x`,
                                    currency: upg.nextStep!.currency,
                                    amount: upg.nextStep!.cost,
                                    payload: { businessId: activeBiz.id },
                                  })
                                }
                                className="be-clay-btn be-gold-btn px-4 py-2 text-xs font-bold disabled:opacity-45 whitespace-nowrap"
                              >
                                Upgrade
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1 text-xs">
                          {activeDef.upgradeSchedule.map((step) => {
                            const done = activeBiz.level >= step.toLevel;
                            return (
                              <div
                                key={step.toLevel}
                                className={`flex justify-between px-3 py-2 rounded-lg border ${
                                  done
                                    ? 'bg-[#0e2d25]/80 border-[#22c55e]/35 text-[#4ade80]'
                                    : 'bg-[#071433]/75 border-[#4498ff]/20 text-[#dbe9ff]'
                                }`}
                              >
                                <span>
                                  Lv.{step.fromLevel}→{step.toLevel} · {step.eligibilityHoursRequired}h ops · {step.upgradeDurationMinutes}m
                                </span>
                                <span className="font-mono tabular-nums">{formatCurrency(step.cost, step.currency)}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {tab === 'market' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {BUSINESS_CATALOG.map((def) => {
            const fin = computeBusinessFinancials(def, 1);
            const ownedCount = state.businesses.filter((b) => b.catalogId === def.id).length;
            return (
              <div key={def.id} className="be-glass rounded-2xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="text-[#9dc0f5]">{def.category}</span>
                    {ownedCount > 0 && (
                      <span className="font-mono text-[#4ade80]">Owned ×{ownedCount}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl be-clay-card flex items-center justify-center shrink-0">
                      {def.id === 'biz_bank' ? (
                        <Landmark size={20} className="text-[#fdd766]" />
                      ) : (
                        <Storefront3DIcon size={26} />
                      )}
                    </div>
                    <h3 className="font-[Outfit,sans-serif] text-lg font-semibold text-white">
                      {def.name}
                    </h3>
                  </div>
                  <p className="text-xs text-[#9dc0f5] mt-2 leading-relaxed">{def.description}</p>

                  <div className="mt-3 be-clay-card rounded-xl p-3 space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#8db2ec]">Gross / hr</span>
                      <span className="font-mono tabular-nums text-white">{formatCurrency(fin.grossPerHour, 'blackCash')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8db2ec]">Expenses + Tax / hr</span>
                      <span className="font-mono tabular-nums text-[#f87171]">
                        -{formatCurrency(fin.expensePerHour + fin.taxPerHour, 'blackCash')}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8db2ec]">Net / hr (Option A)</span>
                      <span className="font-mono tabular-nums text-[#4ade80]">{formatCurrency(fin.netPerHour, 'blackCash')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8db2ec]">24h Option B Yield</span>
                      <span className="font-mono tabular-nums text-[#fdd766]">{def.beRewardPerCycle} BE / 24h</span>
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-[#4498ff]/20 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[10px] uppercase text-[#8db2ec]">Deed Price</div>
                    <div className="font-mono tabular-nums text-base font-bold text-white">
                      {formatCurrency(def.purchasePriceWhiteCash, 'whiteCash')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      actions.requestPurchase({
                        action: 'business_buy',
                        itemId: def.id,
                        itemName: def.name,
                        itemCategory: `Business · ${def.category}`,
                        itemDescription: `${def.businessModel} — Initial Level 1 Deed`,
                        currency: 'whiteCash',
                        amount: def.purchasePriceWhiteCash,
                        payload: { catalogId: def.id },
                      })
                    }
                    className="be-clay-btn be-gold-btn min-h-[44px] px-4 text-xs font-bold whitespace-nowrap"
                  >
                    Acquire Deed
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
