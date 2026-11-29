import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  Clock,
  History,
  Loader2,
  Lock,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  fetchAiAssistantStatus,
  manageAiConversation,
  purchaseAiUpgrade,
  sendAiChatMessage,
  type AiChatMessageItem,
  type AiConversationItem,
  type AiNextUpgradeInfo,
  type AiQuotaStatusClient,
  type AiTransactionItem,
  type AiUpgradeCatalogItem,
} from '../../firebase/api';
import {
  AI_CHAT_LIMITS,
  AI_UPGRADE_LEVELS,
  calculateAiUpgradePrice,
  formatUtcCountdown,
  getGdpPricingTierLabel,
  getNextUtcResetMs,
  getUtcDayKey,
} from '../../game/aiAssistantConfig';
import { calculateGdp, formatNumber } from '../../game/rules';
import type { GameState } from '../../game/types';
import { GemDiamondIcon } from '../GameIcons';

interface AiAssistantTabProps {
  state: GameState;
  uid: string | null;
  sid: string;
  countryName: string;
  onOpenAuth: () => void;
  onAiUpgradeSuccess: (patch: { nextGems: number; walletRev: number }) => void;
  onToast: (msg: string) => void;
}

type AiSubView = 'chat' | 'upgrades';

const STARTER_PROMPTS = [
  'How can I grow my country GDP and net income fastest right now?',
  'Which building upgrades or techs give me the best return?',
  'Should I adjust taxes, welfare, or policies for stability?',
  'Meri economy aur GDP fast grow karne ka best plan batao',
] as const;

function formatMsgTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return '';
  }
}

function formatConvDate(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'Just now';
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return 'Recent';
  }
}

function makeClientId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

