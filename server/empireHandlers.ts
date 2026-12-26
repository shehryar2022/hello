import {
  ALL_MARKET_ASSETS,
  BE_ECONOMY_CONFIG,
  getUtcDayKey,
  type CurrencyCode,
} from '../src/empire/config.js';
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
  applyMarketTrade,
  applyRecordFailedPurchase,
  applySellBusiness,
  applySellProperty,
  applySellVehicle,
  applyStartBusinessUpgrade,
  applySubmitErrorReport,
  applyToggleBusinessOperational,
  computeCryptoValueBlackCash,
  computeNetWorthWhiteCash,
  computeStockValueWhiteCash,
  createInitialEmpireState,
  getMarketQuote,
  getSimStatus,
  normalizeEmpireState,
  pushNotification,
  pushTx,
  sanitizeEconomyOverrides,
} from '../src/empire/engine.js';
import type {
  AdminAuditEntry,
  EconomyAdminOverrides,
  EmpireState,
  LeaderboardEntry,
  LegacyArchiveMeta,
} from '../src/empire/types.js';
import {
  getAdminDb,
  isServiceAccountConfigured,
  verifyBearerAuth,
  type VerifiedBearerAuth,
} from './firebaseAdmin.js';
import {
  getServerFirestoreAdapter,
  isFirestorePermissionDenied,
  type DbAdapter,
} from './firestoreClient.js';
import {
  applyCorsHeaders,
  getQueryParam,
  readJsonBody,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './httpHelpers.js';

function getAuthHeader(req: ApiRequest): string | undefined {
  const val = req.headers.authorization;
  return Array.isArray(val) ? val[0] : val;
}

function extractBearerToken(req: ApiRequest): string {
  const header = getAuthHeader(req) || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

function sanitizeId(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128) : '';
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return typeof raw === 'string' ? raw.trim().slice(0, maxLen) : '';
}

function stateDocPath(uid: string): string {
  return `empireStates/${uid}`;
}

function receiptDocPath(uid: string, txId: string): string {
  return `empireStates/${uid}/receipts/${txId}`;
}

function exchangeDailyDocPath(uid: string, dayKey: string): string {
  return `empireStates/${uid}/exchangeDaily/${dayKey}`;
}

const ECONOMY_CONFIG_DOC_PATH = 'empireConfig/economy';

function isAuthorizedEconomyAdmin(auth: VerifiedBearerAuth | null): boolean {
  const configured = String(
    process.env.ADMIN_ECONOMY_EMAIL || process.env.OWNER_COADMIN_EMAIL || '',
  )
    .trim()
    .toLowerCase();
  const actual = String(auth?.email || '').trim().toLowerCase();
  return Boolean(auth?.uid && auth.emailVerified === true && configured && actual === configured);
}

async function readServerEconomyOverrides(db?: DbAdapter): Promise<EconomyAdminOverrides> {
  try {
    if (db) {
      const snap = await db.getDoc(ECONOMY_CONFIG_DOC_PATH);
      if (snap.exists && snap.data) return sanitizeEconomyOverrides(snap.data);
    } else if (isServiceAccountConfigured()) {
      const adminDb = await getAdminDb();
      const snap = await adminDb.doc(ECONOMY_CONFIG_DOC_PATH).get();
      if (snap.exists) return sanitizeEconomyOverrides(snap.data());
    }
  } catch {
    // Default config safely when empireConfig/economy does not yet exist
  }
  return sanitizeEconomyOverrides(null);
}

async function syncPublicLeaderboardEntry(
  db: DbAdapter,
  state: EmpireState,
  nowMs: number,
  overrides: EconomyAdminOverrides,
): Promise<void> {
  try {
    const payload = {
      uid: state.uid,
      username: state.username,
      netWorthWhiteCash: computeNetWorthWhiteCash(state, nowMs, overrides),
      businessCount: state.businesses.length,
      propertyCount: state.properties.length,
      vehicleCount: state.vehicles.length,
      stockValueWhiteCash: computeStockValueWhiteCash(state, nowMs, overrides),
      cryptoValueBlackCash: computeCryptoValueBlackCash(state, nowMs, overrides),
      updatedAtMs: nowMs,
    };
    await db.setDoc(`empireLeaderboard/${state.uid}`, payload);
  } catch {
    // Non-fatal: leaderboard sync never blocks player mutations or state loads
  }
}

async function readLegacyArchive(
  db: ReturnType<typeof getServerFirestoreAdapter>,
  uid: string,
): Promise<LegacyArchiveMeta | undefined> {
  try {
    const [playerSnap, saveSnap] = await Promise.all([
      db.getDoc(`players/${uid}`),
      db.getDoc(`saves/${uid}`),
    ]);
    if (!playerSnap.exists && !saveSnap.exists) return undefined;
    const pData = playerSnap.data || {};
    const sEnvelope = (saveSnap.data || {}) as { save?: Record<string, unknown> };
    const sData = sEnvelope.save || {};
    const legacyBuildings =
      sData.b && typeof sData.b === 'object' ? Object.keys(sData.b).length : undefined;
    return {
      hadLegacySave: true,
      legacyUsername: typeof pData.username === 'string' ? pData.username : undefined,
      legacyCountryName: typeof pData.countryName === 'string' ? pData.countryName : undefined,
      legacyCash:
        typeof pData.cash === 'number'
          ? pData.cash
          : typeof sData.cash === 'number'
            ? sData.cash
            : undefined,
      legacyGems:
        typeof pData.gems === 'number'
          ? pData.gems
          : typeof sData.gems === 'number'
            ? sData.gems
            : undefined,
      legacyBuddyCoins:
        typeof pData.buddyCoins === 'number'
          ? pData.buddyCoins
          : typeof sData.buddyCoins === 'number'
            ? sData.buddyCoins
            : undefined,
      legacyRank:
        typeof pData.rank === 'number'
          ? pData.rank
          : typeof sData.rank === 'number'
            ? sData.rank
            : undefined,
      legacyLevel:
        typeof pData.level === 'number'
          ? pData.level
          : typeof sData.lv === 'number'
            ? sData.lv
            : undefined,
      legacyBuildingsCount: legacyBuildings,
      archivedAtMs: Date.now(),
    };
  } catch {
    return undefined;
  }
}

export async function handleEmpireQuotes(req: ApiRequest, res: ApiResponse): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, error: 'Origin not allowed.' });
    return;
  }
  const rangeParam = getQueryParam(req, 'range');
  const range: '5m' | '1h' | '24h' | '7d' | '30d' | 'all' =
    rangeParam === '5m' ||
    rangeParam === '1h' ||
    rangeParam === '7d' ||
    rangeParam === '30d' ||
    rangeParam === 'all'
      ? rangeParam
      : '24h';
  const nowMs = Date.now();
  const bucketMs = BE_ECONOMY_CONFIG.MARKET_BUCKET_MS;
  const nextTickAtMs = (Math.floor(nowMs / bucketMs) + 1) * bucketMs;
  const token = extractBearerToken(req);
  const overrides = await readServerEconomyOverrides(
    token ? getServerFirestoreAdapter(token) : undefined,
  );
  const quotes = ALL_MARKET_ASSETS.map((def) => getMarketQuote(def, nowMs, range, overrides));
  sendJson(res, 200, {
    ok: true,
    serverNowMs: nowMs,
    tickIntervalMs: bucketMs,
    nextTickAtMs,
    range,
    quotes,
  });
}

