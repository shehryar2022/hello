import crypto from 'node:crypto';
import {
  AI_CHAT_LIMITS,
  AI_UPGRADE_LEVELS,
  MAX_AI_UPGRADE_LEVEL,
  calculateAiUpgradePrice,
  commitAiUsageSlot,
  computeAiQuotaStatus,
  getNextAiUpgradeDef,
  getUtcDayKey,
  releaseAiUsageSlot,
  reserveAiUsageSlot,
  type AiQuotaDocState,
  type AiUpgradePriceQuote,
} from '../src/game/aiAssistantConfig';
import {
  buildAssistantSystemPrompt,
  buildVerifiedEconomyContext,
  detectDisallowedIntent,
  generateGeminiReply,
  resolveGeminiModel,
  sanitizeAssistantHistory,
  sanitizeAssistantQuestion,
  type AssistantTurn,
} from './aiPrompt';
import { computeAuthoritativeCountryGdp, extractWalletDiamonds } from './economyGdp';
import {
  isFirebaseAdminCredentialError,
  verifyBearerAuth,
  type VerifiedBearerAuth,
} from './firebaseAdmin';
import {
  getServerFirestoreAdapter,
  isFirestorePermissionDenied,
  type DbAdapter,
} from './firestoreClient';
import {
  applyCorsHeaders,
  getQueryParam,
  readJsonBody,
  sendEmpty,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from './httpHelpers';

export interface AiUpgradeCatalogRow {
  level: number;
  name: string;
  dailyMessages: number;
  baseDiamondsCost: number;
  description: string;
  scaledDiamondsCost: number;
  multiplier: number;
}

export interface PersistedConversationSummary {
  id: string;
  title: string;
  lastMessagePreview: string;
  messageCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PersistedChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAtMs: number;
  model?: string;
}

export interface PersistedAiTransaction {
  txId: string;
  fromLevel: number;
  toLevel: number;
  previousDailyLimit: number;
  newDailyLimit: number;
  baseDiamondsCost: number;
  gdpAtPurchase: number;
  gdpMultiplier: number;
  diamondsPaid: number;
  balanceBefore: number;
  balanceAfter: number;
  createdAtMs: number;
}

export interface AiHandlerDeps {
  verifyAuth?: (authHeader: string | undefined) => Promise<VerifiedBearerAuth | null>;
  getDb?: (idToken: string) => DbAdapter;
  generateReply?: typeof generateGeminiReply;
  getGeminiApiKey?: () => string;
  getNowMs?: () => number;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{4,96}$/;

function buildUpgradeCatalog(gdp: number): AiUpgradeCatalogRow[] {
  return AI_UPGRADE_LEVELS.map((lvl) => {
    const quote = calculateAiUpgradePrice({
      baseDiamondsCost: lvl.baseDiamondsCost,
      gdp,
      level: lvl.level,
    });
    return {
      level: lvl.level,
      name: lvl.name,
      dailyMessages: lvl.dailyMessages,
      baseDiamondsCost: lvl.baseDiamondsCost,
      description: lvl.description,
      scaledDiamondsCost: quote.finalDiamonds,
      multiplier: quote.multiplier,
    };
  });
}

function buildNextUpgradeSummary(
  currentLevel: number,
  gdp: number,
  gems: number,
): (AiUpgradeCatalogRow & { quote: AiUpgradePriceQuote; canAfford: boolean }) | null {
  const nextDef = getNextAiUpgradeDef(currentLevel);
  if (!nextDef) return null;
  const quote = calculateAiUpgradePrice({
    baseDiamondsCost: nextDef.baseDiamondsCost,
    gdp,
    level: nextDef.level,
  });
  return {
    level: nextDef.level,
    name: nextDef.name,
    dailyMessages: nextDef.dailyMessages,
    baseDiamondsCost: nextDef.baseDiamondsCost,
    description: nextDef.description,
    scaledDiamondsCost: quote.finalDiamonds,
    multiplier: quote.multiplier,
    quote,
    canAfford: gems >= quote.finalDiamonds,
  };
}

function sanitizeConversationTitle(rawText: string): string {
  const cleaned = rawText
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, AI_CHAT_LIMITS.maxConversationTitleChars);
  return cleaned || 'New Chat';
}

function isValidSafeId(raw: unknown): raw is string {
  return typeof raw === 'string' && VALID_ID_RE.test(raw.trim());
}

async function loadConversationMessages(
  db: DbAdapter,
  uid: string,
  conversationId: string,
  limitCount = AI_CHAT_LIMITS.messagesPageSize,
): Promise<{ messages: PersistedChatMessage[]; hasMore: boolean }> {
  const rows = await db.queryCollection(`players/${uid}/aiConversations/${conversationId}/messages`, {
    orderByField: 'createdAtMs',
    direction: 'DESC',
    limit: limitCount + 1,
  });

  const hasMore = rows.length > limitCount;
  const sliceRows = rows.slice(0, limitCount).reverse();
  const messages: PersistedChatMessage[] = sliceRows.map((d) => {
    const data = d.data;
    return {
      id: d.id,
      role: data.role === 'model' ? 'model' : 'user',
      text: String(data.text || ''),
      createdAtMs: Number(data.createdAtMs || 0),
      ...(typeof data.model === 'string' && data.model ? { model: data.model } : {}),
    };
  });

  return { messages, hasMore };
}

function handleStorageError(res: ApiResponse, err: unknown, fallbackCode: string, fallbackMsg: string): void {
  if (isFirestorePermissionDenied(err)) {
    sendJson(res, 403, {
      ok: false,
      code: 'FIRESTORE_RULES_UPDATE_REQUIRED',
      error:
        'Publish the updated firestore.rules in Firebase Console so AI usage, chat history, and Diamond upgrades can sync to Firestore.',
    });
    return;
  }
  if (isFirebaseAdminCredentialError(err)) {
    sendJson(res, 503, {
      ok: false,
      code: 'FIREBASE_CONFIG_ERROR',
      error: 'Unable to authenticate with Firestore for your player session.',
    });
    return;
  }
  const msg = err instanceof Error ? err.message : fallbackMsg;
  sendJson(res, 500, { ok: false, code: fallbackCode, error: msg || fallbackMsg });
}

/**
 * GET /api/ai/status — returns authenticated user's UTC daily quota, GDP-scaled upgrade pricing,
 * Diamond balance, recent upgrade transactions, conversation list, and active conversation messages.
 * POST /api/ai/status — creates, clears, deletes, or loads a specific conversation.
 */
export async function handleAiStatus(
  req: ApiRequest,
  res: ApiResponse,
  deps: AiHandlerDeps = {},
): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, code: 'ORIGIN_NOT_ALLOWED', error: 'Origin not allowed.' });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return;
  }

  const verifyAuth = deps.verifyAuth || verifyBearerAuth;
  const authRes = await verifyAuth(req.headers.authorization);
  if (!authRes) {
    sendJson(res, 401, {
      ok: false,
      code: 'UNAUTHORIZED',
      error: 'Please sign in to access the AI Assistant.',
    });
    return;
  }
  const { uid, idToken } = authRes;
  const db = (deps.getDb || getServerFirestoreAdapter)(idToken);
  const nowMs = (deps.getNowMs || Date.now)();

  if (req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const action = String(body.action || '').trim();

      if (action === 'new_conversation') {
        const convId = `conv_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
        const convPath = `players/${uid}/aiConversations/${convId}`;
        await db.setDoc(
          convPath,
          {
            id: convId,
            uid,
            title: 'New Chat',
            lastMessagePreview: '',
            messageCount: 0,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          },
          { serverTimestampFields: ['createdAt', 'updatedAt'] },
        );
        sendJson(res, 200, {
          ok: true,
          conversation: {
            id: convId,
            title: 'New Chat',
            lastMessagePreview: '',
            messageCount: 0,
            createdAtMs: nowMs,
            updatedAtMs: nowMs,
          },
          messages: [],
        });
        return;
      }

      if (action === 'clear_conversation') {
        const convId = body.conversationId;
        if (!isValidSafeId(convId)) {
          sendJson(res, 400, { ok: false, code: 'INVALID_CONVERSATION_ID', error: 'Invalid conversation ID.' });
          return;
        }
        const convPath = `players/${uid}/aiConversations/${convId.trim()}`;
        const convSnap = await db.getDoc(convPath);
        if (!convSnap.exists) {
          sendJson(res, 404, { ok: false, code: 'NOT_FOUND', error: 'Conversation not found.' });
          return;
        }
        await db.deleteCollectionDocs(`${convPath}/messages`);
        await db.updateDoc(
          convPath,
          {
            title: 'New Chat',
            lastMessagePreview: '',
            messageCount: 0,
            updatedAtMs: nowMs,
          },
          { serverTimestampFields: ['updatedAt'] },
        );
        sendJson(res, 200, { ok: true, conversationId: convId.trim(), messages: [] });
        return;
      }

      if (action === 'delete_conversation') {
        const convId = body.conversationId;
        if (!isValidSafeId(convId)) {
          sendJson(res, 400, { ok: false, code: 'INVALID_CONVERSATION_ID', error: 'Invalid conversation ID.' });
          return;
        }
        const convPath = `players/${uid}/aiConversations/${convId.trim()}`;
        await db.deleteCollectionDocs(`${convPath}/messages`);
        await db.deleteDoc(convPath);
        sendJson(res, 200, { ok: true, deletedId: convId.trim() });
        return;
      }

      if (action === 'load_messages') {
        const convId = body.conversationId;
        if (!isValidSafeId(convId)) {
          sendJson(res, 400, { ok: false, code: 'INVALID_CONVERSATION_ID', error: 'Invalid conversation ID.' });
          return;
        }
        const loaded = await loadConversationMessages(db, uid, convId.trim());
        sendJson(res, 200, {
          ok: true,
          conversationId: convId.trim(),
          messages: loaded.messages,
          hasMore: loaded.hasMore,
        });
        return;
      }

      sendJson(res, 400, { ok: false, code: 'INVALID_ACTION', error: 'Unknown action.' });
      return;
    } catch (err) {
      handleStorageError(res, err, 'AI_STATUS_ACTION_FAILED', 'Unable to update conversation.');
      return;
    }
  }

  // GET /api/ai/status
  try {
    const requestedConvId = getQueryParam(req, 'conversationId').trim();
    let rulesUpdateRequired = false;

    const catchAiPerm = <T>(promise: Promise<T>, fallback: T): Promise<T> =>
      promise.catch((err) => {
        if (isFirestorePermissionDenied(err)) {
          rulesUpdateRequired = true;
          return fallback;
        }
        throw err;
      });

    const [saveSnap, walletSnap, playerSnap, aiSnap, convRows, txRows] = await Promise.all([
      db.getDoc(`saves/${uid}`),
      db.getDoc(`players/${uid}/private/wallet`),
      db.getDoc(`players/${uid}`),
      catchAiPerm(db.getDoc(`players/${uid}/private/aiAssistant`), { exists: false }),
      catchAiPerm(
        db.queryCollection(`players/${uid}/aiConversations`, {
          orderByField: 'updatedAtMs',
          direction: 'DESC',
          limit: AI_CHAT_LIMITS.maxConversationsList,
        }),
        [],
      ),
      catchAiPerm(
        db.queryCollection(`players/${uid}/aiTransactions`, {
          orderByField: 'createdAtMs',
          direction: 'DESC',
          limit: 15,
        }),
        [],
      ),
    ]);

    const saveData = (saveSnap.exists ? saveSnap.data?.save : null) as Record<string, unknown> | null;
    const walletData = (walletSnap.exists ? walletSnap.data : null) as Record<string, unknown> | null;
    const playerData = (playerSnap.exists ? playerSnap.data : null) as Record<string, unknown> | null;
    const aiData = (aiSnap.exists ? aiSnap.data : null) as AiQuotaDocState | null;

    const gdp = computeAuthoritativeCountryGdp({ saveData, walletData, playerData, nowMs });
    const gems = extractWalletDiamonds(walletData, saveData, playerData);
    const quota = computeAiQuotaStatus(aiData, nowMs);
    const upgradeCatalog = buildUpgradeCatalog(gdp);
    const nextUpgrade = buildNextUpgradeSummary(quota.upgradeLevel, gdp, gems);

    const conversations: PersistedConversationSummary[] = convRows.map((d) => ({
      id: d.id,
      title: String(d.data.title || 'New Chat'),
      lastMessagePreview: String(d.data.lastMessagePreview || ''),
      messageCount: Math.max(0, Math.floor(Number(d.data.messageCount) || 0)),
      createdAtMs: Number(d.data.createdAtMs || 0),
      updatedAtMs: Number(d.data.updatedAtMs || 0),
    }));

    const activeConversationId =
      (isValidSafeId(requestedConvId) && conversations.some((c) => c.id === requestedConvId)
        ? requestedConvId
        : conversations[0]?.id) || null;

    let messages: PersistedChatMessage[] = [];
    let hasMoreMessages = false;
    if (activeConversationId && !rulesUpdateRequired) {
      const loaded = await catchAiPerm(loadConversationMessages(db, uid, activeConversationId), {
        messages: [],
        hasMore: false,
      });
      messages = loaded.messages;
      hasMoreMessages = loaded.hasMore;
    }

    const transactions: PersistedAiTransaction[] = txRows.map((d) => ({
      txId: d.id,
      fromLevel: Number(d.data.fromLevel || 0),
      toLevel: Number(d.data.toLevel || 0),
      previousDailyLimit: Number(d.data.previousDailyLimit || 0),
      newDailyLimit: Number(d.data.newDailyLimit || 0),
      baseDiamondsCost: Number(d.data.baseDiamondsCost || 0),
      gdpAtPurchase: Number(d.data.gdpAtPurchase || 0),
      gdpMultiplier: Number(d.data.gdpMultiplier || 1),
      diamondsPaid: Number(d.data.diamondsPaid || 0),
      balanceBefore: Number(d.data.balanceBefore || 0),
      balanceAfter: Number(d.data.balanceAfter || 0),
      createdAtMs: Number(d.data.createdAtMs || 0),
    }));

    const geminiKey = deps.getGeminiApiKey ? deps.getGeminiApiKey() : (process.env.GEMINI_API_KEY || '').trim();

    sendJson(res, 200, {
      ok: true,
      uid,
      playerReady: Boolean(saveSnap.exists && walletSnap.exists && playerSnap.exists),
      geminiConfigured: Boolean(geminiKey),
      rulesUpdateRequired,
      gdp,
      gems,
      quota,
      nextUpgrade,
      upgradeCatalog,
      conversations,
      activeConversationId,
      messages,
      hasMoreMessages,
      transactions,
    });
  } catch (err) {
    handleStorageError(res, err, 'AI_STATUS_FAILED', 'Unable to load AI Assistant status.');
  }
}

/**
 * POST /api/ai/upgrade — server-authoritative, transactional Diamond upgrade for AI daily message limits.
 */
export async function handleAiUpgrade(
  req: ApiRequest,
  res: ApiResponse,
  deps: AiHandlerDeps = {},
): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, code: 'ORIGIN_NOT_ALLOWED', error: 'Origin not allowed.' });
    return;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return;
  }

  const verifyAuth = deps.verifyAuth || verifyBearerAuth;
  const authRes = await verifyAuth(req.headers.authorization);
  if (!authRes) {
    sendJson(res, 401, {
      ok: false,
      code: 'UNAUTHORIZED',
      error: 'Please sign in to purchase AI Assistant upgrades.',
    });
    return;
  }
  const { uid, idToken } = authRes;

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 413, { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Request payload too large.' });
    return;
  }

  const rawRequestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
  const requestId = VALID_ID_RE.test(rawRequestId)
    ? rawRequestId
    : `upg_${Date.now()}_${crypto.randomBytes(6).toString('hex')}`;
  const expectedLevel =
    body.expectedLevel !== undefined && body.expectedLevel !== null
      ? Math.floor(Number(body.expectedLevel))
      : undefined;
  const sid = String(body.sid ?? '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 128);

  const db = (deps.getDb || getServerFirestoreAdapter)(idToken);
  const nowMs = (deps.getNowMs || Date.now)();

  try {
    const out = await db.runTransaction(async (tx) => {
      const savePath = `saves/${uid}`;
      const walletPath = `players/${uid}/private/wallet`;
      const playerPath = `players/${uid}`;
      const aiPath = `players/${uid}/private/aiAssistant`;
      const txPath = `players/${uid}/aiTransactions/${requestId}`;

      const [saveSnap, walletSnap, playerSnap, aiSnap, existingTxSnap] = await Promise.all([
        tx.get(savePath),
        tx.get(walletPath),
        tx.get(playerPath),
        tx.get(aiPath),
        tx.get(txPath),
      ]);

      if (!saveSnap.exists || !walletSnap.exists || !playerSnap.exists) {
        throw new Error('PLAYER_NOT_READY');
      }

      const saveData = (saveSnap.data?.save || {}) as Record<string, unknown>;
      const walletData = (walletSnap.data || {}) as Record<string, unknown>;
      const playerData = (playerSnap.data || {}) as Record<string, unknown>;
      const aiData = (aiSnap.exists ? aiSnap.data : null) as AiQuotaDocState | null;

      if (existingTxSnap.exists) {
        const prevTx = existingTxSnap.data || {};
        const gdpNow = computeAuthoritativeCountryGdp({ saveData, walletData, playerData, nowMs });
        const gemsNow = extractWalletDiamonds(walletData, saveData, playerData);
        const quotaNow = computeAiQuotaStatus(aiData, nowMs);
        return {
          idempotentReplay: true,
          upgradeLevel: quotaNow.upgradeLevel,
          dailyLimit: quotaNow.dailyLimit,
          nextGems: gemsNow,
          walletRev: Math.max(1, Math.floor(Number(walletData.rev) || 1)),
          diamondPricePaid: Number(prevTx.diamondsPaid || 0),
          gdp: gdpNow,
          quota: quotaNow,
          nextUpgrade: buildNextUpgradeSummary(quotaNow.upgradeLevel, gdpNow, gemsNow),
          upgradeCatalog: buildUpgradeCatalog(gdpNow),
          transaction: {
            txId: requestId,
            fromLevel: Number(prevTx.fromLevel || 0),
            toLevel: Number(prevTx.toLevel || 0),
            previousDailyLimit: Number(prevTx.previousDailyLimit || 0),
            newDailyLimit: Number(prevTx.newDailyLimit || 0),
            baseDiamondsCost: Number(prevTx.baseDiamondsCost || 0),
            gdpAtPurchase: Number(prevTx.gdpAtPurchase || 0),
            gdpMultiplier: Number(prevTx.gdpMultiplier || 1),
            diamondsPaid: Number(prevTx.diamondsPaid || 0),
            balanceBefore: Number(prevTx.balanceBefore || 0),
            balanceAfter: Number(prevTx.balanceAfter || 0),
            createdAtMs: Number(prevTx.createdAtMs || nowMs),
          } satisfies PersistedAiTransaction,
        };
      }

      const currentQuota = computeAiQuotaStatus(aiData, nowMs);
      const currentLevel = currentQuota.upgradeLevel;

      if (expectedLevel !== undefined && Number.isFinite(expectedLevel) && expectedLevel !== currentLevel) {
        throw new Error('LEVEL_MISMATCH');
      }

      if (currentLevel >= MAX_AI_UPGRADE_LEVEL) {
        throw new Error('MAX_LEVEL_REACHED');
      }

      const nextDef = getNextAiUpgradeDef(currentLevel);
      if (!nextDef) {
        throw new Error('MAX_LEVEL_REACHED');
      }

      const authoritativeGdp = computeAuthoritativeCountryGdp({
        saveData,
        walletData,
        playerData,
        nowMs,
      });
      const quote = calculateAiUpgradePrice({
        baseDiamondsCost: nextDef.baseDiamondsCost,
        gdp: authoritativeGdp,
        level: nextDef.level,
      });

      const wGems = Math.max(0, Math.floor(Number(walletData.gems) || 0));
      if (wGems < quote.finalDiamonds || quote.finalDiamonds <= 0) {
        const err = new Error('INSUFFICIENT_DIAMONDS') as Error & {
          required?: number;
          balance?: number;
        };
        err.required = quote.finalDiamonds;
        err.balance = wGems;
        throw err;
      }

      const nextGems = Math.max(0, wGems - quote.finalDiamonds);
      const prevRev = Math.max(1, Math.floor(Number(walletData.rev) || 1));
      const nextRev = Math.min(1_000_000_000, prevRev + 1);

      const txRecord: Record<string, unknown> = {
        txId: requestId,
        uid,
        fromLevel: currentLevel,
        toLevel: nextDef.level,
        previousDailyLimit: currentQuota.dailyLimit,
        newDailyLimit: nextDef.dailyMessages,
        baseDiamondsCost: nextDef.baseDiamondsCost,
        gdpAtPurchase: authoritativeGdp,
        gdpMultiplier: quote.multiplier,
        diamondsPaid: quote.finalDiamonds,
        balanceBefore: wGems,
        balanceAfter: nextGems,
        createdAtMs: nowMs,
      };

      const nextAiState: AiQuotaDocState = {
        upgradeLevel: nextDef.level,
        dayKey: currentQuota.dayKey,
        usedToday: currentQuota.usedToday,
        reservations: Array.isArray(aiData?.reservations) ? aiData.reservations : [],
        lastRequestMs: Number(aiData?.lastRequestMs || 0),
        totalMessagesAllTime: currentQuota.totalMessagesAllTime,
      };

      tx.set(txPath, txRecord, { serverTimestampFields: ['createdAt'], requireMissing: true });
      tx.set(
        aiPath,
        {
          ...nextAiState,
          dailyLimit: nextDef.dailyMessages,
        },
        { merge: true, serverTimestampFields: ['updatedAt'] },
      );
      tx.update(
        walletPath,
        {
          gems: nextGems,
          rev: nextRev,
          sid: sid || (typeof walletData.sid === 'string' && walletData.sid) || 'ai_upg',
        },
        { serverTimestampFields: ['t'] },
      );
      tx.update(
        playerPath,
        {
          gems: nextGems,
          gdp: authoritativeGdp,
        },
        { serverTimestampFields: ['lastSeen'] },
      );
      tx.update(savePath, {
        'save.gems': nextGems,
        'save.t': nowMs,
      });

      const updatedQuota = computeAiQuotaStatus(nextAiState, nowMs);
      return {
        idempotentReplay: false,
        upgradeLevel: nextDef.level,
        dailyLimit: nextDef.dailyMessages,
        nextGems,
        walletRev: nextRev,
        diamondPricePaid: quote.finalDiamonds,
        gdp: authoritativeGdp,
        quota: updatedQuota,
        nextUpgrade: buildNextUpgradeSummary(nextDef.level, authoritativeGdp, nextGems),
        upgradeCatalog: buildUpgradeCatalog(authoritativeGdp),
        transaction: {
          txId: requestId,
          fromLevel: currentLevel,
          toLevel: nextDef.level,
          previousDailyLimit: currentQuota.dailyLimit,
          newDailyLimit: nextDef.dailyMessages,
          baseDiamondsCost: nextDef.baseDiamondsCost,
          gdpAtPurchase: authoritativeGdp,
          gdpMultiplier: quote.multiplier,
          diamondsPaid: quote.finalDiamonds,
          balanceBefore: wGems,
          balanceAfter: nextGems,
          createdAtMs: nowMs,
        } satisfies PersistedAiTransaction,
      };
    });

    sendJson(res, 200, { ok: true, ...out });
  } catch (err) {
    if (isFirestorePermissionDenied(err) || isFirebaseAdminCredentialError(err)) {
      handleStorageError(res, err, 'FIRESTORE_RULES_UPDATE_REQUIRED', 'Unable to verify upgrade permissions.');
      return;
    }
    const typed = err as Error & { required?: number; balance?: number };
    const code = typed?.message || 'UPGRADE_FAILED';
    if (code === 'PLAYER_NOT_READY') {
      sendJson(res, 409, {
        ok: false,
        code,
        error: 'Cloud player save not initialized yet. Wait a moment for sync and retry.',
      });
      return;
    }
    if (code === 'LEVEL_MISMATCH') {
      sendJson(res, 409, {
        ok: false,
        code,
        error: 'Your AI Assistant level changed concurrently. Refreshing latest status.',
      });
      return;
    }
    if (code === 'MAX_LEVEL_REACHED') {
      sendJson(res, 400, {
        ok: false,
        code,
        error: 'Your AI Assistant is already at the maximum upgrade level.',
      });
      return;
    }
    if (code === 'INSUFFICIENT_DIAMONDS') {
      sendJson(res, 400, {
        ok: false,
        code,
        required: typed.required,
        balance: typed.balance,
        error: 'Insufficient Diamonds for this GDP-scaled upgrade.',
      });
      return;
    }
    sendJson(res, 400, { ok: false, code: 'UPGRADE_FAILED', error: 'Unable to complete upgrade.' });
  }
}

function writeSseEvent(res: ApiResponse, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/**
 * POST /api/chat — real Gemini AI endpoint with server-side Firebase auth,
 * atomic UTC daily quota reservation (refunded on Gemini failure), persistent Firestore
 * conversations/messages, and optional SSE streaming.
 */
export async function handleAiChat(
  req: ApiRequest,
  res: ApiResponse,
  deps: AiHandlerDeps = {},
): Promise<void> {
  const corsAllowed = applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    sendEmpty(res, corsAllowed ? 204 : 403);
    return;
  }
  if (!corsAllowed) {
    sendJson(res, 403, { ok: false, code: 'ORIGIN_NOT_ALLOWED', error: 'Origin not allowed.' });
    return;
  }
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, code: 'METHOD_NOT_ALLOWED', error: 'Method not allowed.' });
    return;
  }

  const verifyAuth = deps.verifyAuth || verifyBearerAuth;
  const authRes = await verifyAuth(req.headers.authorization);
  if (!authRes) {
    sendJson(res, 401, {
      ok: false,
      code: 'UNAUTHORIZED',
      error: 'Please sign in to chat with the AI Assistant.',
    });
    return;
  }
  const { uid, idToken } = authRes;

  let body: Record<string, unknown>;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 413, { ok: false, code: 'PAYLOAD_TOO_LARGE', error: 'Request payload too large.' });
    return;
  }

  const qRes = sanitizeAssistantQuestion(body.question ?? body.message);
  if (!qRes.ok) {
    sendJson(res, 400, { ok: false, code: 'INVALID_QUESTION', error: qRes.error });
    return;
  }

  const wantStream =
    body.stream === true ||
    String(req.headers.accept || '')
      .toLowerCase()
      .includes('text/event-stream');

  const apiKey = deps.getGeminiApiKey ? deps.getGeminiApiKey() : (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    sendJson(res, 503, {
      ok: false,
      code: 'GEMINI_NOT_CONFIGURED',
      error: 'Gemini API key is not configured on the server yet.',
    });
    return;
  }

  const disallowed = detectDisallowedIntent(qRes.text);
  if (disallowed.disallowed) {
    sendJson(res, 200, {
      ok: true,
      answer: disallowed.refusalMessage,
      refused: true,
    });
    return;
  }

  const db = (deps.getDb || getServerFirestoreAdapter)(idToken);
  const nowMs = (deps.getNowMs || Date.now)();
  const reserveDayKey = getUtcDayKey(nowMs);
  const reservationId = `slot_${nowMs}_${crypto.randomBytes(5).toString('hex')}`;
  const aiPath = `players/${uid}/private/aiAssistant`;

  // Phase 1: Atomically check cooldown & UTC daily limit and reserve 1 slot.
  let reserveOutcome: ReturnType<typeof reserveAiUsageSlot>;
  try {
    reserveOutcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(aiPath);
      const prev = (snap.exists ? snap.data : null) as AiQuotaDocState | null;
      const decision = reserveAiUsageSlot({
        prev,
        reservationId,
        nowMs,
      });
      if (!decision.allowed) {
        return decision;
      }
      tx.set(
        aiPath,
        {
          ...decision.nextDoc,
          dailyLimit: decision.statusAfterReserve.dailyLimit,
        },
        { merge: true, serverTimestampFields: ['updatedAt'] },
      );
      return decision;
    });
  } catch (err) {
    handleStorageError(res, err, 'QUOTA_CHECK_FAILED', 'Unable to verify AI message allowance.');
    return;
  }

  if (!reserveOutcome.allowed) {
    sendJson(res, 429, {
      ok: false,
      code: reserveOutcome.code,
      retryAfterSec: reserveOutcome.retryAfterSec,
      error: reserveOutcome.reason,
      quota: reserveOutcome.status,
    });
    return;
  }

  const releaseSlotOnFailure = async () => {
    try {
      await db.runTransaction(async (tx) => {
        const snap = await tx.get(aiPath);
        const prev = (snap.exists ? snap.data : null) as AiQuotaDocState | null;
        const released = releaseAiUsageSlot({
          prev,
          reservationId,
          nowMs: Date.now(),
        });
        tx.set(
          aiPath,
          {
            ...released.nextDoc,
            dailyLimit: released.status.dailyLimit,
          },
          { merge: true, serverTimestampFields: ['updatedAt'] },
        );
      });
    } catch {
      // Reservation auto-expires after reservationTtlMs even if network drops
    }
  };

  try {
    const requestedConvId = typeof body.conversationId === 'string' ? body.conversationId.trim() : '';
    const convId = isValidSafeId(requestedConvId)
      ? requestedConvId
      : `conv_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    const convPath = `players/${uid}/aiConversations/${convId}`;

    const [saveSnap, playerSnap, walletSnap, convSnap] = await Promise.all([
      db.getDoc(`saves/${uid}`),
      db.getDoc(`players/${uid}`),
      db.getDoc(`players/${uid}/private/wallet`),
      db.getDoc(convPath),
    ]);

    let history: AssistantTurn[] = [];
    if (convSnap.exists) {
      const msgRows = await db.queryCollection(`${convPath}/messages`, {
        orderByField: 'createdAtMs',
        direction: 'DESC',
        limit: AI_CHAT_LIMITS.maxHistoryTurnsForContext,
      });
      history = msgRows
        .reverse()
        .map((d) => ({
          role: d.data.role === 'model' ? ('model' as const) : ('user' as const),
          text: String(d.data.text || ''),
        }))
        .filter((m) => m.text.trim().length > 0);
    } else if (Array.isArray(body.history)) {
      history = sanitizeAssistantHistory(body.history);
    }

    const saveData = ((saveSnap.exists ? saveSnap.data?.save : null) || {}) as Record<string, unknown>;
    const playerData = (playerSnap.exists ? playerSnap.data : null) || {};
    const walletData = (walletSnap.exists ? walletSnap.data : null) || {};

    const economyCtx = buildVerifiedEconomyContext(
      saveData,
      playerData as Record<string, unknown>,
      walletData as Record<string, unknown>,
      nowMs,
    );
    const systemInstruction = buildAssistantSystemPrompt(economyCtx);
    const model = resolveGeminiModel(process.env.GEMINI_MODEL);
    const runGemini = deps.generateReply || generateGeminiReply;

    let streamStarted = false;
    if (wantStream) {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      streamStarted = true;
      writeSseEvent(res, 'meta', { conversationId: convId, model });
    }

    const answer = await runGemini({
      apiKey,
      model,
      systemInstruction,
      history,
      question: qRes.text,
      onChunk: wantStream
        ? (chunkText) => {
            writeSseEvent(res, 'chunk', { text: chunkText });
          }
        : undefined,
    });

    if (!answer) {
      await releaseSlotOnFailure();
      if (streamStarted) {
        writeSseEvent(res, 'error', {
          code: 'EMPTY_RESPONSE',
          error: 'The AI Assistant returned an empty response. Your daily message was not deducted.',
        });
        res.end();
      } else {
        sendJson(res, 502, {
          ok: false,
          code: 'EMPTY_RESPONSE',
          error: 'The AI Assistant returned an empty response. Your daily message was not deducted.',
        });
      }
      return;
    }

    // Phase 2: Gemini succeeded — atomically commit usedToday += 1 & persist conversation messages.
    const commitMs = Math.max(nowMs + 1, (deps.getNowMs || Date.now)());
    const userMsgId = `m_${nowMs}_u_${crypto.randomBytes(3).toString('hex')}`;
    const aiMsgId = `m_${commitMs}_a_${crypto.randomBytes(3).toString('hex')}`;
    const userMsgPath = `${convPath}/messages/${userMsgId}`;
    const aiMsgPath = `${convPath}/messages/${aiMsgId}`;

    const commitOut = await db.runTransaction(async (tx) => {
      const [latestAiSnap, latestConvSnap] = await Promise.all([tx.get(aiPath), tx.get(convPath)]);
      const latestAiData = (latestAiSnap.exists ? latestAiSnap.data : null) as AiQuotaDocState | null;
      const committed = commitAiUsageSlot({
        prev: latestAiData,
        reservationId,
        reserveDayKey,
        nowMs: commitMs,
      });

      const prevCount = latestConvSnap.exists
        ? Math.max(0, Math.floor(Number(latestConvSnap.data?.messageCount) || 0))
        : 0;
      const existingTitle = latestConvSnap.exists ? String(latestConvSnap.data?.title || '') : '';
      const nextTitle =
        !existingTitle || existingTitle === 'New Chat'
          ? sanitizeConversationTitle(qRes.text)
          : existingTitle;
      const convCreatedAtMs = latestConvSnap.exists
        ? Number(latestConvSnap.data?.createdAtMs || nowMs)
        : nowMs;

      tx.set(
        aiPath,
        {
          ...committed.nextDoc,
          dailyLimit: committed.status.dailyLimit,
          lastUsageDate: committed.status.dayKey,
        },
        { merge: true, serverTimestampFields: ['updatedAt'] },
      );

      tx.set(
        convPath,
        {
          id: convId,
          uid,
          title: nextTitle,
          lastMessagePreview: answer.replace(/\s+/g, ' ').trim().slice(0, 140),
          messageCount: prevCount + 2,
          createdAtMs: convCreatedAtMs,
          updatedAtMs: commitMs,
        },
        {
          merge: true,
          serverTimestampFields: latestConvSnap.exists ? ['updatedAt'] : ['createdAt', 'updatedAt'],
        },
      );

      tx.set(
        userMsgPath,
        {
          id: userMsgId,
          uid,
          role: 'user',
          text: qRes.text,
          createdAtMs: nowMs,
        },
        { serverTimestampFields: ['createdAt'] },
      );

      tx.set(
        aiMsgPath,
        {
          id: aiMsgId,
          uid,
          role: 'model',
          text: answer,
          model,
          createdAtMs: commitMs,
        },
        { serverTimestampFields: ['createdAt'] },
      );

      return {
        quota: committed.status,
        conversation: {
          id: convId,
          title: nextTitle,
          lastMessagePreview: answer.replace(/\s+/g, ' ').trim().slice(0, 140),
          messageCount: prevCount + 2,
          createdAtMs: convCreatedAtMs,
          updatedAtMs: commitMs,
        } satisfies PersistedConversationSummary,
      };
    });

    const userMessage: PersistedChatMessage = {
      id: userMsgId,
      role: 'user',
      text: qRes.text,
      createdAtMs: nowMs,
    };
    const assistantMessage: PersistedChatMessage = {
      id: aiMsgId,
      role: 'model',
      text: answer,
      createdAtMs: commitMs,
      model,
    };

    const donePayload = {
      ok: true,
      answer,
      model,
      conversationId: convId,
      conversation: commitOut.conversation,
      userMessage,
      assistantMessage,
      quota: commitOut.quota,
    };

    if (streamStarted) {
      writeSseEvent(res, 'done', donePayload);
      res.end();
    } else {
      sendJson(res, 200, donePayload);
    }
  } catch (err) {
    await releaseSlotOnFailure();
    const msg = err instanceof Error ? err.message : String(err || 'UNKNOWN_ERROR');
    let statusCode = 502;
    let code = 'GEMINI_REQUEST_FAILED';
    let userMessage = 'Unable to reach Gemini AI right now. Your daily message was not deducted.';

    if (isFirestorePermissionDenied(err)) {
      statusCode = 403;
      code = 'FIRESTORE_RULES_UPDATE_REQUIRED';
      userMessage =
        'Publish the updated firestore.rules in Firebase Console so your daily AI messages and conversations can be saved.';
    } else if (msg === 'GEMINI_TIMEOUT') {
      statusCode = 504;
      code = 'GEMINI_TIMEOUT';
      userMessage = 'Gemini AI timed out. Your daily message was not deducted—please try again.';
    } else if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
      statusCode = 429;
      code = 'GEMINI_QUOTA_EXCEEDED';
      userMessage = 'Gemini API rate limit reached momentarily. Your daily message was not deducted.';
    } else if (/401|403|API_KEY_INVALID|PERMISSION_DENIED/i.test(msg)) {
      statusCode = 503;
      code = 'GEMINI_NOT_CONFIGURED';
      userMessage = 'Server Gemini API key could not be verified.';
    }

    if (res.headersSent) {
      writeSseEvent(res, 'error', { code, error: userMessage });
      res.end();
    } else {
      sendJson(res, statusCode, { ok: false, code, error: userMessage });
    }
  }
}
