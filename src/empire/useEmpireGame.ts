import { onAuthStateChanged, type User } from 'firebase/auth';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { auth, isFirebaseConfigured } from '../firebase/config';
import { BE_ECONOMY_CONFIG } from './config';
import {
  accrueEmpireState,
  applyBankClaimInterest,
  applyBankDeposit,
  applyBankUpgrade,
  applyBankWithdraw,
  applyBuyBusiness,
  applyBuyOrEquipTheme,
  applyBuyProperty,
  applyBuySimPackage,
  applyBuyVehicle,
  applyChooseBusinessBeCycle,
  applyClaimBusinessBeReward,
  applyClaimPropertyRent,
  applyCollectBusinessProfitAsBlackCash,
  applyConvertBlackToWhite,
  applyLocalP2pValidation,
  applyMarketTrade,
  applyRecordFailedPurchase,
  applySellBusiness,
  applySellProperty,
  applySellVehicle,
  applyStartBusinessUpgrade,
  applySubmitErrorReport,
  applyToggleBusinessOperational,
  computeCryptoValueBlackCash,
  computeHourlyCashflowBreakdown,
  computeNetWorthWhiteCash,
  computePortfolioValueWhiteCash,
  computeStockValueWhiteCash,
  DEFAULT_ECONOMY_ADMIN_OVERRIDES,
  getSimStatus,
  sanitizeEconomyOverrides,
} from './engine';
import {
  fetchAdminEconomy,
  fetchMarketQuotes,
  fetchRealLeaderboard,
  fetchServerStateOrLocal,
  linkGuestWithGoogle,
  readLocalEmpireState,
  saveAdminEconomy as postAdminEconomy,
  sendServerEmpireAction,
  signInGoogleAccount,
  signInGuestAccount,
  signOutAccount,
  writeLocalEmpireState,
} from './storage';
import type {
  AdminAuditEntry,
  DigitalReceipt,
  EconomyAdminOverrides,
  EmpireSectionId,
  EmpireState,
  ErrorReportEntry,
  LeaderboardEntry,
  MarketQuote,
  PhoneAppId,
  PurchasePreviewRequest,
} from './types';

export type MarketChartRange = '5m' | '1h' | '24h' | '7d' | '30d' | 'all';

export interface ToastNotice {
  id: string;
  tone: 'success' | 'error' | 'info';
  text: string;
}