export async function handleEmpireState(req: ApiRequest, res: ApiResponse): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, error: 'Origin not allowed.' });
    return;
  }
  if (req.method !== 'GET') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    return;
  }

  const auth = await verifyBearerAuth(getAuthHeader(req));
  const token = extractBearerToken(req);
  if (!auth?.uid || !token) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Sign in required.' });
    return;
  }

  const nowMs = Date.now();
  const db = getServerFirestoreAdapter(token);

  try {
    const [snap, overrides] = await Promise.all([
      db.getDoc(stateDocPath(auth.uid)),
      readServerEconomyOverrides(db),
    ]);
    let state: EmpireState;
    const normalized = snap.exists && snap.data ? normalizeEmpireState(snap.data, nowMs) : null;
    if (normalized) {
      state = accrueEmpireState(normalized, nowMs, overrides);
      if (snap.data && (snap.data as { schemaVersion?: number }).schemaVersion !== 3) {
        await db.setDoc(stateDocPath(auth.uid), state as unknown as Record<string, unknown>);
      }
    } else {
      const legacy = await readLegacyArchive(db, auth.uid);
      const defaultName =
        legacy?.legacyUsername ||
        (auth.email ? auth.email.split('@')[0] : '') ||
        `Operator_${auth.uid.slice(0, 5)}`;
      state = createInitialEmpireState(auth.uid, defaultName, nowMs, legacy);
      await db.setDoc(stateDocPath(auth.uid), state as unknown as Record<string, unknown>);
    }

    await syncPublicLeaderboardEntry(db, state, nowMs, overrides);

    sendJson(res, 200, {
      ok: true,
      serverNowMs: nowMs,
      serverAuthoritative: isServiceAccountConfigured(),
      overrides,
      state,
    });
  } catch (err) {
    if (isFirestorePermissionDenied(err)) {
      sendJson(res, 403, {
        ok: false,
        code: 'FIRESTORE_RULES_PENDING',
        error:
          'Server rules for empireStates have not been deployed yet. Using local session safely.',
        serverNowMs: nowMs,
      });
      return;
    }
    console.error('[empire/state] error:', err);
    sendJson(res, 500, { ok: false, error: 'Unable to load game state.' });
  }
}