export const AiAssistantTab: React.FC<AiAssistantTabProps> = ({
  state,
  uid,
  sid,
  countryName,
  onOpenAuth,
  onAiUpgradeSuccess,
  onToast,
}) => {
  const localGdp = useMemo(() => Math.max(1000, Math.floor(calculateGdp(state))), [state]);
  const localGems = Math.max(0, Math.floor(Number(state.gems) || 0));

  const [subView, setSubView] = useState<AiSubView>('chat');
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState<{ code?: string; message: string } | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(true);
  const [playerReady, setPlayerReady] = useState<boolean>(true);
  const [rulesUpdateRequired, setRulesUpdateRequired] = useState<boolean>(false);

  const [serverGdp, setServerGdp] = useState<number | null>(null);
  const [serverGems, setServerGems] = useState<number | null>(null);
  const [quota, setQuota] = useState<AiQuotaStatusClient | null>(null);
  const [nextUpgrade, setNextUpgrade] = useState<AiNextUpgradeInfo | null>(null);
  const [upgradeCatalog, setUpgradeCatalog] = useState<AiUpgradeCatalogItem[] | null>(null);
  const [transactions, setTransactions] = useState<AiTransactionItem[]>([]);

  const [conversations, setConversations] = useState<AiConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiChatMessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [upgrading, setUpgrading] = useState(false);
  const [confirmUpgradeOpen, setConfirmUpgradeOpen] = useState(false);
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());

  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const sendLockRef = useRef(false);
  const upgradeLockRef = useRef(false);
  const pendingUpgradeReqIdRef = useRef<string | null>(null);

  const effectiveGdp = serverGdp ?? localGdp;
  const effectiveGems = uid && serverGems !== null ? serverGems : localGems;

  const computedCatalog = useMemo<AiUpgradeCatalogItem[]>(() => {
    if (upgradeCatalog && upgradeCatalog.length > 0) return upgradeCatalog;
    return AI_UPGRADE_LEVELS.map((lvl) => {
      const q = calculateAiUpgradePrice({
        baseDiamondsCost: lvl.baseDiamondsCost,
        gdp: effectiveGdp,
        level: lvl.level,
      });
      return {
        level: lvl.level,
        name: lvl.name,
        dailyMessages: lvl.dailyMessages,
        baseDiamondsCost: lvl.baseDiamondsCost,
        description: lvl.description,
        scaledDiamondsCost: q.finalDiamonds,
        multiplier: q.multiplier,
      };
    });
  }, [effectiveGdp, upgradeCatalog]);

  const effectiveQuota = useMemo<AiQuotaStatusClient>(() => {
    if (quota) {
      const currentDayKey = getUtcDayKey(nowTickMs);
      if (quota.dayKey !== currentDayKey) {
        return {
          ...quota,
          dayKey: currentDayKey,
          usedToday: 0,
          activeReserved: 0,
          remainingToday: quota.dailyLimit,
          resetAtMs: getNextUtcResetMs(nowTickMs),
          canSend: true,
        };
      }
      return quota;
    }
    const starter = AI_UPGRADE_LEVELS[0];
    return {
      upgradeLevel: 0,
      levelName: starter.name,
      dailyLimit: starter.dailyMessages,
      usedToday: 0,
      activeReserved: 0,
      remainingToday: starter.dailyMessages,
      dayKey: getUtcDayKey(nowTickMs),
      resetAtMs: getNextUtcResetMs(nowTickMs),
      totalMessagesAllTime: 0,
      canSend: true,
    };
  }, [nowTickMs, quota]);

  const effectiveNextUpgrade = useMemo<AiNextUpgradeInfo | null>(() => {
    if (nextUpgrade) {
      return {
        ...nextUpgrade,
        canAfford: effectiveGems >= nextUpgrade.scaledDiamondsCost,
      };
    }
    const curLvl = effectiveQuota.upgradeLevel;
    const nextItem = computedCatalog.find((c) => c.level === curLvl + 1) || null;
    if (!nextItem) return null;
    return {
      ...nextItem,
      canAfford: effectiveGems >= nextItem.scaledDiamondsCost,
    };
  }, [computedCatalog, effectiveGems, effectiveQuota.upgradeLevel, nextUpgrade]);

  const loadStatus = useCallback(
    async (convId?: string | null) => {
      if (!uid) {
        setServerGdp(null);
        setServerGems(null);
        setQuota(null);
        setNextUpgrade(null);
        setUpgradeCatalog(null);
        setConversations([]);
        setActiveConvId(null);
        setMessages([]);
        setTransactions([]);
        setStatusError(null);
        return;
      }

      setLoadingStatus(true);
      try {
        const res = await fetchAiAssistantStatus({ conversationId: convId });
        if (!res.ok) {
          setStatusError({ code: res.code, message: res.error || 'Unable to load AI Assistant.' });
          return;
        }
        setStatusError(null);
        setGeminiConfigured(res.geminiConfigured !== false);
        setPlayerReady(res.playerReady !== false);
        setRulesUpdateRequired(Boolean(res.rulesUpdateRequired));
        if (typeof res.gdp === 'number') setServerGdp(res.gdp);
        if (typeof res.gems === 'number') setServerGems(res.gems);
        if (res.quota) setQuota(res.quota);
        if (res.nextUpgrade !== undefined) setNextUpgrade(res.nextUpgrade ?? null);
        if (res.upgradeCatalog) setUpgradeCatalog(res.upgradeCatalog);
        if (res.conversations) setConversations(res.conversations);
        if (res.activeConversationId !== undefined) setActiveConvId(res.activeConversationId ?? null);
        if (res.messages) setMessages(res.messages);
        if (res.transactions) setTransactions(res.transactions);
      } finally {
        setLoadingStatus(false);
      }
    },
    [uid],
  );

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (listRef.current && subView === 'chat') {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length, sending, subView]);

  const handleSelectConversation = useCallback(
    async (convId: string) => {
      if (sending || convId === activeConvId) return;
      setActiveConvId(convId);
      setSubView('chat');
      setLoadingMessages(true);
      try {
        const res = await manageAiConversation({
          action: 'load_messages',
          conversationId: convId,
        });
        if (res.ok && res.messages) {
          setMessages(res.messages);
        } else if (res.error) {
          onToast(res.error);
        }
      } finally {
        setLoadingMessages(false);
      }
    },
    [activeConvId, onToast, sending],
  );

  const handleNewChat = useCallback(async () => {
    if (!uid || sending) return;
    setSubView('chat');
    if (messages.length === 0 && !activeConvId) {
      inputRef.current?.focus();
      return;
    }
    const res = await manageAiConversation({ action: 'new_conversation' });
    if (res.ok && res.conversation) {
      setConversations((prev) => [res.conversation!, ...prev]);
      setActiveConvId(res.conversation.id);
      setMessages([]);
      inputRef.current?.focus();
    } else if (res.error) {
      onToast(res.error);
    }
  }, [activeConvId, messages.length, onToast, sending, uid]);

  const handleClearConversation = useCallback(async () => {
    if (!uid || sending) return;
    if (!activeConvId) {
      setMessages([]);
      return;
    }
    const res = await manageAiConversation({
      action: 'clear_conversation',
      conversationId: activeConvId,
    });
    if (res.ok) {
      setMessages([]);
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConvId
            ? { ...c, title: 'New Chat', lastMessagePreview: '', messageCount: 0, updatedAtMs: Date.now() }
            : c,
        ),
      );
      onToast('Conversation cleared.');
    } else if (res.error) {
      onToast(res.error);
    }
  }, [activeConvId, onToast, sending, uid]);

  const handleDeleteConversation = useCallback(
    async (convId: string, ev: React.MouseEvent) => {
      ev.stopPropagation();
      if (!uid || sending) return;
      const res = await manageAiConversation({
        action: 'delete_conversation',
        conversationId: convId,
      });
      if (res.ok) {
        setConversations((prev) => {
          const nextList = prev.filter((c) => c.id !== convId);
          if (activeConvId === convId) {
            const nextActive = nextList[0]?.id ?? null;
            setActiveConvId(nextActive);
            if (nextActive) {
              void manageAiConversation({ action: 'load_messages', conversationId: nextActive }).then((mRes) => {
                if (mRes.ok && mRes.messages) setMessages(mRes.messages);
              });
            } else {
              setMessages([]);
            }
          }
          return nextList;
        });
      } else if (res.error) {
        onToast(res.error);
      }
    },
    [activeConvId, onToast, sending, uid],
  );

  const handleSendMessage = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      if (!clean || sendLockRef.current || sending) return;

      if (!uid) {
        onOpenAuth();
        return;
      }
      if (effectiveQuota.remainingToday <= 0) {
        onToast('You have used all your AI messages for today.');
        return;
      }

      sendLockRef.current = true;
      setSending(true);
      setSubView('chat');
      setDraft('');

      const tempUserId = makeClientId('u');
      const tempBotId = makeClientId('m');
      const sentAtMs = Date.now();

      const historySnapshot = messages
        .filter((m) => !m.isError && !m.isStreaming && m.text.trim())
        .slice(-AI_CHAT_LIMITS.maxHistoryTurnsForContext)
        .map((m) => ({ role: m.role, text: m.text }));

      setMessages((prev) => [
        ...prev,
        { id: tempUserId, role: 'user', text: clean, createdAtMs: sentAtMs },
        { id: tempBotId, role: 'model', text: '', createdAtMs: sentAtMs, isStreaming: true },
      ]);

      let targetConvId = activeConvId;

      try {
        const res = await sendAiChatMessage({
          question: clean,
          conversationId: activeConvId,
          history: historySnapshot,
          onMeta: (meta) => {
            if (meta.conversationId && !targetConvId) {
              targetConvId = meta.conversationId;
              setActiveConvId(meta.conversationId);
            }
          },
          onChunk: (piece) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempBotId ? { ...m, text: m.text + piece } : m)),
            );
          },
        });

        if (res.ok && res.answer) {
          if (res.conversationId) {
            setActiveConvId(res.conversationId);
          }
          if (res.quota) {
            setQuota(res.quota);
          }
          if (res.conversation) {
            setConversations((prev) => {
              const others = prev.filter((c) => c.id !== res.conversation!.id);
              return [res.conversation!, ...others];
            });
          }
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id === tempUserId && res.userMessage) return res.userMessage;
              if (m.id === tempBotId) {
                return (
                  res.assistantMessage || {
                    ...m,
                    text: res.answer!,
                    createdAtMs: Date.now(),
                    isStreaming: false,
                    model: res.model,
                  }
                );
              }
              return m;
            }),
          );
        } else {
          if (res.quota) {
            setQuota(res.quota);
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempBotId
                ? {
                    ...m,
                    text:
                      res.error ||
                      'Unable to reach Gemini AI right now. Your daily message was not deducted.',
                    isError: true,
                    isStreaming: false,
                  }
                : m,
            ),
          );
        }
      } finally {
        sendLockRef.current = false;
        setSending(false);
        inputRef.current?.focus();
      }
    },
    [activeConvId, effectiveQuota.remainingToday, messages, onOpenAuth, onToast, sending, uid],
  );

  const openConfirmUpgrade = useCallback(() => {
    if (!uid) {
      onOpenAuth();
      return;
    }
    if (!effectiveNextUpgrade) return;
    pendingUpgradeReqIdRef.current = makeClientId('aiupg');
    setConfirmUpgradeOpen(true);
  }, [effectiveNextUpgrade, onOpenAuth, uid]);

  const handleConfirmUpgrade = useCallback(async () => {
    if (!uid || !effectiveNextUpgrade || upgradeLockRef.current || upgrading) return;
    if (effectiveGems < effectiveNextUpgrade.scaledDiamondsCost) {
      onToast(`Need ${effectiveNextUpgrade.scaledDiamondsCost.toLocaleString()} Diamonds to upgrade.`);
      return;
    }

    upgradeLockRef.current = true;
    setUpgrading(true);
    const reqId = pendingUpgradeReqIdRef.current || makeClientId('aiupg');

    try {
      const res = await purchaseAiUpgrade({
        requestId: reqId,
        expectedLevel: effectiveQuota.upgradeLevel,
        sid,
      });

      if (!res.ok) {
        onToast(res.error || 'Upgrade could not be completed.');
        if (res.code === 'LEVEL_MISMATCH') {
          void loadStatus(activeConvId);
        }
        return;
      }

      if (typeof res.gdp === 'number') setServerGdp(res.gdp);
      if (typeof res.nextGems === 'number') {
        setServerGems(res.nextGems);
        onAiUpgradeSuccess({
          nextGems: res.nextGems,
          walletRev: Number(res.walletRev || 1),
        });
      }
      if (res.quota) setQuota(res.quota);
      if (res.nextUpgrade !== undefined) setNextUpgrade(res.nextUpgrade ?? null);
      if (res.upgradeCatalog) setUpgradeCatalog(res.upgradeCatalog);
      if (res.transaction) {
        setTransactions((prev) => [
          res.transaction!,
          ...prev.filter((t) => t.txId !== res.transaction!.txId),
        ]);
      }

      setConfirmUpgradeOpen(false);
      pendingUpgradeReqIdRef.current = null;
      onToast(
        `Upgraded to ${res.nextUpgrade ? `Level ${res.upgradeLevel}` : 'Level ' + res.upgradeLevel} — ${res.dailyLimit} daily AI messages unlocked!`,
      );
    } finally {
      upgradeLockRef.current = false;
      setUpgrading(false);
    }
  }, [
    activeConvId,
    effectiveGems,
    effectiveNextUpgrade,
    effectiveQuota.upgradeLevel,
    loadStatus,
    onAiUpgradeSuccess,
    onToast,
    sid,
    uid,
    upgrading,
  ]);

  const limitReached = Boolean(uid && effectiveQuota.remainingToday <= 0);
  const utcCountdown = formatUtcCountdown(effectiveQuota.resetAtMs, nowTickMs);
  const gdpTierLabel = getGdpPricingTierLabel(effectiveGdp);
  const remainingPct =
    effectiveQuota.dailyLimit > 0
      ? Math.max(0, Math.min(100, Math.round((effectiveQuota.remainingToday / effectiveQuota.dailyLimit) * 100)))
      : 0;
  const isQuotaLow = effectiveQuota.dailyLimit > 0 && remainingPct <= 20;

  return (
    <div className="ai-page" data-testid="ai-assistant-page">
      {/* Top Allowance & Economy Summary Strip */}
      <div className="ai-summary-bar">
        <div className="ai-summary-stats">
          <div className="ai-stat-cell">
            <span className="ai-stat-lbl">Tier &amp; Allowance</span>
            <strong className="ai-stat-val tabular-nums" data-testid="ai-tier-display">
              {effectiveQuota.levelName} · {effectiveQuota.dailyLimit}/day
            </strong>
          </div>
          <div className="ai-stat-cell">
            <span className="ai-stat-lbl">Remaining Today</span>
            <strong
              className={`ai-stat-val tabular-nums${limitReached ? ' is-empty' : ''}`}
              data-testid="ai-remaining-display"
            >
              {effectiveQuota.remainingToday} / {effectiveQuota.dailyLimit}
            </strong>
            <div className="ai-quota-track" aria-hidden="true">
              <div
                className={`ai-quota-fill${isQuotaLow ? ' is-low' : ''}`}
                style={{ width: `${remainingPct}%` }}
              />
            </div>
          </div>
          <div className="ai-stat-cell">
            <span className="ai-stat-lbl">UTC Daily Reset</span>
            <strong className="ai-stat-val tabular-nums" data-testid="ai-utc-countdown">
              <Clock size={13} />
              <span>{utcCountdown} UTC</span>
            </strong>
          </div>
          <div className="ai-stat-cell">
            <span className="ai-stat-lbl">Economy &amp; Diamonds</span>
            <strong className="ai-stat-val tabular-nums" data-testid="ai-gdp-gems-display">
              <span>GDP ₨{formatNumber(effectiveGdp)}</span>
              <span className="ai-sep">·</span>
              <span className="ai-gem-inline">
                <GemDiamondIcon size={14} />
                {effectiveGems.toLocaleString()}
              </span>
            </strong>
          </div>
        </div>

        <div className="ai-summary-actions">
          <div className="ai-view-toggle" role="tablist" aria-label="AI Assistant sections">
            <button
              type="button"
              role="tab"
              aria-selected={subView === 'chat'}
              className={subView === 'chat' ? 'on' : ''}
              data-testid="ai-subtab-chat"
              onClick={() => setSubView('chat')}
            >
              <Bot size={14} />
              <span>Advisor Chat</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subView === 'upgrades'}
              className={subView === 'upgrades' ? 'on' : ''}
              data-testid="ai-subtab-upgrades"
              onClick={() => setSubView('upgrades')}
            >
              <TrendingUp size={14} />
              <span>Upgrades &amp; Pricing</span>
            </button>
          </div>

          {effectiveNextUpgrade ? (
            <button
              type="button"
              className="ai-upgrade-cta"
              data-testid="ai-header-upgrade-btn"
              onClick={openConfirmUpgrade}
            >
              <GemDiamondIcon size={14} />
              <span>
                Upgrade ({effectiveNextUpgrade.dailyMessages}/day ·{' '}
                {effectiveNextUpgrade.scaledDiamondsCost.toLocaleString()})
              </span>
            </button>
          ) : (
            <span className="ai-max-badge">
              <CheckCircle2 size={14} />
              <span>Max Level ({effectiveQuota.dailyLimit}/day)</span>
            </span>
          )}
        </div>
      </div>

      {/* Diagnostic / Config Notice (only when server returns actionable setup error) */}
      {statusError && statusError.code !== 'UNAUTHENTICATED' && (
        <div className="ai-alert-banner" role="alert" data-testid="ai-status-error">
          <AlertTriangle size={16} />
          <div className="ai-alert-copy">
            <b>AI Service Notice</b>
            <span>{statusError.message}</span>
          </div>
          <button type="button" onClick={() => void loadStatus(activeConvId)} disabled={loadingStatus}>
            <RefreshCw size={13} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {!statusError && uid && !geminiConfigured && (
        <div className="ai-alert-banner" role="status">
          <AlertTriangle size={16} />
          <div className="ai-alert-copy">
            <b>Gemini API Key Needed</b>
            <span>Configure GEMINI_API_KEY in server environment variables to enable live AI replies.</span>
          </div>
        </div>
      )}

      {!statusError && uid && rulesUpdateRequired && (
        <div className="ai-alert-banner" role="status" data-testid="ai-rules-notice">
          <AlertTriangle size={16} />
          <div className="ai-alert-copy">
            <b>Publish Updated Firestore Rules</b>
            <span>
              Deploy the updated firestore.rules in Firebase Console so AI chat history, daily usage, and Diamond upgrades can persist.
            </span>
          </div>
          <button type="button" onClick={() => void loadStatus(activeConvId)} disabled={loadingStatus}>
            <RefreshCw size={13} />
            <span>Retry</span>
          </button>
        </div>
      )}

      {!statusError && uid && !playerReady && (
        <div className="ai-alert-banner" role="status">
          <AlertTriangle size={16} />
          <div className="ai-alert-copy">
            <b>Cloud Save Syncing</b>
            <span>Complete onboarding or wait for your cloud save to sync before purchasing Diamond upgrades.</span>
          </div>
        </div>
      )}

      {/* Main Content Area: Chat Workspace OR Upgrades & Pricing Matrix */}
      {subView === 'chat' ? (
        <div className="ai-workspace">
          {/* Conversation History + Next Upgrade Rail */}
          <aside className="ai-sidebar" aria-label="AI conversations and upgrade status">
            <div className="ai-sidebar-hdr">
              <button
                type="button"
                className="ai-new-chat-btn"
                data-testid="ai-new-chat-btn"
                disabled={!uid || sending}
                onClick={() => void handleNewChat()}
              >
                <MessageSquarePlus size={15} />
                <span>New Chat</span>
              </button>
              <button
                type="button"
                className="ai-clear-chat-btn"
                data-testid="ai-clear-chat-btn"
                title="Clear current conversation"
                disabled={!uid || sending || messages.length === 0}
                onClick={() => void handleClearConversation()}
              >
                <Trash2 size={14} />
                <span>Clear</span>
              </button>
            </div>

            <div className="ai-conv-list">
              <div className="ai-conv-section-lbl">
                <History size={12} />
                <span>Conversations</span>
              </div>

              {!uid ? (
                <p className="ai-conv-empty">Sign in to save &amp; resume chats across devices.</p>
              ) : loadingStatus && conversations.length === 0 ? (
                <div className="ai-conv-loading">
                  <Loader2 size={14} className="ai-spin" />
                  <span>Loading history…</span>
                </div>
              ) : conversations.length === 0 ? (
                <p className="ai-conv-empty">No saved conversations yet. Start asking below.</p>
              ) : (
                conversations.map((conv) => (
                  <div
                    key={conv.id}
                    className={`ai-conv-item${conv.id === activeConvId ? ' on' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => void handleSelectConversation(conv.id)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        void handleSelectConversation(conv.id);
                      }
                    }}
                  >
                    <div className="ai-conv-meta">
                      <b>{conv.title}</b>
                      <small className="tabular-nums">
                        {formatConvDate(conv.updatedAtMs)} · {conv.messageCount} msgs
                      </small>
                    </div>
                    <button
                      type="button"
                      className="ai-conv-del"
                      aria-label={`Delete ${conv.title}`}
                      onClick={(ev) => void handleDeleteConversation(conv.id, ev)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Compact Next Upgrade Box in Sidebar */}
            <div className="ai-side-upgrade">
              <div className="ai-side-upgrade-top">
                <span>Next Allowance Tier</span>
                <small>{gdpTierLabel}</small>
              </div>
              {effectiveNextUpgrade ? (
                <>
                  <div className="ai-side-upgrade-row">
                    <b>{effectiveNextUpgrade.name}</b>
                    <span className="tabular-nums">{effectiveNextUpgrade.dailyMessages} msgs/day</span>
                  </div>
                  <div className="ai-side-upgrade-price">
                    <span className="tabular-nums">
                      <GemDiamondIcon size={14} />
                      {effectiveNextUpgrade.scaledDiamondsCost.toLocaleString()} Diamonds
                    </span>
                    <small className="tabular-nums">
                      Base {effectiveNextUpgrade.baseDiamondsCost.toLocaleString()} × {effectiveNextUpgrade.multiplier}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="ai-side-upgrade-btn"
                    data-testid="ai-sidebar-upgrade-btn"
                    onClick={openConfirmUpgrade}
                  >
                    <span>Upgrade Daily Limit</span>
                    <ArrowUpRight size={14} />
                  </button>
                </>
              ) : (
                <div className="ai-side-upgrade-max">
                  Maximum daily capacity unlocked (500 messages/day).
                </div>
              )}
            </div>
          </aside>

          {/* Main Chat Stream & Composer */}
          <section className="ai-chat-pane" aria-label="AI Assistant chat">
            <header className="ai-chat-hdr">
              <div className="ai-chat-hdr-id">
                <div className="ai-bot-avatar">
                  <Bot size={18} />
                </div>
                <div>
                  <h3>{countryName} · Gemini Economic Advisor</h3>
                  <small className="tabular-nums">
                    Used {effectiveQuota.usedToday} of {effectiveQuota.dailyLimit} today ({effectiveQuota.remainingToday}{' '}
                    remaining) · Resets in {utcCountdown} UTC
                  </small>
                </div>
              </div>
            </header>

            {!uid ? (
              <div className="ai-auth-gate" data-testid="ai-auth-gate">
                <div className="ai-auth-icon">
                  <Lock size={24} />
                </div>
                <h3>Sign In to Chat with Your AI Assistant</h3>
                <p>
                  Your daily allowance, upgrade level, Diamond purchases, and conversation history are securely synced
                  to your nation account across devices and browsers.
                </p>
                <div className="ai-auth-actions">
                  <button type="button" className="btn" data-testid="ai-signin-btn" onClick={onOpenAuth}>
                    Sign In / Create Account
                  </button>
                  <button
                    type="button"
                    className="ai-secondary-btn"
                    onClick={() => setSubView('upgrades')}
                  >
                    View Upgrade Pricing
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="ai-thread" ref={listRef} data-testid="ai-message-thread">
                  {loadingMessages ? (
                    <div className="ai-thread-loading">
                      <Loader2 size={18} className="ai-spin" />
                      <span>Loading conversation…</span>
                    </div>
                  ) : messages.length === 0 ? (
                    <div className="ai-empty-state">
                      <div className="ai-empty-badge">
                        <Sparkles size={18} />
                        <span>Live Nation Telemetry Grounded</span>
                      </div>
                      <h4>Ask anything about your country’s economy</h4>
                      <p>
                        Your AI Assistant reads your verified buildings, taxes, welfare, policies, techs, resources,
                        and rank requirements. Supports English, Urdu, Roman Urdu, and Hinglish.
                      </p>
                      <div className="ai-starter-grid">
                        {STARTER_PROMPTS.map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            className="ai-starter-btn"
                            disabled={sending || limitReached}
                            onClick={() => void handleSendMessage(prompt)}
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    messages.map((msg) => (
                      <article
                        key={msg.id}
                        className={`ai-bubble-row ${msg.role === 'user' ? 'is-user' : 'is-model'}`}
                      >
                        <div className={`ai-bubble${msg.isError ? ' is-error' : ''}`}>
                          <div className="ai-bubble-top">
                            <span className="ai-bubble-sender">
                              {msg.role === 'user' ? 'You' : 'AI Assistant'}
                            </span>
                            {msg.createdAtMs > 0 && (
                              <time className="ai-bubble-time tabular-nums">
                                {formatMsgTime(msg.createdAtMs)}
                              </time>
                            )}
                          </div>
                          <div className="ai-bubble-body">
                            {msg.text ? (
                              msg.text
                            ) : msg.isStreaming ? (
                              <span className="ai-typing">
                                <Loader2 size={14} className="ai-spin" />
                                <span>Analyzing nation economy…</span>
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </article>
                    ))
                  )}
                </div>

                {/* Daily Limit Reached Screen */}
                {limitReached && (
                  <div className="ai-limit-screen" role="region" data-testid="ai-limit-reached">
                    <div className="ai-limit-head">
                      <AlertTriangle size={20} />
                      <div>
                        <h4>Daily AI Limit Reached</h4>
                        <p>You have used all your AI messages for today.</p>
                      </div>
                    </div>
                    <div className="ai-limit-stats tabular-nums">
                      <span>
                        Used Today: <b>{effectiveQuota.usedToday} / {effectiveQuota.dailyLimit}</b>
                      </span>
                      <span>
                        Current Level: <b>{effectiveQuota.levelName}</b>
                      </span>
                      <span>
                        UTC Reset In: <b>{utcCountdown}</b>
                      </span>
                    </div>
                    <div className="ai-limit-actions">
                      {effectiveNextUpgrade ? (
                        <button
                          type="button"
                          className="ai-upgrade-cta"
                          data-testid="ai-limit-upgrade-btn"
                          onClick={openConfirmUpgrade}
                        >
                          <GemDiamondIcon size={15} />
                          <span>
                            Upgrade to {effectiveNextUpgrade.name} ({effectiveNextUpgrade.dailyMessages}/day) —{' '}
                            {effectiveNextUpgrade.scaledDiamondsCost.toLocaleString()} Diamonds
                          </span>
                        </button>
                      ) : (
                        <span className="ai-limit-max-note">
                          Maximum daily tier active. Your 500 messages reset automatically at 00:00 UTC.
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <form
                  className="ai-composer"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    void handleSendMessage(draft);
                  }}
                >
                  <textarea
                    ref={inputRef}
                    rows={2}
                    maxLength={AI_CHAT_LIMITS.maxQuestionChars}
                    value={draft}
                    disabled={sending || limitReached}
                    placeholder={
                      limitReached
                        ? 'Daily limit reached — upgrade with Diamonds or wait for 00:00 UTC reset.'
                        : 'Ask about GDP growth, policies, building upgrades, tech, or strategy… (Enter to send)'
                    }
                    aria-label="Message AI Assistant"
                    data-testid="ai-chat-input"
                    onChange={(ev) => setDraft(ev.target.value)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' && !ev.shiftKey) {
                        ev.preventDefault();
                        void handleSendMessage(draft);
                      }
                    }}
                  />
                  <div className="ai-composer-actions">
                    <small className="tabular-nums">
                      {draft.length}/{AI_CHAT_LIMITS.maxQuestionChars}
                    </small>
                    <button
                      type="submit"
                      className="ai-send-btn"
                      disabled={sending || limitReached || !draft.trim()}
                      data-testid="ai-chat-send-btn"
                    >
                      {sending ? <Loader2 size={16} className="ai-spin" /> : <Send size={16} />}
                      <span>{sending ? 'Sending…' : 'Send'}</span>
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>
        </div>
      ) : (
        /* Upgrades & GDP Pricing View */
        <div className="ai-upgrades-view" data-testid="ai-upgrades-view">
          <div className="ai-upgrades-hero">
            <div>
              <h3>Daily AI Allowance Upgrades</h3>
              <p>
                Upgrade prices scale dynamically with your nation’s real GDP ({gdpTierLabel}: ₨
                {formatNumber(effectiveGdp)}) so early nations stay affordable while superpower treasuries scale fairly.
                All purchases execute atomically on the server using your real Diamond balance.
              </p>
            </div>
            {effectiveNextUpgrade && (
              <div className="ai-next-box">
                <span className="ai-stat-lbl">Recommended Next Upgrade</span>
                <b>
                  {effectiveNextUpgrade.name} · {effectiveNextUpgrade.dailyMessages} messages/day
                </b>
                <div className="ai-next-price tabular-nums">
                  <GemDiamondIcon size={16} />
                  <span>{effectiveNextUpgrade.scaledDiamondsCost.toLocaleString()} Diamonds</span>
                  <small>
                    (Base {effectiveNextUpgrade.baseDiamondsCost.toLocaleString()} × {effectiveNextUpgrade.multiplier} GDP
                    factor)
                  </small>
                </div>
                <button
                  type="button"
                  className="ai-upgrade-cta"
                  data-testid="ai-panel-upgrade-btn"
                  onClick={openConfirmUpgrade}
                >
                  <GemDiamondIcon size={15} />
                  <span>
                    {effectiveNextUpgrade.canAfford
                      ? `Purchase ${effectiveNextUpgrade.name}`
                      : `Need ${effectiveNextUpgrade.scaledDiamondsCost.toLocaleString()} Diamonds`}
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="ai-tier-table-wrap">
            <table className="ai-tier-table">
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>Daily Limit</th>
                  <th className="ai-col-base">Base Cost</th>
                  <th>GDP-Scaled Price</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {computedCatalog.map((row) => {
                  const isUnlocked = row.level <= effectiveQuota.upgradeLevel;
                  const isNext = row.level === effectiveQuota.upgradeLevel + 1;
                  return (
                    <tr key={row.level} className={isNext ? 'is-next' : isUnlocked ? 'is-unlocked' : ''}>
                      <td>
                        <b>{row.name}</b>
                        <small>{row.description}</small>
                      </td>
                      <td>{row.dailyMessages.toLocaleString()} / day</td>
                      <td className="ai-col-base">
                        {row.baseDiamondsCost === 0 ? (
                          'Free'
                        ) : (
                          <span className="ai-gem-inline">
                            <GemDiamondIcon size={12} />
                            {row.baseDiamondsCost.toLocaleString()}
                          </span>
                        )}
                      </td>
                      <td>
                        {row.scaledDiamondsCost === 0 ? (
                          'Included'
                        ) : (
                          <span className="ai-gem-inline">
                            <GemDiamondIcon size={13} />
                            {row.scaledDiamondsCost.toLocaleString()} ({row.multiplier}×)
                          </span>
                        )}
                      </td>
                      <td>
                        {isUnlocked ? (
                          <span className="ai-status-txt ok">Unlocked</span>
                        ) : isNext ? (
                          <button
                            type="button"
                            className="ai-inline-buy-btn"
                            onClick={openConfirmUpgrade}
                          >
                            Upgrade Now
                          </button>
                        ) : (
                          <span className="ai-status-txt muted">Unlock {row.level - 1} first</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Immutable Server Upgrade Receipts */}
          <div className="ai-tx-section">
            <h4>Recent AI Upgrade Transactions</h4>
            {transactions.length === 0 ? (
              <p className="ai-tx-empty">No Diamond upgrades purchased yet.</p>
            ) : (
              <div className="ai-tier-table-wrap">
                <table className="ai-tier-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Upgrade</th>
                      <th>Country GDP</th>
                      <th>Diamonds Paid</th>
                      <th>Balance After</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {transactions.map((tx) => (
                      <tr key={tx.txId}>
                        <td>{formatConvDate(tx.createdAtMs)}</td>
                        <td>
                          Lv {tx.fromLevel} → Lv {tx.toLevel} ({tx.newDailyLimit}/day)
                        </td>
                        <td>
                          ₨{formatNumber(tx.gdpAtPurchase)} ({tx.gdpMultiplier}×)
                        </td>
                        <td>
                          <span className="ai-gem-inline">
                            <GemDiamondIcon size={12} />
                            {tx.diamondsPaid.toLocaleString()}
                          </span>
                        </td>
                        <td>
                          <span className="ai-gem-inline">
                            <GemDiamondIcon size={12} />
                            {tx.balanceAfter.toLocaleString()}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirmation Modal Before Deducting Real Diamonds */}
      {confirmUpgradeOpen && effectiveNextUpgrade && (
        <div
          className="ai-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-upgrade-confirm-title"
          data-testid="ai-upgrade-confirm-modal"
        >
          <div className="ai-modal-card">
            <h3 id="ai-upgrade-confirm-title">Confirm AI Daily Limit Upgrade</h3>
            <p>
              Permanently expand your nation’s daily AI Assistant allowance using your verified Diamond wallet.
            </p>
            <div className="ai-confirm-rows tabular-nums">
              <div>
                <span>Allowance Increase</span>
                <b>
                  {effectiveQuota.dailyLimit} → {effectiveNextUpgrade.dailyMessages} messages/day
                </b>
              </div>
              <div>
                <span>Target Tier</span>
                <b>{effectiveNextUpgrade.name}</b>
              </div>
              <div>
                <span>Country GDP ({gdpTierLabel})</span>
                <b>
                  ₨{formatNumber(effectiveGdp)} ({effectiveNextUpgrade.multiplier}× scale)
                </b>
              </div>
              <div>
                <span>Base Diamond Price</span>
                <b>
                  <GemDiamondIcon size={13} />
                  {effectiveNextUpgrade.baseDiamondsCost.toLocaleString()}
                </b>
              </div>
              <div className="is-total">
                <span>Actual GDP-Scaled Price</span>
                <b>
                  <GemDiamondIcon size={15} />
                  {effectiveNextUpgrade.scaledDiamondsCost.toLocaleString()} Diamonds
                </b>
              </div>
              <div>
                <span>Your Balance After</span>
                <b className={effectiveNextUpgrade.canAfford ? '' : 'is-short'}>
                  {effectiveGems >= effectiveNextUpgrade.scaledDiamondsCost
                    ? `${(effectiveGems - effectiveNextUpgrade.scaledDiamondsCost).toLocaleString()} Diamonds`
                    : `Insufficient (have ${effectiveGems.toLocaleString()})`}
                </b>
              </div>
            </div>

            <div className="ai-confirm-actions">
              <button
                type="button"
                className="ai-secondary-btn"
                disabled={upgrading}
                onClick={() => setConfirmUpgradeOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="ai-upgrade-cta"
                disabled={upgrading || !effectiveNextUpgrade.canAfford}
                data-testid="ai-confirm-upgrade-submit"
                onClick={() => void handleConfirmUpgrade()}
              >
                {upgrading ? (
                  <>
                    <Loader2 size={15} className="ai-spin" />
                    <span>Processing…</span>
                  </>
                ) : (
                  <>
                    <GemDiamondIcon size={15} />
                    <span>
                      Pay {effectiveNextUpgrade.scaledDiamondsCost.toLocaleString()} Diamonds
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