function makeTxId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function useIsDesktop(breakpointPx = 960): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= breakpointPx : true,
  );
  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${breakpointPx}px)`);
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [breakpointPx]);
  return isDesktop;
}

export function useEmpireGame() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [activeGuestUid, setActiveGuestUid] = useState<string | null>(null);
  const [state, setState] = useState<EmpireState | null>(null);
  const [syncLabel, setSyncLabel] = useState<string>('Checking session…');
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [reconnecting, setReconnecting] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [section, setSection] = useState<EmpireSectionId>('home');
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneApp, setPhoneApp] = useState<PhoneAppId>('home');
  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [lbLoading, setLbLoading] = useState(false);
  const [pendingPurchase, setPendingPurchase] = useState<PurchasePreviewRequest | null>(null);
  const [viewingReceipt, setViewingReceipt] = useState<DigitalReceipt | null>(null);
  const [focusedDocKey, setFocusedDocKey] = useState<string | null>(null);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [economyOverrides, setEconomyOverrides] = useState<EconomyAdminOverrides>(() => ({
    ...DEFAULT_ECONOMY_ADMIN_OVERRIDES,
  }));
  const [marketRange, setMarketRange] = useState<MarketChartRange>('24h');
  const [liveQuotes, setLiveQuotes] = useState<Record<string, MarketQuote>>({});
  const [adminEconomy, setAdminEconomy] = useState<{
    checked: boolean;
    authorized: boolean;
    loading: boolean;
    saving: boolean;
    overrides: EconomyAdminOverrides;
    auditLogs: AdminAuditEntry[];
  }>({
    checked: false,
    authorized: false,
    loading: false,
    saving: false,
    overrides: { ...DEFAULT_ECONOMY_ADMIN_OVERRIDES },
    auditLogs: [],
  });
  const stateRef = useRef<EmpireState | null>(null);
  const lastQuoteBucketRef = useRef<number>(-1);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      setReconnecting(true);
      window.setTimeout(() => setReconnecting(false), 1800);
    };
    const onOffline = () => {
      setIsOnline(false);
      setReconnecting(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const notify = useCallback((text: string, tone: ToastNotice['tone'] = 'info') => {
    const id = makeTxId('toast');
    setToasts((prev) => [{ id, tone, text }, ...prev].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      const savedGuest = localStorage.getItem('be_downfall_local_guest_uid');
      if (savedGuest) setActiveGuestUid(savedGuest);
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u) {
        setActiveGuestUid(null);
      } else {
        const savedGuest = localStorage.getItem('be_downfall_active_local_guest');
        if (savedGuest) setActiveGuestUid(savedGuest);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady) return;
    const effectiveUid = user?.uid || activeGuestUid;
    if (!effectiveUid) {
      setState(null);
      setAdminEconomy({
        checked: false,
        authorized: false,
        loading: false,
        saving: false,
        overrides: { ...DEFAULT_ECONOMY_ADMIN_OVERRIDES },
        auditLogs: [],
      });
      return;
    }
    let cancelled = false;
    setSyncLabel('Loading empire…');
    void fetchServerStateOrLocal(user, effectiveUid, Date.now()).then((res) => {
      if (cancelled) return;
      if (typeof res.serverNowMs === 'number') {
        setServerOffsetMs(res.serverNowMs - Date.now());
      }
      if (res.overrides) {
        setEconomyOverrides(sanitizeEconomyOverrides(res.overrides));
      }
      setState(res.state);
      setSyncLabel(res.serverNote || (res.serverSynced ? 'Cloud synced' : 'Local save active'));
      if (res.state.seenWhatsNewVersion !== BE_ECONOMY_CONFIG.GAME_VERSION) {
        setWhatsNewOpen(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, user, activeGuestUid]);

  const refreshMarketQuotes = useCallback(
    async (explicitRange?: MarketChartRange) => {
      const targetRange = explicitRange || marketRange;
      const res = await fetchMarketQuotes(user, targetRange);
      if (res.ok && res.quotes) {
        if (typeof res.serverNowMs === 'number') {
          setServerOffsetMs(res.serverNowMs - Date.now());
        }
        const map: Record<string, MarketQuote> = {};
        for (const q of res.quotes) map[q.symbol] = q;
        setLiveQuotes(map);
      }
    },
    [user, marketRange],
  );

  // Periodic lazy accrual tick (15s — zero remote writes)
  useEffect(() => {
    const id = window.setInterval(() => {
      const t = Date.now() + serverOffsetMs;
      setNowMs(t);
      setState((prev) => {
        if (!prev) return prev;
        const next = accrueEmpireState(prev, t, economyOverrides);
        if (next !== prev) writeLocalEmpireState(next);
        return next;
      });
    }, 15_000);
    return () => window.clearInterval(id);
  }, [serverOffsetMs, economyOverrides]);

  // Active 1s market countdown + automatic 60-second quote refresh in Stock/Crypto Markets
  useEffect(() => {
    if (!state) return;
    if (section !== 'stocks' && section !== 'crypto' && section !== 'home') return;

    void refreshMarketQuotes(marketRange);

    if (section === 'home') return;
    const id = window.setInterval(() => {
      const t = Date.now() + serverOffsetMs;
      setNowMs(t);
      const bucket = Math.floor(t / BE_ECONOMY_CONFIG.MARKET_BUCKET_MS);
      if (bucket !== lastQuoteBucketRef.current) {
        lastQuoteBucketRef.current = bucket;
        void refreshMarketQuotes(marketRange);
      }
    }, 1_000);
    return () => window.clearInterval(id);
  }, [state?.uid, section, marketRange, serverOffsetMs, refreshMarketQuotes]);

  const loadAdminEconomy = useCallback(async () => {
    if (!user || user.isAnonymous) {
      setAdminEconomy((prev) => ({ ...prev, checked: true, authorized: false, loading: false }));
      return;
    }
    setAdminEconomy((prev) => ({ ...prev, loading: true }));
    const res = await fetchAdminEconomy(user);
    setAdminEconomy((prev) => ({
      ...prev,
      checked: true,
      authorized: res.authorized,
      loading: false,
      overrides: res.overrides
        ? sanitizeEconomyOverrides(res.overrides)
        : prev.overrides,
      auditLogs: res.auditLogs || [],
    }));
    if (res.overrides) {
      setEconomyOverrides(sanitizeEconomyOverrides(res.overrides));
    }
  }, [user]);

  useEffect(() => {
    if (state && section === 'settings' && user && !user.isAnonymous && !adminEconomy.checked) {
      void loadAdminEconomy();
    }
  }, [state?.uid, section, user, adminEconomy.checked, loadAdminEconomy]);

  const refreshLeaderboard = useCallback(async () => {
    setLbLoading(true);
    const remote = await fetchRealLeaderboard(user);
    const cur = stateRef.current;
    const effectiveNow = Date.now() + serverOffsetMs;
    const merged: LeaderboardEntry[] = [...remote];
    if (cur) {
      const selfEntry: LeaderboardEntry = {
        uid: cur.uid,
        username: cur.username,
        netWorthWhiteCash: computeNetWorthWhiteCash(cur, effectiveNow, economyOverrides),
        businessCount: cur.businesses.length,
        propertyCount: cur.properties.length,
        vehicleCount: cur.vehicles.length,
        stockValueWhiteCash: computeStockValueWhiteCash(cur, effectiveNow, economyOverrides),
        cryptoValueBlackCash: computeCryptoValueBlackCash(cur, effectiveNow, economyOverrides),
        isSelf: true,
      };
      const idx = merged.findIndex((e) => e.uid === cur.uid);
      if (idx >= 0) merged[idx] = selfEntry;
      else merged.push(selfEntry);
    }
    merged.sort((a, b) => b.netWorthWhiteCash - a.netWorthWhiteCash);
    setLeaderboard(merged);
    setLbLoading(false);
  }, [user, serverOffsetMs, economyOverrides]);

  useEffect(() => {
    if (state && (section === 'leaderboard' || phoneApp === 'leaderboard')) {
      void refreshLeaderboard();
    }
  }, [state?.uid, section, phoneApp, refreshLeaderboard]);

  const loginGuest = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    const res = await signInGuestAccount();
    setAuthBusy(false);
    if (!res.ok) {
      setAuthError(res.message || 'Unable to start guest account.');
      return;
    }
    if (res.isOfflineGuest && res.uid) {
      localStorage.setItem('be_downfall_active_local_guest', res.uid);
      setActiveGuestUid(res.uid);
    }
    if (res.message) notify(res.message, 'info');
    else notify('Guest account created. Link Google anytime in Settings.', 'success');
  }, [notify]);

  const loginGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError(null);
    const res = await signInGoogleAccount();
    setAuthBusy(false);
    if (!res.ok) {
      setAuthError(res.message || 'Google sign-in failed.');
      return;
    }
    localStorage.removeItem('be_downfall_active_local_guest');
    setActiveGuestUid(null);
    notify('Signed in with Google.', 'success');
  }, [notify]);

  const linkGoogle = useCallback(async () => {
    const cur = stateRef.current;
    if (!cur) return;
    setAuthBusy(true);
    const res = await linkGuestWithGoogle(cur);
    setAuthBusy(false);
    if (!res.ok) {
      notify(res.message, 'error');
      return;
    }
    if (res.user) {
      localStorage.removeItem('be_downfall_active_local_guest');
      setActiveGuestUid(null);
      setUser(res.user);
    }
    notify(res.message, 'success');
  }, [notify]);

  const logout = useCallback(async () => {
    await signOutAccount();
    localStorage.removeItem('be_downfall_active_local_guest');
    setActiveGuestUid(null);
    setState(null);
    setPhoneOpen(false);
    setPendingPurchase(null);
    setViewingReceipt(null);
    setSection('home');
  }, []);

  const runMutation = useCallback(
    async (
      action: string,
      params: Record<string, unknown>,
      localFn: (
        s: EmpireState,
        t: number,
        txId: string,
      ) => { ok: boolean; error?: string; state?: EmpireState; receipt?: DigitalReceipt },
      successMsg?: string,
      explicitTxId?: string,
    ): Promise<{ ok: boolean; error?: string; receipt?: DigitalReceipt }> => {
      const cur = stateRef.current;
      if (!cur) return { ok: false, error: 'Session not ready.' };
      const t = Date.now();
      const txId = explicitTxId || makeTxId(action);
      setActionBusy(true);
      try {
        const srv = await sendServerEmpireAction(user, { ...params, action, txId });
        if (srv.ok && srv.state) {
          setState(srv.state);
          setSyncLabel(srv.serverAuthoritative ? 'Cloud verified' : 'Cloud synced');
          setNowMs(t);
          if (successMsg) notify(successMsg, 'success');
          const found = srv.state.receipts?.find((r) => r.txId === txId) || srv.state.receipts?.[0];
          return { ok: true, receipt: found };
        }
        if (!srv.skipped && srv.error) {
          if (!explicitTxId) notify(srv.error, 'error');
          return { ok: false, error: srv.error };
        }
        const out = localFn(cur, t, txId);
        if (!out.ok || !out.state) {
          if (!explicitTxId) notify(out.error || 'Action failed.', 'error');
          return { ok: false, error: out.error || 'Action failed.' };
        }
        writeLocalEmpireState(out.state);
        setState(out.state);
        setNowMs(t);
        if (successMsg) notify(successMsg, 'success');
        return { ok: true, receipt: out.receipt || out.state.receipts?.[0] };
      } finally {
        setActionBusy(false);
      }
    },
    [user, notify],
  );

  const executePendingPurchase = useCallback(
    async (txId: string) => {
      const req = pendingPurchase;
      if (!req) return { ok: false, error: 'No pending purchase.' };
      const p = req.payload;

      switch (req.action) {
        case 'convert_black': {
          const blackAmount = Number(p.amount) || req.amount;
          return runMutation(
            'convert',
            { amount: blackAmount },
            (s, t, id) => applyConvertBlackToWhite(s, blackAmount, t, id),
            undefined,
            txId,
          );
        }
        case 'business_buy': {
          const catalogId = String(p.catalogId || req.itemId);
          return runMutation(
            'business_buy',
            { catalogId },
            (s, t, id) => applyBuyBusiness(s, catalogId, t, id, economyOverrides),
            undefined,
            txId,
          );
        }
        case 'business_upgrade': {
          const businessId = String(p.businessId);
          return runMutation(
            'business_upgrade',
            { businessId },
            (s, t, id) => applyStartBusinessUpgrade(s, businessId, t, id),
            undefined,
            txId,
          );
        }
        case 'property_buy': {
          const catalogId = String(p.catalogId || req.itemId);
          return runMutation(
            'property_buy',
            { catalogId },
            (s, t, id) => applyBuyProperty(s, catalogId, t, id, economyOverrides),
            undefined,
            txId,
          );
        }
        case 'bank_upgrade':
          return runMutation(
            'bank_upgrade',
            {},
            (s, t, id) => applyBankUpgrade(s, t, id),
            undefined,
            txId,
          );
        case 'market_buy': {
          const symbol = String(p.symbol || req.itemId);
          const quantity = Number(p.quantity) || 1;
          return runMutation(
            'market_trade',
            { symbol, side: 'buy', quantity },
            (s, t, id) => applyMarketTrade(s, symbol, 'buy', quantity, t, id, economyOverrides),
            undefined,
            txId,
          );
        }
        case 'vehicle_buy': {
          const catalogId = String(p.catalogId || req.itemId);
          return runMutation(
            'vehicle_buy',
            { catalogId },
            (s, t, id) => applyBuyVehicle(s, catalogId, t, id),
            undefined,
            txId,
          );
        }
        case 'sim_buy': {
          const packageId = String(p.packageId || req.itemId);
          return runMutation(
            'sim_buy',
            { packageId },
            (s, t, id) => applyBuySimPackage(s, packageId, t, id),
            undefined,
            txId,
          );
        }
        case 'theme_buy': {
          const themeId = String(p.themeId || req.itemId);
          return runMutation(
            'theme_buy',
            { themeId },
            (s, t, id) => applyBuyOrEquipTheme(s, themeId, t, id),
            undefined,
            txId,
          );
        }
        default:
          return { ok: false, error: 'Unsupported purchase action.' };
      }
    },
    [pendingPurchase, runMutation, economyOverrides],
  );

  const recordDeclinedPurchase = useCallback(
    async (txId: string, reason: string, total: number) => {
      const req = pendingPurchase;
      const cur = stateRef.current;
      if (!req || !cur) return;
      const payload = {
        txId,
        itemId: req.itemId,
        itemName: req.itemName,
        itemCategory: req.itemCategory,
        itemDescription: req.itemDescription,
        currency: req.currency,
        amount: req.amount,
        tax: req.tax ?? 0,
        fees: req.fees ?? 0,
        total,
        reason,
      };
      await runMutation(
        'record_failed_tx',
        payload,
        (s, t) => ({ ok: true, state: applyRecordFailedPurchase(s, payload, t) }),
        undefined,
        `recfail_${txId}`,
      );
    },
    [pendingPurchase, runMutation],
  );

  const actions = useMemo(
    () => ({
      requestPurchase: (req: PurchasePreviewRequest) => {
        setPendingPurchase(req);
      },
      equipOwnedTheme: (themeId: string, name: string) =>
        runMutation(
          'theme_buy',
          { themeId },
          (s, t, id) => applyBuyOrEquipTheme(s, themeId, t, id),
          `Applied theme: ${name}.`,
        ),
      toggleBusiness: (businessId: string) =>
        runMutation(
          'business_toggle',
          { businessId },
          (s, t) => applyToggleBusinessOperational(s, businessId, t),
          'Business operating status updated.',
        ),
      collectBusinessBlackCash: (businessId: string) =>
        runMutation(
          'business_collect_bc',
          { businessId },
          (s, t) => applyCollectBusinessProfitAsBlackCash(s, businessId, t),
          'Collected business profit in Black Cash (0 BE).',
        ),
      chooseBusinessBeCycle: (businessId: string) =>
        runMutation(
          'business_choose_be',
          { businessId },
          (s, t) => applyChooseBusinessBeCycle(s, businessId, t),
          '24-hour BE generation cycle started.',
        ),
      claimBusinessBeReward: (businessId: string) =>
        runMutation(
          'business_claim_be',
          { businessId },
          (s, t) => applyClaimBusinessBeReward(s, businessId, t),
          'Claimed BE currency reward.',
        ),
      sellBusiness: (businessId: string) =>
        runMutation(
          'business_sell',
          { businessId },
          (s, t) => applySellBusiness(s, businessId, t),
          'Business liquidated into White Cash.',
        ),
      sellProperty: (propertyId: string) =>
        runMutation(
          'property_sell',
          { propertyId },
          (s, t) => applySellProperty(s, propertyId, t),
          'Property sold in original purchase currency.',
        ),
      claimPropertyRent: (propertyId: string | 'all' = 'all') =>
        runMutation(
          'property_rent',
          { propertyId },
          (s, t) => applyClaimPropertyRent(s, propertyId, t),
          'Collected NPC tenant rent into White Cash.',
        ),
      bankDeposit: (amount: number) =>
        runMutation(
          'bank_deposit',
          { amount },
          (s, t) => applyBankDeposit(s, amount, t),
          'Deposited principal into Business Empire Bank.',
        ),
      bankWithdraw: (amount: number) =>
        runMutation(
          'bank_withdraw',
          { amount },
          (s, t) => applyBankWithdraw(s, amount, t),
          'Withdrew principal into White Cash.',
        ),
      bankClaimInterest: () =>
        runMutation(
          'bank_interest',
          {},
          (s, t) => applyBankClaimInterest(s, t),
          'Simple interest claimed into White Cash.',
        ),
      executeMarketTrade: async (symbol: string, side: 'buy' | 'sell', quantity: number) => {
        const res = await runMutation(
          'market_trade',
          { symbol, side, quantity },
          (s, t, id) => applyMarketTrade(s, symbol, side, quantity, t, id, economyOverrides),
        );
        if (res.ok) {
          const msg = res.receipt?.itemDescription || `${side.toUpperCase()} ${quantity} ${symbol} executed.`;
          notify(msg, 'success');
        }
        return res;
      },
      sellMarket: (symbol: string, quantity: number) =>
        runMutation(
          'market_trade',
          { symbol, side: 'sell', quantity },
          (s, t, id) => applyMarketTrade(s, symbol, 'sell', quantity, t, id, economyOverrides),
          `Sold ${quantity} ${symbol}.`,
        ),
      sellVehicle: (vehicleId: string) =>
        runMutation(
          'vehicle_sell',
          { vehicleId },
          (s, t) => applySellVehicle(s, vehicleId, t),
          'Vehicle resold at depreciated value.',
        ),
      sendP2pTransfer: async (toUid: string, currency: 'blackCash' | 'whiteCash', amount: number) => {
        const cur = stateRef.current;
        if (!cur) return false;
        const t = Date.now();
        const check = applyLocalP2pValidation(cur, currency, amount, t);
        if (!check.ok) {
          notify(check.error || 'Transfer invalid.', 'error');
          return false;
        }
        const txId = makeTxId('p2p');
        setActionBusy(true);
        try {
          const srv = await sendServerEmpireAction(user, {
            action: 'p2p_transfer',
            txId,
            toUid,
            currency,
            amount,
          });
          if (srv.ok && srv.state) {
            setState(srv.state);
            notify('Direct P2P transfer completed.', 'success');
            return true;
          }
          if (srv.error) {
            notify(srv.error, 'error');
            return false;
          }
          notify(
            'P2P transfers require an online Firebase-verified recipient account. Trade quota was NOT consumed.',
            'error',
          );
          return false;
        } finally {
          setActionBusy(false);
        }
      },
      sendDirectMessage: async (toUid: string, text: string) => {
        const cur = stateRef.current;
        if (!cur) return false;
        const t = Date.now();
        const sim = getSimStatus(cur.activeSim, t);
        if (!sim.active || !sim.canMessage || !cur.activeSim) {
          notify('Active SIM with remaining message quota required.', 'error');
          return false;
        }
        const clean = text.trim().slice(0, 280);
        if (!clean) return false;
        const txId = makeTxId('dm');
        const srv = await sendServerEmpireAction(user, {
          action: 'send_dm',
          txId,
          toUid,
          text: clean,
        });
        if (srv.ok && srv.state) {
          setState(srv.state);
          return true;
        }
        if (!srv.skipped && srv.error) {
          notify(srv.error, 'error');
          return false;
        }
        const pairId = [cur.uid, toUid].sort().join('_');
        const next: EmpireState = {
          ...cur,
          updatedAtMs: t,
          activeSim: {
            ...cur.activeSim,
            messagesRemaining: cur.activeSim.messagesRemaining - 1,
          },
          messages: [
            { id: txId, pairId, fromUid: cur.uid, fromName: cur.username, toUid, text: clean, tsMs: t },
            ...cur.messages,
          ].slice(0, 100),
        };
        writeLocalEmpireState(next);
        setState(next);
        return true;
      },
      addContact: (uid: string, username: string, note?: string) => {
        setState((prev) => {
          if (!prev) return prev;
          const cleanUid = uid.trim().slice(0, 128);
          if (!cleanUid || cleanUid === prev.uid) return prev;
          if (prev.contacts.some((c) => c.uid === cleanUid)) return prev;
          const next: EmpireState = {
            ...prev,
            contacts: [
              {
                uid: cleanUid,
                username: username.trim().slice(0, 24) || cleanUid.slice(0, 10),
                note,
                addedAtMs: Date.now(),
              },
              ...prev.contacts,
            ].slice(0, 50),
          };
          writeLocalEmpireState(next);
          return next;
        });
        notify('Contact added.', 'success');
      },
      toggleBlockContact: (uid: string) => {
        setState((prev) => {
          if (!prev) return prev;
          const blocked = prev.blockedUids.includes(uid);
          const next: EmpireState = {
            ...prev,
            blockedUids: blocked
              ? prev.blockedUids.filter((x) => x !== uid)
              : [...prev.blockedUids, uid],
          };
          writeLocalEmpireState(next);
          return next;
        });
      },
      markNotificationsRead: () => {
        setState((prev) => {
          if (!prev) return prev;
          const next: EmpireState = {
            ...prev,
            notifications: prev.notifications.map((n) => ({ ...n, read: true })),
          };
          writeLocalEmpireState(next);
          return next;
        });
      },
      updateUsername: (name: string) => {
        const clean = name.trim().replace(/[^A-Za-z0-9_ ]/g, '').slice(0, 20);
        if (clean.length < 3) {
          notify('Display name must be at least 3 characters.', 'error');
          return;
        }
        setState((prev) => {
          if (!prev) return prev;
          const next: EmpireState = { ...prev, username: clean, updatedAtMs: Date.now() };
          writeLocalEmpireState(next);
          return next;
        });
        notify('Display name updated.', 'success');
      },
      toggleReducedGlass: () => {
        setState((prev) => {
          if (!prev) return prev;
          const next: EmpireState = {
            ...prev,
            reducedGlassMode: !prev.reducedGlassMode,
            updatedAtMs: Date.now(),
          };
          writeLocalEmpireState(next);
          return next;
        });
      },
      toggleSound: () => {
        setState((prev) => {
          if (!prev) return prev;
          const next: EmpireState = {
            ...prev,
            soundEnabled: !prev.soundEnabled,
            updatedAtMs: Date.now(),
          };
          writeLocalEmpireState(next);
          return next;
        });
      },
      toggleMusic: () => {
        setState((prev) => {
          if (!prev) return prev;
          const next: EmpireState = {
            ...prev,
            musicEnabled: !prev.musicEnabled,
            updatedAtMs: Date.now(),
          };
          writeLocalEmpireState(next);
          return next;
        });
      },
      toggleNotificationsPref: () => {
        setState((prev) => {
          if (!prev) return prev;
          const next: EmpireState = {
            ...prev,
            notificationsEnabled: !(prev.notificationsEnabled ?? true),
            updatedAtMs: Date.now(),
          };
          writeLocalEmpireState(next);
          return next;
        });
      },
      setLanguage: (lang: 'en' | 'ur' | 'es') => {
        setState((prev) => {
          if (!prev) return prev;
          const next: EmpireState = {
            ...prev,
            language: lang,
            updatedAtMs: Date.now(),
          };
          writeLocalEmpireState(next);
          return next;
        });
        notify('Language preference saved.', 'success');
      },
      toggleCompactMode: () => {
        setState((prev) => {
          if (!prev) return prev;
          const next: EmpireState = {
            ...prev,
            compactMode: !prev.compactMode,
            updatedAtMs: Date.now(),
          };
          writeLocalEmpireState(next);
          return next;
        });
      },
      openDocument: (docOrRefKey?: string) => {
        setFocusedDocKey(docOrRefKey || null);
        setSection('documents');
      },
      completeOnboarding: () => {
        setState((prev) => {
          if (!prev) return prev;
          const next: EmpireState = {
            ...prev,
            onboardingCompleted: true,
            updatedAtMs: Date.now(),
          };
          writeLocalEmpireState(next);
          return next;
        });
      },
      markWhatsNewSeen: () => {
        setWhatsNewOpen(false);
        setState((prev) => {
          if (!prev) return prev;
          const next: EmpireState = {
            ...prev,
            seenWhatsNewVersion: BE_ECONOMY_CONFIG.GAME_VERSION,
            updatedAtMs: Date.now(),
          };
          writeLocalEmpireState(next);
          return next;
        });
      },
      submitErrorReport: (
        category: ErrorReportEntry['category'],
        message: string,
        context?: string,
      ) =>
        runMutation(
          'submit_error_report',
          { category, message, context },
          (s, t) => ({ ok: true, state: applySubmitErrorReport(s, category, message, context, t) }),
          'Issue report recorded.',
        ),
      refreshLeaderboard,
      refreshMarketQuotes,
      loadAdminEconomy,
      saveAdminEconomy: async (nextOverrides: EconomyAdminOverrides, summaryNote: string) => {
        setAdminEconomy((prev) => ({ ...prev, saving: true }));
        const res = await postAdminEconomy(user, nextOverrides, summaryNote);
        setAdminEconomy((prev) => ({
          ...prev,
          saving: false,
          overrides: res.overrides ? sanitizeEconomyOverrides(res.overrides) : prev.overrides,
          auditLogs: res.auditEntry ? [res.auditEntry, ...prev.auditLogs].slice(0, 20) : prev.auditLogs,
        }));
        if (res.ok && res.overrides) {
          setEconomyOverrides(sanitizeEconomyOverrides(res.overrides));
          notify('Economy configuration saved and audited.', 'success');
          void refreshMarketQuotes(marketRange);
          return true;
        }
        notify(res.error || 'Failed to update economy configuration.', 'error');
        return false;
      },
      readCachedSnapshot: (uid: string) => readLocalEmpireState(uid),
    }),
    [runMutation, user, notify, refreshLeaderboard, refreshMarketQuotes, loadAdminEconomy, economyOverrides, marketRange],
  );

  const summary = useMemo(() => {
    if (!state) {
      return {
        netWorth: 0,
        portfolioValue: 0,
        cashflow: {
          bizNetBlackCash: 0,
          propRentWhiteCash: 0,
          propMaintWhiteCash: 0,
          vehUpkeepWhiteCash: 0,
          bankInterestWhiteCash: 0,
          netWhiteCashPerHour: 0,
          operationalCount: 0,
        },
        unreadNotifs: 0,
        pendingBizBlackCash: 0,
        readyBeClaimsCount: 0,
        pendingPropRent: 0,
        simStatus: { active: false, remainingMs: 0, canMessage: false, canTrade: false },
      };
    }
    const readyBeClaimsCount = state.businesses.filter(
      (b) => b.operational && b.beCycleReadyAtMs && nowMs >= b.beCycleReadyAtMs,
    ).length;
    return {
      netWorth: computeNetWorthWhiteCash(state, nowMs, economyOverrides),
      portfolioValue: computePortfolioValueWhiteCash(state, nowMs, economyOverrides),
      cashflow: computeHourlyCashflowBreakdown(state, economyOverrides),
      unreadNotifs: state.notifications.filter((n) => !n.read).length,
      pendingBizBlackCash: state.businesses.reduce((a, b) => a + b.uncollectedProfitBlackCash, 0),
      readyBeClaimsCount,
      pendingPropRent: state.properties.reduce((a, p) => a + p.pendingRentWhiteCash, 0),
      simStatus: getSimStatus(state.activeSim, nowMs),
    };
  }, [state, nowMs, economyOverrides]);

  return {
    authReady,
    user,
    isAnonymousOrGuest: Boolean(!user || user.isAnonymous),
    state,
    syncLabel,
    isOnline,
    reconnecting,
    authBusy,
    authError,
    actionBusy,
    nowMs,
    serverOffsetMs,
    economyOverrides,
    marketRange,
    setMarketRange,
    liveQuotes,
    adminEconomy,
    section,
    setSection,
    phoneOpen,
    setPhoneOpen,
    phoneApp,
    setPhoneApp,
    toasts,
    dismissToast,
    leaderboard,
    lbLoading,
    summary,
    pendingPurchase,
    setPendingPurchase,
    executePendingPurchase,
    recordDeclinedPurchase,
    viewingReceipt,
    setViewingReceipt,
    focusedDocKey,
    setFocusedDocKey,
    whatsNewOpen,
    setWhatsNewOpen,
    loginGuest,
    loginGoogle,
    linkGoogle,
    logout,
    actions,
    notify,
  };
}

export type EmpireGameController = ReturnType<typeof useEmpireGame>;