export async function handleEmpireLeaderboard(req: ApiRequest, res: ApiResponse): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, error: 'Origin not allowed.' });
    return;
  }

  const auth = await verifyBearerAuth(getAuthHeader(req));
  const token = extractBearerToken(req);
  if (!auth?.uid || !token) {
    sendJson(res, 200, { ok: true, entries: [], serverNowMs: Date.now() });
    return;
  }

  const nowMs = Date.now();
  const db = getServerFirestoreAdapter(token);
  try {
    // Public standings only — never expose private balances, transactions, or receipts
    const entriesMap = new Map<string, LeaderboardEntry>();
    try {
      const empireRows = await db.queryCollection('empireLeaderboard', {
        orderByField: 'netWorthWhiteCash',
        direction: 'DESC',
        limit: 40,
      });
      for (const row of empireRows) {
        const d = row.data || {};
        entriesMap.set(row.id, {
          uid: row.id,
          username:
            typeof d.username === 'string' && d.username
              ? d.username
              : `Player_${row.id.slice(0, 5)}`,
          netWorthWhiteCash:
            typeof d.netWorthWhiteCash === 'number' && Number.isFinite(d.netWorthWhiteCash)
              ? d.netWorthWhiteCash
              : 0,
          businessCount: typeof d.businessCount === 'number' ? d.businessCount : 0,
          propertyCount: typeof d.propertyCount === 'number' ? d.propertyCount : 0,
          vehicleCount: typeof d.vehicleCount === 'number' ? d.vehicleCount : 0,
          stockValueWhiteCash: typeof d.stockValueWhiteCash === 'number' ? d.stockValueWhiteCash : 0,
          cryptoValueBlackCash: typeof d.cryptoValueBlackCash === 'number' ? d.cryptoValueBlackCash : 0,
          isSelf: row.id === auth.uid,
        });
      }
    } catch {
      // Fall back to players if empireLeaderboard collection/rules not initialized yet
    }

    try {
      const legacyRows = await db.queryCollection('players', {
        orderByField: 'gdp',
        direction: 'DESC',
        limit: 25,
      });
      for (const row of legacyRows) {
        if (entriesMap.has(row.id)) continue;
        const d = row.data || {};
        entriesMap.set(row.id, {
          uid: row.id,
          username:
            typeof d.username === 'string' && d.username
              ? d.username
              : `Player_${row.id.slice(0, 5)}`,
          netWorthWhiteCash: typeof d.gdp === 'number' && Number.isFinite(d.gdp) ? d.gdp : 0,
          businessCount:
            d.stats &&
            typeof d.stats === 'object' &&
            typeof (d.stats as { buildings?: unknown }).buildings === 'number'
              ? (d.stats as { buildings: number }).buildings
              : 0,
          propertyCount: 0,
          vehicleCount: 0,
          stockValueWhiteCash: 0,
          cryptoValueBlackCash: 0,
          isSelf: row.id === auth.uid,
        });
      }
    } catch {
      // Ignore legacy fallback error
    }

    const entries = Array.from(entriesMap.values())
      .sort((a, b) => b.netWorthWhiteCash - a.netWorthWhiteCash)
      .slice(0, 40);
    sendJson(res, 200, { ok: true, entries, serverNowMs: nowMs });
  } catch (err) {
    console.warn('[empire/leaderboard] fallback empty:', err instanceof Error ? err.message : err);
    sendJson(res, 200, { ok: true, entries: [], serverNowMs: nowMs });
  }
}

export async function handleEmpireAction(req: ApiRequest, res: ApiResponse): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, error: 'Origin not allowed.' });
    return;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    return;
  }

  const auth = await verifyBearerAuth(getAuthHeader(req));
  const token = extractBearerToken(req);
  if (!auth?.uid || !token) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Sign in required.' });
    return;
  }

  const body = (await readJsonBody(req)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') {
    sendJson(res, 400, { ok: false, error: 'Invalid request body.' });
    return;
  }

  const action = sanitizeText(body.action, 48);
  const txId = sanitizeId(body.txId);
  if (!action || !txId) {
    sendJson(res, 400, { ok: false, error: 'Missing action or txId.' });
    return;
  }

  const nowMs = Date.now();
  const db = getServerFirestoreAdapter(token);
  const overrides = await readServerEconomyOverrides(db);

  try {
    const result = await db.runTransaction(async (tx) => {
      // Idempotency guard against duplicate or replayed transaction requests
      const existingReceipt = await tx.get(receiptDocPath(auth.uid, txId));
      if (existingReceipt.exists) {
        return { ok: false, status: 409, error: 'Duplicate transaction ignored.' };
      }

      const snap = await tx.get(stateDocPath(auth.uid));
      const normalized = snap.exists && snap.data ? normalizeEmpireState(snap.data, nowMs) : null;
      let state: EmpireState;
      if (normalized) {
        state = accrueEmpireState(normalized, nowMs, overrides);
      } else {
        const defaultName =
          (auth.email ? auth.email.split('@')[0] : '') || `Operator_${auth.uid.slice(0, 5)}`;
        state = createInitialEmpireState(auth.uid, defaultName, nowMs);
      }

      let outcome: { ok: boolean; error?: string; state?: EmpireState } = {
        ok: false,
        error: 'Unknown action.',
      };

      switch (action) {
        case 'convert': {
          const dayKey = getUtcDayKey(nowMs);
          const dailySnap = await tx.get(exchangeDailyDocPath(auth.uid, dayKey));
          const serverDailyUsed =
            dailySnap.exists &&
            dailySnap.data &&
            typeof dailySnap.data.usedBlack === 'number'
              ? dailySnap.data.usedBlack
              : state.dailyExchangeDayKey === dayKey
                ? state.dailyExchangeUsedBlack
                : 0;
          const syncedState: EmpireState = {
            ...state,
            dailyExchangeDayKey: dayKey,
            dailyExchangeUsedBlack: Math.max(state.dailyExchangeUsedBlack, serverDailyUsed),
          };
          outcome = applyConvertBlackToWhite(syncedState, Number(body.amount), nowMs, txId);
          if (outcome.ok && outcome.state) {
            tx.set(exchangeDailyDocPath(auth.uid, dayKey), {
              uid: auth.uid,
              dayKey,
              usedBlack: outcome.state.dailyExchangeUsedBlack,
              updatedAtMs: nowMs,
            });
          }
          break;
        }
        case 'business_buy':
          outcome = applyBuyBusiness(state, sanitizeId(body.catalogId), nowMs, txId, overrides);
          break;
        case 'business_upgrade':
          outcome = applyStartBusinessUpgrade(state, sanitizeId(body.businessId), nowMs, txId);
          break;
        case 'business_toggle':
          outcome = applyToggleBusinessOperational(state, sanitizeId(body.businessId), nowMs);
          break;
        case 'business_collect_bc':
          outcome = applyCollectBusinessProfitAsBlackCash(
            state,
            sanitizeId(body.businessId),
            nowMs,
          );
          break;
        case 'business_choose_be':
          outcome = applyChooseBusinessBeCycle(state, sanitizeId(body.businessId), nowMs);
          break;
        case 'business_claim_be':
          outcome = applyClaimBusinessBeReward(state, sanitizeId(body.businessId), nowMs);
          break;
        case 'business_sell':
          outcome = applySellBusiness(state, sanitizeId(body.businessId), nowMs);
          break;
        case 'property_buy':
          outcome = applyBuyProperty(state, sanitizeId(body.catalogId), nowMs, txId, overrides);
          break;
        case 'property_sell':
          outcome = applySellProperty(state, sanitizeId(body.propertyId), nowMs);
          break;
        case 'property_rent':
          outcome = applyClaimPropertyRent(state, sanitizeId(body.propertyId) || 'all', nowMs);
          break;
        case 'bank_deposit':
          outcome = applyBankDeposit(state, Number(body.amount), nowMs);
          break;
        case 'bank_withdraw':
          outcome = applyBankWithdraw(state, Number(body.amount), nowMs);
          break;
        case 'bank_interest':
          outcome = applyBankClaimInterest(state, nowMs);
          break;
        case 'bank_upgrade':
          outcome = applyBankUpgrade(state, nowMs, txId);
          break;
        case 'market_trade': {
          const symbol = sanitizeText(body.symbol, 12).toUpperCase();
          const side = body.side === 'sell' ? 'sell' : 'buy';
          outcome = applyMarketTrade(
            state,
            symbol,
            side,
            Number(body.quantity),
            nowMs,
            txId,
            overrides,
          );
          break;
        }
        case 'vehicle_buy':
          outcome = applyBuyVehicle(state, sanitizeId(body.catalogId), nowMs, txId);
          break;
        case 'vehicle_sell':
          outcome = applySellVehicle(state, sanitizeId(body.vehicleId), nowMs);
          break;
        case 'sim_buy':
          outcome = applyBuySimPackage(state, sanitizeId(body.packageId), nowMs, txId);
          break;
        case 'theme_buy':
          outcome = applyBuyOrEquipTheme(state, sanitizeId(body.themeId), nowMs, txId);
          break;
        case 'record_failed_tx': {
          const cur: CurrencyCode =
            body.currency === 'blackCash' || body.currency === 'be' ? body.currency : 'whiteCash';
          const next = applyRecordFailedPurchase(
            state,
            {
              txId,
              itemId: sanitizeId(body.itemId) || 'item',
              itemName: sanitizeText(body.itemName, 90) || 'Purchase Attempt',
              itemCategory: sanitizeText(body.itemCategory, 48) || 'General',
              itemDescription: sanitizeText(body.itemDescription, 140) || 'Declined attempt',
              currency: cur,
              amount: Number(body.amount) || 0,
              tax: Number(body.tax) || 0,
              fees: Number(body.fees) || 0,
              total: Number(body.total) || 0,
              reason: sanitizeText(body.reason, 100) || 'INSUFFICIENT BALANCE',
            },
            nowMs,
          );
          outcome = { ok: true, state: next };
          break;
        }
        case 'submit_error_report': {
          const catRaw = sanitizeText(body.category, 16);
          const category =
            catRaw === 'economy' || catRaw === 'payment' || catRaw === 'ui' || catRaw === 'other'
              ? catRaw
              : 'bug';
          outcome = {
            ok: true,
            state: applySubmitErrorReport(
              state,
              category,
              sanitizeText(body.message, 400),
              sanitizeText(body.context, 200),
              nowMs,
            ),
          };
          break;
        }
        case 'p2p_transfer': {
          const targetUid = sanitizeId(body.toUid);
          const currency = body.currency === 'blackCash' ? 'blackCash' : 'whiteCash';
          const amount = Math.floor(Number(body.amount) || 0);
          if (!targetUid || targetUid === auth.uid) {
            outcome = { ok: false, error: 'Enter a valid recipient player UID.' };
            break;
          }
          const simStatus = getSimStatus(state.activeSim, nowMs);
          if (!simStatus.active || !simStatus.canTrade || !state.activeSim) {
            outcome = { ok: false, error: 'Active SIM with remaining trade quota required.' };
            break;
          }
          if (amount < 1 || state[currency] < amount) {
            outcome = { ok: false, error: 'Insufficient balance. Trade quota not consumed.' };
            break;
          }
          const targetSnap = await tx.get(stateDocPath(targetUid));
          const targetNorm =
            targetSnap.exists && targetSnap.data ? normalizeEmpireState(targetSnap.data, nowMs) : null;
          if (!targetNorm) {
            outcome = {
              ok: false,
              error: 'Recipient empire account not found. Trade quota not consumed.',
            };
            break;
          }
          const targetState = accrueEmpireState(targetNorm, nowMs);
          const nextSender: EmpireState = {
            ...state,
            updatedAtMs: nowMs,
            rev: state.rev + 1,
            [currency]: Math.round((state[currency] - amount) * 100) / 100,
            activeSim: {
              ...state.activeSim,
              tradesRemaining: state.activeSim.tradesRemaining - 1,
            },
            transactions: pushTx(
              state,
              {
                kind: 'p2p_send',
                currency,
                amount: -amount,
                label: `Sent to ${targetState.username}`,
                counterparty: targetState.username,
              },
              nowMs,
              txId,
            ),
          };
          const nextTarget: EmpireState = {
            ...targetState,
            updatedAtMs: nowMs,
            rev: targetState.rev + 1,
            [currency]: Math.round((targetState[currency] + amount) * 100) / 100,
            transactions: pushTx(
              targetState,
              {
                kind: 'p2p_receive',
                currency,
                amount,
                label: `Received from ${state.username}`,
                counterparty: state.username,
              },
              nowMs,
              `${txId}_rx`,
            ),
            notifications: pushNotification(
              targetState,
              'Transfer Received',
              `${state.username} sent ${currency === 'blackCash' ? 'BC' : 'WC'} ${amount.toLocaleString()}.`,
              nowMs,
              'wallet',
            ),
          };
          tx.set(stateDocPath(targetUid), nextTarget as unknown as Record<string, unknown>);
          outcome = { ok: true, state: nextSender };
          break;
        }
        case 'send_dm': {
          const targetUid = sanitizeId(body.toUid);
          const text = sanitizeText(body.text, 280);
          if (!targetUid || targetUid === auth.uid || !text) {
            outcome = { ok: false, error: 'Recipient and message text are required.' };
            break;
          }
          const simStatus = getSimStatus(state.activeSim, nowMs);
          if (!simStatus.active || !simStatus.canMessage || !state.activeSim) {
            outcome = { ok: false, error: 'Active SIM with remaining message quota required.' };
            break;
          }
          const targetSnap = await tx.get(stateDocPath(targetUid));
          const pairId = [auth.uid, targetUid].sort().join('_');
          const msgEntry = {
            id: txId,
            pairId,
            fromUid: auth.uid,
            fromName: state.username,
            toUid: targetUid,
            text,
            tsMs: nowMs,
          };
          const nextSender: EmpireState = {
            ...state,
            updatedAtMs: nowMs,
            rev: state.rev + 1,
            activeSim: {
              ...state.activeSim,
              messagesRemaining: state.activeSim.messagesRemaining - 1,
            },
            messages: [msgEntry, ...state.messages].slice(0, 100),
          };
          if (targetSnap.exists && targetSnap.data) {
            const targetNorm = normalizeEmpireState(targetSnap.data, nowMs);
            if (targetNorm) {
              const nextTarget: EmpireState = {
                ...targetNorm,
                messages: [msgEntry, ...(targetNorm.messages || [])].slice(0, 100),
                notifications: pushNotification(
                  targetNorm,
                  `Message from ${state.username}`,
                  text.slice(0, 80),
                  nowMs,
                  'messages',
                ),
              };
              tx.set(stateDocPath(targetUid), nextTarget as unknown as Record<string, unknown>);
            }
          }
          outcome = { ok: true, state: nextSender };
          break;
        }
        default:
          outcome = { ok: false, error: `Unsupported action: ${action}` };
      }

      if (!outcome.ok || !outcome.state) {
        return { ok: false, status: 400, error: outcome.error || 'Action failed.' };
      }

      tx.set(stateDocPath(auth.uid), outcome.state as unknown as Record<string, unknown>);
      tx.set(receiptDocPath(auth.uid, txId), {
        txId,
        uid: auth.uid,
        action,
        netWorth: computeNetWorthWhiteCash(outcome.state, nowMs, overrides),
        createdAtMs: nowMs,
      });

      return { ok: true, status: 200, state: outcome.state };
    });

    if (!result.ok) {
      sendJson(res, result.status, { ok: false, error: result.error, serverNowMs: nowMs });
      return;
    }

    if (result.state) {
      await syncPublicLeaderboardEntry(db, result.state, nowMs, overrides);
    }

    sendJson(res, 200, {
      ok: true,
      serverNowMs: nowMs,
      serverAuthoritative: isServiceAccountConfigured(),
      state: result.state,
    });
  } catch (err) {
    if (isFirestorePermissionDenied(err)) {
      sendJson(res, 403, {
        ok: false,
        code: 'FIRESTORE_RULES_PENDING',
        error: 'Firestore rules for empireStates have not been deployed yet.',
        serverNowMs: nowMs,
      });
      return;
    }
    console.error('[empire/action] error:', action, err);
    sendJson(res, 500, { ok: false, error: 'Server transaction error.' });
  }
}

export async function handleEmpireAdminEconomy(
  req: ApiRequest,
  res: ApiResponse,
): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, error: 'Origin not allowed.' });
    return;
  }

  const auth = await verifyBearerAuth(getAuthHeader(req));
  const token = extractBearerToken(req);
  if (!auth?.uid || !token) {
    sendJson(res, 401, { ok: false, code: 'UNAUTHENTICATED', error: 'Sign in required.' });
    return;
  }
  if (!isAuthorizedEconomyAdmin(auth)) {
    sendJson(res, 403, {
      ok: false,
      authorized: false,
      error: 'Restricted to authorized game administrators.',
    });
    return;
  }

  const nowMs = Date.now();
  const db = getServerFirestoreAdapter(token);

  if (req.method === 'GET') {
    const overrides = await readServerEconomyOverrides(db);
    let auditLogs: AdminAuditEntry[] = [];
    try {
      const rows = await db.queryCollection('empireAdminAudit', {
        orderByField: 'tsMs',
        direction: 'DESC',
        limit: 20,
      });
      auditLogs = rows.map((r) => r.data as unknown as AdminAuditEntry);
    } catch {
      auditLogs = [];
    }
    sendJson(res, 200, {
      ok: true,
      authorized: true,
      overrides,
      auditLogs,
      serverNowMs: nowMs,
    });
    return;
  }

  if (req.method === 'POST') {
    const body = (await readJsonBody(req)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      sendJson(res, 400, { ok: false, error: 'Invalid configuration payload.' });
      return;
    }

    const previous = await readServerEconomyOverrides(db);
    const next = {
      ...sanitizeEconomyOverrides(body.overrides || body),
      updatedAtMs: nowMs,
      updatedByEmail: auth.email || 'admin',
    };
    const logId = sanitizeId(`adm_${nowMs.toString(36)}_${auth.uid.slice(0, 6)}`);
    const auditEntry: AdminAuditEntry = {
      id: logId,
      tsMs: nowMs,
      adminUid: auth.uid,
      adminEmail: auth.email || 'admin',
      summary: sanitizeText(body.summary, 180) || 'Updated global economy parameters',
      overrides: next,
      previousOverrides: previous,
    };

    try {
      await Promise.all([
        db.setDoc(ECONOMY_CONFIG_DOC_PATH, next as unknown as Record<string, unknown>),
        db.setDoc(`empireAdminAudit/${logId}`, auditEntry as unknown as Record<string, unknown>),
      ]);
      sendJson(res, 200, {
        ok: true,
        authorized: true,
        overrides: next,
        auditEntry,
        serverNowMs: nowMs,
      });
    } catch (err) {
      if (isFirestorePermissionDenied(err)) {
        sendJson(res, 403, {
          ok: false,
          error: 'Firestore rules for empireConfig/empireAdminAudit are not deployed yet.',
        });
        return;
      }
      console.error('[empire/admin-economy] write error:', err);
      sendJson(res, 500, { ok: false, error: 'Failed to save economy configuration.' });
    }
    return;
  }

  sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
}
