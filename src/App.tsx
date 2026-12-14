import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { AvatarCropModal, type CroppedAvatarPayload } from './components/AvatarCropModal';
import { UnlockCelebrationModal, type UnlockCelebrationInfo } from './components/CosmeticIdentity';
import { AlertTriangle, BuddyCoinIcon, CashCoinIcon, Clock, GemDiamondIcon, Landmark, RarityStars, ShieldAlert, StickerArt, TabIcon } from './components/GameIcons';
import { HeroPanel } from './components/HeroPanel';
import { HomeDashboard } from './components/HomeDashboard';
import { LoginGate } from './components/LoginGate';
import { SocialToastStack } from './components/social/SocialToastStack';
import {
  getSocialToastDurationMs,
  mergeSocialToastNotifications,
  shouldSuppressIncomingDmToast,
} from './components/social/socialToastModel';
import {
  DialogModal,
  ErrorLogModal,
  NotificationsModal,
  OnboardingModal,
  ProfileModal,
  SettingsModal,
  type DialogConfig,
} from './components/modals/GameModals';
import { LoadingScreen } from './components/LoadingScreen';
import { MandatoryUpdateScreen } from './components/pwa/MandatoryUpdateScreen';
import { OfflineStatusPill } from './components/pwa/OfflineStatusPill';
import { TopBar, NavBar } from './components/TopBar';
import { WhatsNewPanel } from './components/WhatsNewPanel';
import { BuildTab } from './components/tabs/BuildTab';
import {
  CURRENT_APP_VERSION,
  readLocalViewedChangelogVersion,
  resolveViewedChangelogVersion,
  writeLocalViewedChangelogVersion,
} from './game/changelog';
import { usePwaController } from './pwa/usePwaController';
import {
  consumeAutoOpenWhatsNewVersion,
  markUpdateActivationPendingWhatsNew,
} from './pwa/pwaUpdateState';
import {
  advanceClockAndResolveNow,
  computeActiveTickDeltaSec,
  createClockAnchorSnapshot,
  SessionSyncCoordinator,
  type ClockAnchorSnapshot,
} from './game/sessionSync';
import {
  clearInMemoryAvatarCache,
  emitAvatarChange,
  getCachedPlayerAvatar,
  getCachedPlayerAvatarSource,
  getKnownPlayerAvatarMeta,
  invalidatePlayerAvatar,
  loadPlayerAvatar,
  normalizeUidKey,
  registerAvatarCloudBridge,
  removePlayerAvatar,
  savePlayerAvatar,
  subscribeAvatarUpdates,
  syncPlayerAvatarMeta,
} from './services/avatarService';

const GiftTableModal = lazy(() =>
  import('./components/modals/GiftTableModal').then((m) => ({ default: m.GiftTableModal })),
);
const BuddyCoinAdminModal = lazy(() =>
  import('./components/modals/BuddyCoinAdminModal').then((m) => ({ default: m.BuddyCoinAdminModal })),
);
const GiftsTab = lazy(() =>
  import('./components/tabs/GiftsTab').then((m) => ({ default: m.GiftsTab })),
);
const GovtTab = lazy(() =>
  import('./components/tabs/GovtTab').then((m) => ({ default: m.GovtTab })),
);
import type { DmThreadSummary } from './components/tabs/PlayersTab';
const PlayersTab = lazy(() =>
  import('./components/tabs/PlayersTab').then((m) => ({ default: m.PlayersTab })),
);
const PolicyTab = lazy(() =>
  import('./components/tabs/PolicyTab').then((m) => ({ default: m.PolicyTab })),
);
const QuestsTab = lazy(() =>
  import('./components/tabs/QuestsTab').then((m) => ({ default: m.QuestsTab })),
);
const ShopTab = lazy(() =>
  import('./components/tabs/ShopTab').then((m) => ({ default: m.ShopTab })),
);
const StickersTab = lazy(() =>
  import('./components/tabs/StickersTab').then((m) => ({ default: m.StickersTab })),
);
const AdsTab = lazy(() =>
  import('./components/tabs/AdsTab').then((m) => ({ default: m.AdsTab })),
);
const EventsTab = lazy(() =>
  import('./components/tabs/EventsTab').then((m) => ({ default: m.EventsTab })),
);
import {
  LegalModal,
  LegalPageView,
  parseLegalRouteFromPath,
  pathForLegalDoc,
  titleForLegalDoc,
  type LegalDocId,
} from './components/legal/LegalPages';
import type { AdMilestoneId, AdWeeklySubscriptionChoice } from './game/ads';
import type { AiAdRestrictionInfo } from './game/aiAds';
import { TemporaryRestrictionScreen } from './components/ads/TemporaryRestrictionScreen';
import {
  buildInitialCloudState,
  buildOnboardingSeedState,
  hasExplicitLogout,
  hasOfflineSave,
  isSessionStillValid,
  isLocalSaveNewerThanCloud,
  markExplicitLogout,
  readAccountSave,
  readAccountSaveTimestamp,
  shouldOpenLoginGateAfterAuth,
  writeAccountSave,
} from './firebase/accountSession';
import {
  acceptGiftOffer,
  blockPlayerOnline,
  buildQueryHelpers,
  capBuddyCoins,
  capValue,
  checkBuddyStreaksOnline,
  checkUsernameAvailability,
  claimAdMilestoneOnline,
  claimGovProject,
  claimOfflineEarningsOnline,
  claimRewardOnline,
  createGiftOffer,
  createPlayerProfile,
  createGovProject,
  dayKeyFor,
  endSenderOffer,
  fetchAiAdsStateOnline,
  fetchAdsProgressOnline,
  fetchAdsStatusOnline,
  fetchEconomyRestrictionStatusOnline,
  fetchOlderDmMessagesSpark,
  fetchPlayerAvatar,
  fetchPlayerAvatarUrl,
  fetchPlayerProfile,
  fetchRewardClaimHistoryOnline,
  finishGovProject,
  getFirebaseAuthToken,
  markDmThreadReadOnline,
  markNotificationsRead,
  normalizeProject,
  payGovProjectStage,
  promoteRankOnline,
  purchaseBoosterOnline,
  purchaseBundleOnline,
  purchaseCosmeticOnline,
  purchaseQueueSubscriptionOnline,
  purchaseStickerOnline,
  purchaseSubscriptionOnline,
  purchaseThemeTrialOnline,
  reconcileAdRewardsOnline,
  rejectGiftOffer,
  removeFriendOnline,
  removeOwnFirestoreAvatar,
  reportPlayerOnline,
  resetAdsSyncCache,
  saveOwnFirestoreAvatar,
  searchPlayersByUsername,
  sendDirectMessageOnline,
  sendFriendRequestActionOnline,
  sendHeartbeat,
  settleExpiredTrades,
  subscribeActivePeerProfiles,
  syncBuddyCoinsOnline,
  syncEconomySessionTickOnline,
  syncPublicProfileMetrics,
  syncSaveToCloud,
  tickGovProject,
  timestampToMs,
  type AdsProgressPayload,
  type AdsStatusPayload,
  type EconomyRestrictionInfo,
  type EventMutationResponse,
} from './firebase/api';
import {
  auth,
  db,
  FIREBASE_CONFIG,
  isFirebaseConfigured,
  formatFirebaseError,
  OperationType,
  recordFirestoreError,
} from './firebase/config';
import {
  createInitialPlayerLoadingState,
  createPlayerLoadCheckpoint,
  makeLoadingStepError,
  MAX_AUTO_RETRIES,
  runIndependentPlayerLoad,
  type PlayerLoadCheckpoint,
  type PlayerLoadingState,
} from './firebase/playerLoader';
import {
  clearErrorLog,
  extractErrorCode,
  extractErrorMessage,
  formatErrorLogReport,
  getErrorLog,
  installGlobalErrorListeners,
  recordAppError,
  subscribeErrorLog,
} from './firebase/errorLog';
import {
  areLeaderboardListsEqual,
  isHeartbeatDue,
  mergeLeaderboardProfiles,
  shouldRefreshPresenceQuery,
} from './firebase/presence';
import {
  buildMeaningfulSaveFingerprint,
  buildPublicMetricsFingerprint,
  classifySyncError,
  computeCoalescedDelayMs,
  computeCloudSyncStatus,
  computeSyncRetryBackoffMs,
  MAX_TRANSIENT_RETRIES,
  PASSIVE_FULL_SAVE_INTERVAL_MS,
  PUBLIC_METRICS_FAST_INTERVAL_MS,
  resolveWalletRevisionConflict,
  SYNC_COALESCE_DEBOUNCE_MS,
  SYNC_IMMEDIATE_DELAY_MS,
  SYNC_MAX_WAIT_MS,
  SYNC_TAIL_DRAIN_MS,
  UserCloudWriteQueue,
} from './firebase/syncEngine';
import {
  ACHIEVEMENTS,
  BOOSTERS,
  BUILDINGS,
  CHALLENGES_ALL,
  COUNTRIES,
  DAILY_REWARDS,
  DYNAMIC_EVENTS_16,
  EXEC_DECISIONS,
  GOV_CHANGE_CD_MS,
  GOV_DAY_SEC,
  GOVS,
  GX_GOV_BUILDINGS,
  GX_PROJECT_TYPES,
  GX_ROADS,
  HEARTBEAT_MS,
  NATIONAL_DECISIONS,
  PROJECT_STAGES,
  QUEUE_SUBSCRIPTIONS,
  RANKS,
  STICKERS,
  SUBSCRIPTIONS,
  TAB_META,
  TECH_TREE,
  WEEKLY_MISSIONS,
} from './game/constants';
import {
  DEFAULT_PERF_STATS,
  normalizeGraphicsSettings,
  readGraphicsSettings,
  writeGraphicsSettings,
} from './game/graphics';
import {
  applyActivateGemBoost,
  applyAdvanceLocalMegaProjectStage,
  applyBorrowBond,
  applyBuyBooster,
  applyBuyBuilding,
  applyBuyCosmeticBundle,
  applyBuyCosmeticItem,
  applyBuyQueueSubscription,
  applyBuyRank,
  applyBuyStickerWithDiamonds,
  applyBuySubscription,
  applyChangeGov,
  applyChangePolicyStance,
  applyClaimAchievement,
  applyClaimDailyQuest,
  applyClaimDailySlot,
  applyClaimWeeklyMission,
  applyCollectTax,
  applyCommitFiscalReform,
  applyDemolishBuilding,
  applyDiplomacyEnvoy,
  applyDiplomacyTreaty,
  applyEnactNationalDecision,
  applyEquipCosmetic,
  applyEquipSticker,
  applyFixInfra,
  applyOfflineEarnings,
  applyRepayBond,
  applyResolveDynamicEvent,
  applySelectTheme,
  applySetBuildingPolicy,
  applyStartBuildingUpgrade,
  applyStartLocalMegaProject,
  applyStartResearch,
  applyStartThemeTrial,
  applyUnlockTech,
  buyStickerCrate,
  calculateGdp,
  calculateIncome,
  calculateOfflineRank,
  calculateOnlineRank,
  canBuyQueueSubscription,
  canBuySubscription,
  claimChallenge,
  claimLocalMegaProject,
  claimLocalMegaProjectStageMilestone,
  claimMilestone,
  claimSubscriptionDaily,
  cleanStickersMap,
  computeDailyAndOfflineChecks,
  computeEconomySnapshot,
  formatBuddyCoins,
  formatCoinsCompact,
  formatNumber,
  freshState,
  fuseSticker,
  getActiveQueueSubscription,
  getActiveSubscription,
  getActiveThemeId,
  getCosmeticDef,
  getEquippedCosmetics,
  getExecDecisionQuote,
  getEffectiveThemeTrialExpiresAtMs,
  getInfraDecayMult,
  getPlayerLevelInfo,
  getProjectSpeedMult,
  getSubscriptionPrice,
  getTaxPoolCapSeconds,
  getUnclaimedRewardsSummary,
  isThemeOwned,
  MAX_PLAYER_LEVEL,
  migrateState,
  resolveEffectiveCosmeticPreview,
  resolveExecutiveDecision,
  resolveExpiredThemeTrial,
  resolveThemeDesignSystem,
  rollDynamicEventIfDue,
  rollWeeklySubPromo,
  sanitizeCosmeticIdField,
  sanitizeThemeTrialState,
  shouldRunOfflineEntryCheck,
  targetApproval,
  targetHappiness,
  tickConstructionQueue,
  tickLocalMegaProjects,
  tickMacroEconomy,
  tickResearchQueue,
  tickResourceStockpiles,
  tickUpgradeQueue,
  tierOfCompletedTrades,
  toggleItemInPreviewLoadout,
  weekKeyFor,
  type CosmeticPreviewLoadout,
  type DailyOfflineCheckResult,
} from './game/rules';
import {
  collectHistoricalCanonicalClaims,
  type PermanentRewardClaimRecord,
} from './game/rewardIdentity';
import {
  GENUINE_ACTIVITY_EVENTS,
  INACTIVITY_TIMEOUT_MS,
  InactivityController,
  generateInactivityVerificationCode,
  type InactivityPhase,
} from './game/inactivity';
import { playSfx, triggerBuzz } from './game/sound';
import type {
  BuddyStreakInfo,
  BuildingPolicyId,
  CityTimeMode,
  CityWeatherMode,
  CosmeticItemDef,
  CountryTuple,
  DiamondAssetDef,
  DmMessageExtended,
  DmRecipient,
  EquippedCosmetics,
  FriendRequestItem,
  FriendshipItem,
  GameState,
  GameThemeId,
  GiftsSubTab,
  GovtSubTab,
  GovProject,
  GraphicsSettings,
  NotificationItem,
  PlayerProfile,
  PlayersSubTab,
  PolicyCategoryId,
  ProjectType,
  QueueSubscriptionTierId,
  RuntimePerfStats,
  ShopSubTab,
  SocialToastNotification,
  SubscriptionTierId,
  TabId,
  ThemeTrialDurationKey,
  ThemeTrialState,
  TradeOffer,
} from './game/types';
import { ThemeSystemProvider } from './themes/ThemeContext';

interface ToastItem {
  id: number;
  text: string;
}

interface FloatPop {
  id: number;
  text: string;
  x: number;
  y: number;
  color: string;
}

const TAB_LOCK_KEY = 'cet_tab_lock';
const HAS_FIREBASE_AUTH = Boolean(isFirebaseConfigured && auth && db);

function areTradesEqual(a: TradeOffer[], b: TradeOffer[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.status !== y.status ||
      x.refunded !== y.refunded ||
      x.offerCash !== y.offerCash ||
      x.offerGems !== y.offerGems ||
      x.reqCash !== y.reqCash ||
      x.reqGems !== y.reqGems ||
      x.expMs !== y.expMs ||
      x.resMs !== y.resMs ||
      x.message !== y.message
    ) {
      return false;
    }
  }
  return true;
}

function areNotificationsEqual(a: NotificationItem[], b: NotificationItem[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (x.id !== y.id || x.read !== y.read || x.text !== y.text || x.type !== y.type) {
      return false;
    }
  }
  return true;
}

function areDmMessagesEqual(a: DmMessageExtended[], b: DmMessageExtended[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.text !== y.text ||
      x.from !== y.from ||
      x.fromName !== y.fromName ||
      x.status !== y.status ||
      Boolean(x.readBy?.[x.to]) !== Boolean(y.readBy?.[y.to])
    ) {
      return false;
    }
  }
  return true;
}

registerAvatarCloudBridge({
  getAuthToken: getFirebaseAuthToken,
  fetchCloudAvatar: fetchPlayerAvatar,
  fetchCloudAvatarUrl: fetchPlayerAvatarUrl,
});

const HeroSlot: React.FC<{ stageEl: HTMLDivElement }> = React.memo(({ stageEl }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (stageEl.parentNode !== host) {
      host.appendChild(stageEl);
    }
  }, [stageEl]);
  return <div ref={hostRef} className="hero-slot-host" />;
});

export default function App() {
  // Never preload offline shared localStorage before Firebase auth resolves when Firebase is configured
  const [state, setState] = useState<GameState>(() =>
    HAS_FIREBASE_AUTH ? freshState() : readAccountSave(null) || freshState(),
  );
  const stateRef = useRef<GameState>(state);
  stateRef.current = state;

  const [tab, setTab] = useState<TabId>('home');
  const tabRef = useRef<TabId>(tab);
  tabRef.current = tab;
  const [govtSubTab, setGovtSubTab] = useState<GovtSubTab>('infra');
  const [playersSubTab, setPlayersSubTab] = useState<PlayersSubTab>('lb');
  const playersSubTabRef = useRef<PlayersSubTab>(playersSubTab);
  playersSubTabRef.current = playersSubTab;
  const [giftsSubTab, setGiftsSubTab] = useState<GiftsSubTab>('in');
  const [shopSubTab, setShopSubTab] = useState<ShopSubTab>('rank');

  const [gateOpen, setGateOpen] = useState<boolean>(() => {
    if (HAS_FIREBASE_AUTH) return false;
    const params = new URLSearchParams(window.location.search);
    return shouldOpenLoginGateAfterAuth({
      uid: null,
      autostart: params.get('autostart') === '1',
      hasOffline: hasOfflineSave(),
      explicitLogout: hasExplicitLogout(),
      hadSignedInUser: false,
    });
  });
  const gateOpenRef = useRef<boolean>(gateOpen);
  gateOpenRef.current = gateOpen;

  const [user, setUser] = useState<User | null>(null);
  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const [uid, setUid] = useState<string | null>(null);
  const [authResolved, setAuthResolved] = useState<boolean>(() => !HAS_FIREBASE_AUTH);
  const authResolvedRef = useRef<boolean>(authResolved);
  authResolvedRef.current = authResolved;
  const [authMsg, setAuthMsg] = useState('');
  const [cloudReady, setCloudReady] = useState(false);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [mandatoryUpdateLocked, setMandatoryUpdateLocked] = useState(false);
  const [playerLoadingState, setPlayerLoadingState] = useState<PlayerLoadingState>(() =>
    createInitialPlayerLoadingState(typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  );
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [pubProfile, setPubProfile] = useState<PlayerProfile | null>(null);
  const [cloudStatus, setCloudStatus] = useState<{ cls: 'ok' | 'warn' | 'bad' | ''; text: string }>({
    cls: '',
    text: '',
  });
  const [kicked, setKicked] = useState(false);
  const [otherTabLocked, setOtherTabLocked] = useState(false);
  const otherTabLockedRef = useRef(false);
  otherTabLockedRef.current = otherTabLocked;

  const [leaderboard, setLeaderboard] = useState<PlayerProfile[]>([]);
  const [lbLoaded, setLbLoaded] = useState(false);
  const [trades, setTrades] = useState<TradeOffer[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const notificationsRef = useRef<NotificationItem[]>([]);
  notificationsRef.current = notifications;
  const [sentToday, setSentToday] = useState(0);
  const [projects, setProjects] = useState<GovProject[]>([]);
  const [liveProjectProgress, setLiveProjectProgress] = useState<Record<string, number>>({});
  const [friendships, setFriendships] = useState<FriendshipItem[]>([]);
  const [friendRequests, setFriendRequests] = useState<FriendRequestItem[]>([]);
  const [blockedUids, setBlockedUids] = useState<string[]>([]);
  const [blockedProfiles, setBlockedProfiles] = useState<Record<string, PlayerProfile>>({});
  const [buddyStreaks, setBuddyStreaks] = useState<BuddyStreakInfo[]>([]);
  const [dmThreads, setDmThreads] = useState<DmThreadSummary[]>([]);
  const [peerProfiles, setPeerProfiles] = useState<Record<string, PlayerProfile>>({});
  const peerProfilesRef = useRef<Record<string, PlayerProfile>>({});
  peerProfilesRef.current = peerProfiles;
  const fetchedPeerUidsRef = useRef<Set<string>>(new Set());
  const [dmMessages, setDmMessages] = useState<DmMessageExtended[]>([]);
  const [olderDmMessages, setOlderDmMessages] = useState<DmMessageExtended[]>([]);
  const [dmHasMoreOlder, setDmHasMoreOlder] = useState(false);
  const [dmLoadingOlder, setDmLoadingOlder] = useState(false);
  const dmOldestCursorRef = useRef<Timestamp | number | null>(null);
  const dmMessagesRef = useRef<DmMessageExtended[]>([]);
  dmMessagesRef.current = dmMessages;
  const [dmRecipient, setDmRecipient] = useState<DmRecipient | null>(null);
  const dmRecipientRef = useRef<DmRecipient | null>(null);
  dmRecipientRef.current = dmRecipient;
  const [socialToasts, setSocialToasts] = useState<SocialToastNotification[]>([]);
  const [heroStageEl] = useState<HTMLDivElement>(() => {
    const el = document.createElement('div');
    el.className = 'hero-stage-shell';
    return el;
  });

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [floats, setFloats] = useState<FloatPop[]>([]);
  const [graphicsSettings, setGraphicsSettings] = useState<GraphicsSettings>(() => readGraphicsSettings(null));
  const [perfStats, setPerfStats] = useState<RuntimePerfStats>(DEFAULT_PERF_STATS);
  const perfStatsRef = useRef<RuntimePerfStats>(DEFAULT_PERF_STATS);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ id: string; seq: number } | null>(null);
  const focusSeqRef = useRef<number>(0);

  useEffect(() => {
    setGraphicsSettings(readGraphicsSettings(uid));
  }, [uid]);

  // Modals
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsOpenRef = useRef<boolean>(false);
  settingsOpenRef.current = settingsOpen;
  const handlePerfStats = useCallback((stats: RuntimePerfStats) => {
    perfStatsRef.current = stats;
    if (settingsOpenRef.current) {
      setPerfStats(stats);
    }
  }, []);
  const [errorLogOpen, setErrorLogOpen] = useState(false);
  const [notifsOpen, setNotifsOpen] = useState(false);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [isBuddyAdmin, setIsBuddyAdmin] = useState(false);
  const [buddyCoinAdminOpen, setBuddyCoinAdminOpen] = useState(false);
  const [ownAvatarUrl, setOwnAvatarUrl] = useState<string | null | undefined>(undefined);
  const ownAvatarUrlRef = useRef<string | null | undefined>(undefined);
  ownAvatarUrlRef.current = ownAvatarUrl;
  const [profileView, setProfileView] = useState<PlayerProfile | null>(null);
  const [standaloneLegalDoc, setStandaloneLegalDoc] = useState<LegalDocId | null>(() =>
    typeof window !== 'undefined' ? parseLegalRouteFromPath(window.location.pathname) : null,
  );
  const [legalModalDoc, setLegalModalDoc] = useState<LegalDocId | null>(null);
  const [adsProgress, setAdsProgress] = useState<AdsProgressPayload | null>(null);
  const [adsServerStatus, setAdsServerStatus] = useState<AdsStatusPayload | null>(null);
  const adsServerStatusRef = useRef<AdsStatusPayload | null>(null);
  adsServerStatusRef.current = adsServerStatus;
  const [adsLoading, setAdsLoading] = useState(false);
  const [adsError, setAdsError] = useState<string | null>(null);
  const [aiRestriction, setAiRestriction] = useState<AiAdRestrictionInfo | null>(null);
  const aiRestrictionRef = useRef<AiAdRestrictionInfo | null>(null);
  aiRestrictionRef.current = aiRestriction;
  const [economyRestriction, setEconomyRestriction] = useState<EconomyRestrictionInfo | null>(null);
  const economyRestrictionRef = useRef<EconomyRestrictionInfo | null>(null);
  economyRestrictionRef.current = economyRestriction;
  const [inactivityNotice, setInactivityNotice] = useState<string | null>(null);
  const [inactivityState, setInactivityState] = useState<{ phase: InactivityPhase; saveError: string | null }>({
    phase: 'active',
    saveError: null,
  });
  const [inactivityChallengeCode, setInactivityChallengeCode] = useState('');
  const [inactivityChallengeInput, setInactivityChallengeInput] = useState('');
  const [inactivityChallengeMessage, setInactivityChallengeMessage] = useState('');
  const inactivityChallengeOpenRef = useRef(false);
  const inactivityCtrlRef = useRef<InactivityController | null>(null);
  const sessionSyncCtrlRef = useRef<SessionSyncCoordinator>(new SessionSyncCoordinator());
  const clockAnchorRef = useRef<ClockAnchorSnapshot>(
    createClockAnchorSnapshot(
      Date.now(),
      typeof performance !== 'undefined' ? performance.now() : null,
      0,
    ),
  );
  const adsProgressAbortRef = useRef<AbortController | null>(null);
  const adsFetchSeqRef = useRef<number>(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncPath = () => setStandaloneLegalDoc(parseLegalRouteFromPath(window.location.pathname));
    window.addEventListener('popstate', syncPath);
    return () => window.removeEventListener('popstate', syncPath);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.body.classList.toggle('legal-standalone', Boolean(standaloneLegalDoc));
    document.title = standaloneLegalDoc
      ? titleForLegalDoc(standaloneLegalDoc)
      : 'Country Economy Tycoon';
    return () => {
      document.body.classList.remove('legal-standalone');
    };
  }, [standaloneLegalDoc]);

  const handleOpenLegalDoc = useCallback((docId: LegalDocId) => {
    setLegalModalDoc(docId);
  }, []);

  useEffect(() => {
    const key = normalizeUidKey(uid);
    let mounted = true;
    void loadPlayerAvatar(uid).then((url) => {
      if (mounted) setOwnAvatarUrl(url);
    });
    const unsub = subscribeAvatarUpdates(key, (nextUrl) => {
      if (mounted) setOwnAvatarUrl(nextUrl);
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, [uid]);
  const [giftModal, setGiftModal] = useState<{
    mode: 'compose' | 'review';
    target: PlayerProfile | null;
    trade: TradeOffer | null;
  } | null>(null);
  const [dialog, setDialog] = useState<DialogConfig | null>(null);
  const [dismissedErrorId, setDismissedErrorId] = useState<string | null>(null);
  const appErrors = React.useSyncExternalStore(subscribeErrorLog, getErrorLog);

  const [cloudSyncBusy, setCloudSyncBusy] = useState(false);
  const [activeQueueOps, setActiveQueueOps] = useState(0);
  const [avatarUploadBusy, setAvatarUploadBusy] = useState(false);
  const [localViewedChangelogVer, setLocalViewedChangelogVer] = useState<string>(() =>
    readLocalViewedChangelogVersion(null),
  );
  const beginCriticalOpRef = useRef<(() => () => void) | null>(null);
  const whatsNewAutoCheckedRef = useRef<boolean>(false);
  const pwaVerifyVersionRef = useRef<
    | ((force?: boolean) => Promise<{
        verified: boolean;
        outdated: boolean;
        errorCode?: string;
        message?: string;
      }>)
    | null
  >(null);
  const pwaMandatoryRef = useRef<boolean>(false);
  const pwaApplyUpdateRef = useRef<(() => Promise<void>) | null>(null);

  const sidRef = useRef<string>(`${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
  const entryCheckedKeyRef = useRef<string | null>(null);
  const cloudLoadingRef = useRef<boolean>(false);
  const loadCheckpointRef = useRef<PlayerLoadCheckpoint | null>(null);
  const loadAbortRef = useRef<AbortController | null>(null);
  const loadAutoRetryTimerRef = useRef<number | null>(null);
  const authBusyRef = useRef<boolean>(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const signingOutRef = useRef<boolean>(false);
  const [listenerEpoch, setListenerEpoch] = useState(0);
  const activeListenersRef = useRef<Set<() => void>>(new Set());
  const registerRealtimeUnsub = useCallback((unsub: () => void) => {
    let active = true;
    const tracked = () => {
      if (!active) return;
      active = false;
      activeListenersRef.current.delete(tracked);
      unsub();
    };
    activeListenersRef.current.add(tracked);
    return tracked;
  }, []);
  const teardownActiveListeners = useCallback(() => {
    const fns = Array.from(activeListenersRef.current);
    activeListenersRef.current.clear();
    for (const fn of fns) {
      try {
        fn();
      } catch {
        // Ignore unsubscribe cleanup errors during logout
      }
    }
  }, []);
  const walletRevRef = useRef<number>(0);
  const expectedWalletRevRef = useRef<number | null>(null);
  const [previewLoadout, setPreviewLoadout] = useState<CosmeticPreviewLoadout>({});
  const [landmarkFocusRequest, setLandmarkFocusRequest] = useState<{ id: string; seq: number } | null>(null);
  const landmarkFocusSeqRef = useRef(0);
  const [unlockModal, setUnlockModal] = useState<UnlockCelebrationInfo | null>(null);
  const [claimedCanonicalKeys, setClaimedCanonicalKeys] = useState<string[]>([]);
  const [permanentClaimHistory, setPermanentClaimHistory] = useState<PermanentRewardClaimRecord[]>([]);
  const [claimingRewardId, setClaimingRewardId] = useState<string | null>(null);

  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [serverTimeVerified, setServerTimeVerified] = useState(false);
  const [presenceQueryEpoch, setPresenceQueryEpoch] = useState(0);
  const serverOffsetMsRef = useRef<number>(0);
  const serverTimeVerifiedRef = useRef<boolean>(false);
  const wakeOfflineBusyRef = useRef<boolean>(false);
  const leaderboardRawRef = useRef<PlayerProfile[]>([]);
  const lastHeartbeatSuccessAtRef = useRef<number>(0);
  const lastHeartbeatAttemptAtRef = useRef<number>(0);
  const ownLastSeenMsRef = useRef<number>(0);
  const lastActivityRef = useRef<number>(Date.now());
  const lastTickAtRef = useRef<number>(0);
  const cloudSyncTimerRef = useRef<number | null>(null);
  const syncRetryTimerRef = useRef<number | null>(null);
  const cloudRetryTailTimerRef = useRef<number | null>(null);
  const firstDirtyAtRef = useRef<number | null>(null);
  const cloudScheduledFireAtRef = useRef<number | null>(null);
  const mutationSeqRef = useRef<number>(0);
  const syncRetryCountRef = useRef<number>(0);
  const conflictRetryCountRef = useRef<number>(0);
  const writeQueueRef = useRef<UserCloudWriteQueue | null>(null);
  const lastSyncedAtRef = useRef<number>(0);
  const lastPubMetricsAtRef = useRef<number>(0);
  const lastPubMetricsHashRef = useRef<string>('');
  const lastSavedSaveHashRef = useRef<string>('');
  const cloudSyncBusyRef = useRef<boolean>(false);
  const cloudDirtyRef = useRef<boolean>(false);
  const pendingDirtyRef = useRef<boolean>(false);
  const isOnlineRef = useRef<boolean>(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  const syncErrorRef = useRef<{ active: boolean; label: string }>({ active: false, label: '' });
  const localSaveTimerRef = useRef<number | null>(null);
  const toastTimersRef = useRef<Set<number>>(new Set());
  const floatTimersRef = useRef<Set<number>>(new Set());
  const permWarnShownRef = useRef<boolean>(false);
  const cloudSyncPermDeniedRef = useRef<boolean>(false);
  const cloudSyncQuotaPausedRef = useRef<boolean>(false);
  const quotaPausedAtRef = useRef<number>(0);
  const pubProfileRef = useRef<PlayerProfile | null>(null);
  pubProfileRef.current = pubProfile;
  const uidRef = useRef<string | null>(null);
  uidRef.current = uid;
  const prevAuthUidRef = useRef<string | null | undefined>(undefined);
  const cloudReadyRef = useRef<boolean>(false);
  cloudReadyRef.current = cloudReady;
  const needsOnboardingRef = useRef<boolean>(false);
  needsOnboardingRef.current = needsOnboarding;
  const authSeqRef = useRef<number>(0);
  const kickedRef = useRef<boolean>(false);
  kickedRef.current = kicked;
  const completedTradesRef = useRef<number>(0);
  const serverBuddyCoinsRef = useRef<number>(0);
  const lastBuddyCoinSyncKeyRef = useRef<string>('');
  const applyAuthoritativeBuddyCoins = useCallback((rawVal: unknown) => {
    const nextBc = capBuddyCoins(rawVal);
    serverBuddyCoinsRef.current = nextBc;
    const activeUid = uidRef.current;
    if (!activeUid) return;
    setPubProfile((prev) => {
      if (!prev || prev.id !== activeUid || prev.buddyCoins === nextBc) return prev;
      return { ...prev, buddyCoins: nextBc };
    });
    setLeaderboard((prev) => {
      const idx = prev.findIndex((p) => p.id === activeUid);
      if (idx === -1 || prev[idx].buddyCoins === nextBc) return prev;
      const next = [...prev];
      next[idx] = { ...next[idx], buddyCoins: nextBc };
      leaderboardRawRef.current = next;
      return next;
    });
    setProfileView((prev) => {
      if (!prev || prev.id !== activeUid || prev.buddyCoins === nextBc) return prev;
      return { ...prev, buddyCoins: nextBc };
    });
  }, []);
  const projBusyRef = useRef<Set<string>>(new Set());
  const projPayBusyRef = useRef<Set<string>>(new Set());
  const projClaimedLocalRef = useRef<Set<string>>(new Set());
  const projCreatingRef = useRef<boolean>(false);
  const justCreatedProjIdsRef = useRef<Set<string>>(new Set());
  const projStartedLocalAtRef = useRef<Record<string, number>>({});
  const projLiveRef = useRef<Record<string, number>>({});
  const projLastSyncRef = useRef<Record<string, number>>({});
  const projPrevTickMsRef = useRef<Record<string, number>>({});
  const settlingTradesRef = useRef<boolean>(false);
  const markingNotifIdsRef = useRef<Set<string>>(new Set());
  const markDmInflightRef = useRef<Set<string>>(new Set());
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const notifsInitializedRef = useRef<boolean>(false);
  const socialToastTimersRef = useRef<Map<string, number>>(new Map());
  const lastStreakCheckKeyRef = useRef<string>('');
  const streakCheckInFlightKeyRef = useRef<string>('');
  const tradesRef = useRef<TradeOffer[]>([]);
  tradesRef.current = trades;
  const lastSettledTradeCheckRef = useRef<number>(0);
  const subBuyBusyRef = useRef<boolean>(false);
  const queueSubBuyBusyRef = useRef<boolean>(false);
  const cosmeticBuyBusyRef = useRef<boolean>(false);
  const rankBuyBusyRef = useRef<boolean>(false);
  const rewardClaimBusyRef = useRef<Set<string>>(new Set());
  const adClaimBusyRef = useRef<Set<string>>(new Set());
  const lastExpiredSubKeyRef = useRef<string>('');
  const lastExpiredTrialKeyRef = useRef<string>('');
  const rankPositionRef = useRef<number>(1);
  const modalOpenRef = useRef<boolean>(false);
  const anyModalOpen = Boolean(
    dialog || giftModal || settingsOpen || errorLogOpen || notifsOpen || profileView || needsOnboarding || unlockModal,
  );
  modalOpenRef.current = anyModalOpen;

  const updateServerOffset = useCallback((srvMs: number) => {
    if (srvMs > 0 && Number.isFinite(srvMs)) {
      const prevOffset = serverOffsetMsRef.current;
      const wasVerified = serverTimeVerifiedRef.current;
      const nowWall = Date.now();
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : null;
      const next = srvMs - nowWall;
      serverOffsetMsRef.current = next;
      serverTimeVerifiedRef.current = true;
      clockAnchorRef.current = createClockAnchorSnapshot(nowWall, nowPerf, next);
      sessionSyncCtrlRef.current.noteServerTimeVerified(srvMs, nowWall);
      setServerTimeVerified(true);
      setServerOffsetMs((prev) => (Math.abs(prev - next) >= 1000 ? next : prev));
      if (shouldRefreshPresenceQuery(prevOffset, next, wasVerified)) {
        setPresenceQueryEpoch((prev) => prev + 1);
      }
      if (!wasVerified || Math.abs(next - prevOffset) >= 5000) {
        const curUid = uidRef.current;
        if (curUid && leaderboardRawRef.current.length > 0) {
          const calibrated = mergeLeaderboardProfiles(
            leaderboardRawRef.current,
            leaderboardRawRef.current,
            curUid,
            Date.now() + next,
            { isPrunePass: true, ownProfileOverride: pubProfileRef.current },
          );
          leaderboardRawRef.current = calibrated;
          setLeaderboard((prev) => (areLeaderboardListsEqual(prev, calibrated) ? prev : calibrated));
        }
      }
    }
  }, []);

  const refreshCloudStatus = useCallback(() => {
    const badge = computeCloudSyncStatus({
      uid: uidRef.current,
      online: isOnlineRef.current,
      cloudLoading: cloudLoadingRef.current,
      cloudReady: cloudReadyRef.current,
      needsOnboarding: needsOnboardingRef.current,
      kicked: kickedRef.current,
      syncBusy: cloudSyncBusyRef.current,
      pendingDirty: pendingDirtyRef.current,
      cloudDirty: cloudDirtyRef.current,
      permDenied: cloudSyncPermDeniedRef.current,
      quotaPaused: cloudSyncQuotaPausedRef.current,
      syncError: syncErrorRef.current.active,
      errorLabel: syncErrorRef.current.label,
    });
    setCloudStatus((prev) =>
      prev.cls === badge.cls && prev.text === badge.text ? prev : { cls: badge.cls, text: badge.text },
    );
  }, []);

  const getWriteQueue = useCallback((targetUid: string, seq: number): UserCloudWriteQueue => {
    const cur = writeQueueRef.current;
    if (cur && !cur.isInvalidated() && cur.uid === targetUid && cur.authSeq === seq) {
      return cur;
    }
    if (cur) cur.invalidate();
    const next = new UserCloudWriteQueue(targetUid, seq, (pending) => {
      setActiveQueueOps(pending);
    });
    writeQueueRef.current = next;
    return next;
  }, []);

  const isGameplayBlocked = useCallback((): boolean => {
    if (pwaMandatoryRef.current) return true;
    if (otherTabLockedRef.current || kickedRef.current) return true;
    if (
      HAS_FIREBASE_AUTH &&
      (!authResolvedRef.current ||
        (uidRef.current !== null && (cloudLoadingRef.current || needsOnboardingRef.current)))
    ) {
      return true;
    }
    return false;
  }, []);

  const isEconomyEarningRestricted = useCallback((nowMs?: number): boolean => {
    const r = economyRestrictionRef.current;
    if (!r?.restricted) return false;
    const nowSrv = nowMs ?? Date.now() + serverOffsetMsRef.current;
    return r.restrictedUntilMs > nowSrv;
  }, []);

  const applyEconomyRestrictionFromServer = useCallback(
    (restriction?: EconomyRestrictionInfo | null) => {
      if (!restriction) return;
      if (restriction.restricted) {
        economyRestrictionRef.current = restriction;
        setEconomyRestriction(restriction);
      } else {
        economyRestrictionRef.current = null;
        setEconomyRestriction(null);
      }
    },
    [],
  );

  const recordGenuineActivity = useCallback(() => {
    const controller = inactivityCtrlRef.current;
    if (controller?.isInteractionLocked) return;
    const now = Date.now();
    lastActivityRef.current = now;
    controller?.recordActivity(now);
  }, []);

  const triggerHeartbeat = useCallback(async () => {
    const currentUid = uidRef.current;
    const capturedSeq = authSeqRef.current;
    if (
      !currentUid ||
      !isOnlineRef.current ||
      !cloudReadyRef.current ||
      kickedRef.current ||
      needsOnboardingRef.current ||
      cloudSyncBusyRef.current ||
      writeQueueRef.current?.isBusy() ||
      cloudSyncPermDeniedRef.current ||
      cloudSyncQuotaPausedRef.current
    ) {
      return;
    }
    lastHeartbeatAttemptAtRef.current = Date.now();
    try {
      await getWriteQueue(currentUid, capturedSeq).enqueue(() => sendHeartbeat(currentUid));
      if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return;
      lastHeartbeatSuccessAtRef.current = Date.now();
    } catch (err) {
      if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return;
      const code = extractErrorCode(err);
      if (code === 'resource-exhausted') {
        cloudSyncQuotaPausedRef.current = true;
        quotaPausedAtRef.current = Date.now();
        refreshCloudStatus();
      } else if (code === 'permission-denied') {
        cloudSyncPermDeniedRef.current = true;
        refreshCloudStatus();
      }
      if (code !== 'aborted' && code !== 'unavailable' && code !== 'resource-exhausted') {
        recordFirestoreError(err, OperationType.UPDATE, `players/${currentUid}`);
      }
    }
  }, [getWriteQueue, refreshCloudStatus]);

  const addToast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, text }]);
    const tid = window.setTimeout(() => {
      toastTimersRef.current.delete(tid);
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2800);
    toastTimersRef.current.add(tid);
  }, []);

  const spawnFloat = useCallback((text: string, x: number, y: number, color = '#ffc23d') => {
    if (!stateRef.current.set.anim) return;
    const clampedX = Math.max(24, Math.min(window.innerWidth - 110, x - 20));
    const clampedY = Math.max(40, Math.min(window.innerHeight - 80, y - 24));
    const id = Date.now() + Math.random();
    setFloats((prev) => [...prev.slice(-10), { id, text, x: clampedX, y: clampedY, color }]);
    const tid = window.setTimeout(() => {
      floatTimersRef.current.delete(tid);
      setFloats((prev) => prev.filter((f) => f.id !== id));
    }, 950);
    floatTimersRef.current.add(tid);
  }, []);

  const saveLocal = useCallback((next: GameState, targetUid: string | null = uidRef.current) => {
    if (localSaveTimerRef.current) {
      window.clearTimeout(localSaveTimerRef.current);
      localSaveTimerRef.current = null;
    }
    if (HAS_FIREBASE_AUTH && !authResolvedRef.current) return;
    if (targetUid !== uidRef.current) return;
    if (targetUid !== null && (cloudLoadingRef.current || needsOnboardingRef.current)) return;
    writeAccountSave(targetUid, next);
  }, []);

  const syncLocalPubCosmetics = useCallback((nextState: GameState) => {
    const eq = getEquippedCosmetics(nextState);
    setPubProfile((prev) =>
      prev
        ? {
            ...prev,
            cosFrame: eq.frame || '',
            cosNameFx: eq.nameEffect || '',
            cosBadge: eq.badge || '',
            cosAnim: eq.anim || '',
            cosLbAnim: eq.lbAnim || '',
            eqStk: nextState.eqStk || '',
          }
        : prev,
    );
  }, []);

  const mergeAuthoritativeThemeTrialState = useCallback(
    (
      cur: GameState,
      serverTrial: ThemeTrialState | null | undefined,
      themeTrialManaged: boolean | undefined,
      nowMs: number,
    ): { next: GameState; changed: boolean } => {
      if (!themeTrialManaged && serverTrial === undefined) {
        const resolved = resolveExpiredThemeTrial(cur, nowMs);
        return { next: resolved, changed: resolved !== cur };
      }
      const normalizedSrv = serverTrial
        ? sanitizeThemeTrialState(serverTrial, (tid) => isThemeOwned(cur, tid), nowMs)
        : null;
      if (!normalizedSrv) {
        if (themeTrialManaged && cur.themeTrial) {
          const fallbackTheme: GameThemeId =
            cur.theme && isThemeOwned(cur, cur.theme)
              ? cur.theme
              : cur.themeTrial.prevThemeId && isThemeOwned(cur, cur.themeTrial.prevThemeId)
                ? cur.themeTrial.prevThemeId
                : 'midnight_galaxy';
          return {
            next: {
              ...cur,
              theme: fallbackTheme,
              themeTrial: null,
            },
            changed: true,
          };
        }
        const resolved = resolveExpiredThemeTrial(cur, nowMs);
        return { next: resolved, changed: resolved !== cur };
      }
      const sameTrial =
        cur.themeTrial &&
        cur.themeTrial.themeId === normalizedSrv.themeId &&
        cur.themeTrial.startedAtMs === normalizedSrv.startedAtMs &&
        cur.themeTrial.expiresAtMs === normalizedSrv.expiresAtMs;
      const mergedTrial: ThemeTrialState = sameTrial
        ? {
            ...normalizedSrv,
            paused: Boolean(cur.themeTrial?.paused),
          }
        : normalizedSrv;
      const sameExact =
        cur.themeTrial &&
        cur.themeTrial.themeId === mergedTrial.themeId &&
        cur.themeTrial.durationKey === mergedTrial.durationKey &&
        cur.themeTrial.startedAtMs === mergedTrial.startedAtMs &&
        cur.themeTrial.expiresAtMs === mergedTrial.expiresAtMs &&
        cur.themeTrial.prevThemeId === mergedTrial.prevThemeId &&
        Boolean(cur.themeTrial.paused) === Boolean(mergedTrial.paused);
      if (sameExact) {
        return { next: cur, changed: false };
      }
      return {
        next: {
          ...cur,
          themeTrial: mergedTrial,
        },
        changed: true,
      };
    },
    [],
  );

  const reconcileServerThemeTrialFromSnapshot = useCallback(
    (
      serverTrial: ThemeTrialState | null | undefined,
      themeTrialManaged: boolean | undefined,
      serverNowMs?: number,
    ) => {
      if (typeof serverNowMs === 'number' && serverNowMs > 0) {
        updateServerOffset(serverNowMs);
      }
      if (cosmeticBuyBusyRef.current) return;
      const nowSrv =
        typeof serverNowMs === 'number' && serverNowMs > 0
          ? serverNowMs
          : Date.now() + serverOffsetMsRef.current;
      const cur = stateRef.current;
      const { next, changed } = mergeAuthoritativeThemeTrialState(
        cur,
        serverTrial,
        themeTrialManaged,
        nowSrv,
      );
      if (changed) {
        stateRef.current = next;
        saveLocal(next);
        setState((prev) => mergeAuthoritativeThemeTrialState(prev, serverTrial, themeTrialManaged, nowSrv).next);
      }
    },
    [mergeAuthoritativeThemeTrialState, saveLocal, updateServerOffset],
  );

  const mergeClaimRecordAndKeys = useCallback(
    (
      keys?: string[],
      record?: PermanentRewardClaimRecord | null,
      bulkRecords?: PermanentRewardClaimRecord[],
    ) => {
      if ((keys && keys.length > 0) || record?.canonicalRewardKey) {
        setClaimedCanonicalKeys((prev) => {
          const next = new Set(prev);
          for (const k of keys || []) {
            if (k) next.add(k);
          }
          if (record?.canonicalRewardKey) {
            next.add(record.canonicalRewardKey);
          }
          return next.size === prev.length ? prev : Array.from(next);
        });
      }
      if (record || (bulkRecords && bulkRecords.length > 0)) {
        setPermanentClaimHistory((prev) => {
          const map = new Map<string, PermanentRewardClaimRecord>();
          for (const r of prev) {
            const dk = r.repeatable ? `${r.canonicalRewardKey}__${r.txId}` : r.canonicalRewardKey;
            map.set(dk, r);
          }
          for (const r of [...(bulkRecords || []), ...(record ? [record] : [])]) {
            const dk = r.repeatable ? `${r.canonicalRewardKey}__${r.txId}` : r.canonicalRewardKey;
            const existing = map.get(dk);
            if (!existing || (existing.reconciledFromLegacy && !r.reconciledFromLegacy)) {
              map.set(dk, r);
            }
          }
          return Array.from(map.values()).sort((a, b) => (b.claimedAtMs || 0) - (a.claimedAtMs || 0));
        });
      }
    },
    [],
  );

  const refreshPermanentClaimHistory = useCallback(
    async (expectedUid?: string, expectedSeq?: number) => {
      const targetUid = expectedUid ?? uidRef.current;
      const targetSeq = expectedSeq ?? authSeqRef.current;
      if (!targetUid || !isOnlineRef.current) return;
      const hist = await fetchRewardClaimHistoryOnline().catch(() => null);
      if (!hist?.ok || !isSessionStillValid(uidRef.current, targetUid, authSeqRef.current, targetSeq)) {
        return;
      }
      mergeClaimRecordAndKeys(hist.claimedCanonicalKeys, undefined, hist.claims);
      const miss = hist.missingSaveFlags;
      if (miss && (miss.achievements.length > 0 || miss.challenges.length > 0 || miss.milestones.length > 0)) {
        const cur = stateRef.current;
        const nextAch = { ...(cur.achievements || {}) };
        const nextChal = { ...(cur.challenges || {}) };
        const nextMs = { ...(cur.milestones || {}) };
        let changed = false;
        for (const id of miss.achievements) {
          if (!nextAch[id]) {
            nextAch[id] = 1;
            changed = true;
          }
        }
        for (const id of miss.challenges) {
          if (!nextChal[id]) {
            nextChal[id] = 1;
            changed = true;
          }
        }
        for (const id of miss.milestones) {
          if (!nextMs[id]) {
            nextMs[id] = 1;
            changed = true;
          }
        }
        if (changed) {
          const reconciled: GameState = {
            ...cur,
            achievements: nextAch,
            challenges: nextChal,
            milestones: nextMs,
          };
          stateRef.current = reconciled;
          saveLocal(reconciled, targetUid);
          setState((prev) => ({
            ...prev,
            achievements: { ...(prev.achievements || {}), ...nextAch },
            challenges: { ...(prev.challenges || {}), ...nextChal },
            milestones: { ...(prev.milestones || {}), ...nextMs },
          }));
        }
      }
    },
    [mergeClaimRecordAndKeys, saveLocal],
  );

  const scheduleSaveLocal = useCallback(() => {
    if (HAS_FIREBASE_AUTH && !authResolvedRef.current) return;
    const capturedUid = uidRef.current;
    const capturedSeq = authSeqRef.current;
    if (capturedUid !== null && (cloudLoadingRef.current || needsOnboardingRef.current)) return;
    if (localSaveTimerRef.current) window.clearTimeout(localSaveTimerRef.current);
    localSaveTimerRef.current = window.setTimeout(() => {
      localSaveTimerRef.current = null;
      if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
      if (capturedUid !== null && (cloudLoadingRef.current || needsOnboardingRef.current)) return;
      writeAccountSave(capturedUid, stateRef.current);
    }, 300);
  }, []);

  useEffect(() => {
    installGlobalErrorListeners();
    const toastTimers = toastTimersRef.current;
    const floatTimers = floatTimersRef.current;
    return () => {
      if (localSaveTimerRef.current) window.clearTimeout(localSaveTimerRef.current);
      if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
      if (syncRetryTimerRef.current) window.clearTimeout(syncRetryTimerRef.current);
      if (cloudRetryTailTimerRef.current) window.clearTimeout(cloudRetryTailTimerRef.current);
      for (const tid of toastTimers) window.clearTimeout(tid);
      toastTimers.clear();
      for (const tid of floatTimers) window.clearTimeout(tid);
      floatTimers.clear();
    };
  }, []);

  // Keep body classes synced with animation preference, graphics UI FX settings, and modal/gate/update state
  useEffect(() => {
    document.body.classList.toggle('noanim', !state.set.anim);
  }, [state.set.anim]);

  useEffect(() => {
    document.body.classList.toggle('reduced-motion', Boolean(graphicsSettings.reducedMotion));
    document.body.classList.toggle('ui-fx-off', graphicsSettings.uiEffectsEnabled === false);
    document.body.classList.toggle(
      'ui-fx-low',
      graphicsSettings.uiEffectsEnabled !== false && graphicsSettings.uiAnimationQuality === 'low',
    );
  }, [
    graphicsSettings.reducedMotion,
    graphicsSettings.uiEffectsEnabled,
    graphicsSettings.uiAnimationQuality,
  ]);

  useEffect(() => {
    document.body.classList.toggle('modal-open', anyModalOpen);
  }, [anyModalOpen]);

  useEffect(() => {
    document.body.classList.toggle('gate-open', gateOpen);
  }, [gateOpen]);

  useEffect(() => {
    setLocalViewedChangelogVer(readLocalViewedChangelogVersion(uid));
  }, [uid]);

  const activeThemeId = previewLoadout.themeId || getActiveThemeId(state, Date.now() + serverOffsetMs);
  const activeDesignSystem = resolveThemeDesignSystem(activeThemeId);
  useEffect(() => {
    document.documentElement.dataset.theme = activeThemeId;
    document.documentElement.dataset.themeSystem = activeDesignSystem;
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      const bgToken = activeThemeId === 'midnight_galaxy'
        ? '#e7f0ff'
        : activeDesignSystem === 'liquid_glass'
          ? '#e8f3ff'
          : activeDesignSystem === 'claymorphism'
            ? '#fdf3e3'
            : activeDesignSystem === 'futuristic_neon'
              ? '#050816'
              : activeDesignSystem === 'fintech_pro'
                ? '#0a192f'
                : activeDesignSystem === 'aurora_glass'
                  ? '#070b1d'
                  : activeDesignSystem === 'neumorphism'
                    ? '#e6ecf5'
                    : getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#141033';
      metaTheme.setAttribute('content', bgToken);
    }
  }, [activeThemeId, activeDesignSystem]);

  useEffect(() => {
    if (tab !== 'shop' || shopSubTab !== 'diamond') {
      setPreviewLoadout((prev) => {
        if (tab === 'build' && prev.landmarkId) {
          return prev.frame || prev.nameEffect || prev.badge || prev.anim || prev.themeId
            ? { landmarkId: prev.landmarkId, focusItemId: prev.landmarkId }
            : prev;
        }
        return {};
      });
    }
  }, [tab, shopSubTab]);

  // Track genuine human user activity ONLY (timers/intervals/polling never reset this)
  useEffect(() => {
    const bump = () => {
      recordGenuineActivity();
    };
    for (const evName of GENUINE_ACTIVITY_EVENTS) {
      window.addEventListener(evName, bump, { passive: true });
    }
    return () => {
      for (const evName of GENUINE_ACTIVITY_EVENTS) {
        window.removeEventListener(evName, bump);
      }
    };
  }, [recordGenuineActivity]);

  // Single-tab localStorage + BroadcastChannel lock (releases cleanly on reload/close)
  useEffect(() => {
    const releaseOwnLock = () => {
      try {
        const cur = localStorage.getItem(TAB_LOCK_KEY);
        if (cur && JSON.parse(cur).id === sidRef.current) {
          localStorage.removeItem(TAB_LOCK_KEY);
        }
      } catch {
        // ignore
      }
    };
    const lockMsg = (type: 'claim' | 'heartbeat' | 'release') => ({
      type,
      id: sidRef.current,
      t: Date.now(),
    });
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel('cet_tab_lock_v1');
      }
    } catch {
      channel = null;
    }
    const handleExit = () => {
      saveLocal(stateRef.current);
      try {
        channel?.postMessage(lockMsg('release'));
      } catch {
        // ignore
      }
      releaseOwnLock();
    };
    const claimTab = () => {
      const cur = localStorage.getItem(TAB_LOCK_KEY);
      if (cur && cur !== sidRef.current) {
        try {
          const parsed = JSON.parse(cur) as { id: string; t: number };
          if (parsed.id !== sidRef.current && Date.now() - parsed.t < 7000) {
            otherTabLockedRef.current = true;
            setOtherTabLocked(true);
            return;
          }
        } catch {
          // Malformed
        }
      }
      otherTabLockedRef.current = false;
      setOtherTabLocked(false);
      localStorage.setItem(TAB_LOCK_KEY, JSON.stringify({ id: sidRef.current, t: Date.now() }));
      try {
        channel?.postMessage(lockMsg('claim'));
      } catch {
        // ignore
      }
    };
    claimTab();
    const iv = window.setInterval(() => {
      if (!otherTabLockedRef.current && !kickedRef.current) {
        localStorage.setItem(TAB_LOCK_KEY, JSON.stringify({ id: sidRef.current, t: Date.now() }));
        try {
          channel?.postMessage(lockMsg('heartbeat'));
        } catch {
          // ignore
        }
      }
    }, 2500);
    if (channel) {
      channel.onmessage = (ev: MessageEvent<{ type?: string; id?: string; t?: number }>) => {
        const msg = ev?.data;
        if (!msg || !msg.id || msg.id === sidRef.current) return;
        if (msg.type === 'release') {
          claimTab();
          return;
        }
        if (typeof msg.t === 'number' && Date.now() - msg.t < 7000) {
          otherTabLockedRef.current = true;
          setOtherTabLocked(true);
        }
      };
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === TAB_LOCK_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue) as { id: string; t: number };
          if (parsed.id !== sidRef.current && Date.now() - parsed.t < 7000) {
            otherTabLockedRef.current = true;
            setOtherTabLocked(true);
          }
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pagehide', handleExit);
    window.addEventListener('beforeunload', handleExit);
    return () => {
      window.clearInterval(iv);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pagehide', handleExit);
      window.removeEventListener('beforeunload', handleExit);
      releaseOwnLock();
      try {
        channel?.postMessage(lockMsg('release'));
        channel?.close();
      } catch {
        // ignore
      }
    };
  }, [saveLocal]);

  const handleKicked = useCallback(() => {
    if (kickedRef.current) return;
    kickedRef.current = true;
    writeQueueRef.current?.invalidate();
    writeQueueRef.current = null;
    setKicked(true);
    refreshCloudStatus();
  }, [refreshCloudStatus]);

  const performCloudSync = useCallback(
    async (immediate = false): Promise<boolean> => {
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (!currentUid || !cloudReadyRef.current || kickedRef.current || needsOnboardingRef.current) return false;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        isOnlineRef.current = false;
        pendingDirtyRef.current = true;
        syncErrorRef.current = { active: false, label: '' };
        refreshCloudStatus();
        return false;
      }
      if (!isOnlineRef.current && immediate) {
        isOnlineRef.current = true;
      }
      if (!isOnlineRef.current) {
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        return false;
      }
      if (!immediate && (cloudSyncPermDeniedRef.current || cloudSyncQuotaPausedRef.current)) return false;
      if (immediate) {
        cloudSyncPermDeniedRef.current = false;
        cloudSyncQuotaPausedRef.current = false;
        syncRetryCountRef.current = 0;
        conflictRetryCountRef.current = 0;
        syncErrorRef.current = { active: false, label: '' };
      }
      if (cloudSyncTimerRef.current) {
        window.clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = null;
      }
      if (syncRetryTimerRef.current) {
        window.clearTimeout(syncRetryTimerRef.current);
        syncRetryTimerRef.current = null;
      }
      if (cloudRetryTailTimerRef.current) {
        window.clearTimeout(cloudRetryTailTimerRef.current);
        cloudRetryTailTimerRef.current = null;
      }
      if (cloudSyncBusyRef.current) {
        cloudDirtyRef.current = true;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        if (!immediate) return false;
        const waitStarted = Date.now();
        while (cloudSyncBusyRef.current && Date.now() - waitStarted < 6000) {
          await new Promise((resolve) => window.setTimeout(resolve, 60));
        }
        if (cloudSyncBusyRef.current) return false;
        if (!pendingDirtyRef.current && !cloudDirtyRef.current && !syncErrorRef.current.active) {
          return true;
        }
      }

      cloudSyncBusyRef.current = true;
      setCloudSyncBusy(true);
      cloudDirtyRef.current = false;
      firstDirtyAtRef.current = null;
      cloudScheduledFireAtRef.current = null;
      let capturedMutationSeq = mutationSeqRef.current;
      let snapshotState = stateRef.current;
      let preWriteWallet = {
        cash: snapshotState.cash,
        gems: snapshotState.gems,
        stk: { ...(snapshotState.stk || {}) },
      };
      let nowSrv = Date.now() + serverOffsetMsRef.current;
      let syncConfirmed = false;
      refreshCloudStatus();

      try {
        const res = await getWriteQueue(currentUid, capturedSeq).enqueue(async () => {
          if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
            throw Object.assign(new Error('Active account changed'), { code: 'aborted' });
          }
          capturedMutationSeq = mutationSeqRef.current;
          snapshotState = stateRef.current;
          preWriteWallet = {
            cash: snapshotState.cash,
            gems: snapshotState.gems,
            stk: { ...(snapshotState.stk || {}) },
          };
          nowSrv = Date.now() + serverOffsetMsRef.current;
          expectedWalletRevRef.current = walletRevRef.current + 1;
          return syncSaveToCloud({
            expectedUid: currentUid,
            state: snapshotState,
            pubStats: pubProfileRef.current?.stats,
            completedTradesCount: completedTradesRef.current,
            rev: walletRevRef.current,
            sid: sidRef.current,
            nowSrvMs: nowSrv,
            onKicked: handleKicked,
          });
        });
        if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return false;
        walletRevRef.current = res.wallet.rev;
        syncRetryCountRef.current = 0;
        syncErrorRef.current = { active: false, label: '' };
        cloudSyncPermDeniedRef.current = false;
        cloudSyncQuotaPausedRef.current = false;
        quotaPausedAtRef.current = 0;
        permWarnShownRef.current = false;
        lastSyncedAtRef.current = Date.now();
        lastPubMetricsAtRef.current = lastSyncedAtRef.current;
        lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
          snapshotState,
          pubProfileRef.current?.stats,
          completedTradesRef.current,
          nowSrv,
        );
        lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(snapshotState, nowSrv);

        const hasMutationsDuringWrite = mutationSeqRef.current > capturedMutationSeq;
        if (!res.accepted) {
          const conflict = resolveWalletRevisionConflict({
            localState: stateRef.current,
            serverWallet: res.wallet,
            serverSave: res.serverSave,
            hasLocalMutationsDuringWrite: hasMutationsDuringWrite,
            preWriteWallet,
          });
          const prevTct = Number(stateRef.current.taxColT || 0);
          const nextTct = Number(conflict.nextState.taxColT || 0);
          const nextTaxPool = prevTct > nextTct ? stateRef.current.taxPool : conflict.nextState.taxPool;
          const mergedConflictState: GameState = {
            ...conflict.nextState,
            taxPool: Math.max(0, Number(nextTaxPool) || 0),
            ...(Math.max(prevTct, nextTct) > 0 ? { taxColT: Math.max(prevTct, nextTct) } : {}),
          };
          stateRef.current = mergedConflictState;
          saveLocal(mergedConflictState, currentUid);
          setState(mergedConflictState);
          if (!conflict.shouldFollowUpSync && !hasMutationsDuringWrite) {
            conflictRetryCountRef.current = 0;
            pendingDirtyRef.current = false;
            syncConfirmed = true;
          } else if (conflictRetryCountRef.current < MAX_TRANSIENT_RETRIES && isOnlineRef.current) {
            conflictRetryCountRef.current += 1;
            pendingDirtyRef.current = true;
            const backoff = computeSyncRetryBackoffMs(conflictRetryCountRef.current, Math.random() * 0.25);
            syncErrorRef.current = { active: false, label: '' };
            syncRetryTimerRef.current = window.setTimeout(() => {
              syncRetryTimerRef.current = null;
              if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                void performCloudSync(false);
              }
            }, backoff);
          } else {
            pendingDirtyRef.current = true;
            syncErrorRef.current = { active: true, label: 'Sync Conflict' };
            recordAppError({
              source: 'sync',
              code: 'failed-precondition',
              path: `players/${currentUid}`,
              message: 'Cloud save version conflict after retries — tap Sync Conflict to retry.',
            });
            if (immediate) addToast('Cloud save conflict — tap Sync Conflict to retry.');
          }
        } else {
          conflictRetryCountRef.current = 0;
          if (hasMutationsDuringWrite) {
            pendingDirtyRef.current = true;
            cloudDirtyRef.current = true;
          } else {
            pendingDirtyRef.current = false;
            syncConfirmed = true;
          }
          lastHeartbeatSuccessAtRef.current = Date.now();
        }
      } catch (err) {
        if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return false;
        const classified = classifySyncError(
          err,
          typeof navigator === 'undefined' ? true : navigator.onLine !== false,
        );
        if (classified.kind === 'displaced' || classified.kind === 'account-changed') {
          // handleKicked or session validation updates UI
        } else if (classified.kind === 'not-initialized') {
          if (db) {
            const pRef = doc(db, 'players', currentUid);
            const pCheck = await getDocFromServer(pRef)
              .catch(() => getDoc(pRef))
              .catch(() => null);
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return false;
            if (pCheck && !pCheck.exists()) {
              needsOnboardingRef.current = true;
              cloudReadyRef.current = false;
              setNeedsOnboarding(true);
              setCloudReady(false);
              refreshCloudStatus();
              return false;
            }
          }
          cloudDirtyRef.current = true;
          pendingDirtyRef.current = true;
        } else if (classified.kind === 'permission') {
          cloudSyncPermDeniedRef.current = true;
          cloudDirtyRef.current = false;
          syncRetryCountRef.current = 0;
          if (!permWarnShownRef.current || immediate) {
            permWarnShownRef.current = true;
            addToast(formatFirebaseError(err));
          }
        } else if (classified.kind === 'quota') {
          cloudSyncQuotaPausedRef.current = true;
          quotaPausedAtRef.current = Date.now();
          cloudDirtyRef.current = false;
          syncRetryCountRef.current = 0;
          recordAppError({
            source: 'sync',
            code: classified.code || 'resource-exhausted',
            path: `players/${currentUid}`,
            message: classified.message || 'Firebase Spark free plan quota reached — auto-sync paused (saved locally).',
          });
          addToast('Firebase free quota limit reached — progress saved locally.');
        } else if (classified.kind === 'offline') {
          isOnlineRef.current = false;
          pendingDirtyRef.current = true;
          syncRetryCountRef.current = 0;
          syncErrorRef.current = { active: false, label: '' };
        } else if (classified.kind === 'version-conflict' || classified.kind === 'transient') {
          if (classified.kind === 'version-conflict' && db) {
            try {
              const [wSnap, sSnap] = await Promise.all([
                getDocFromServer(doc(db, 'players', currentUid, 'private', 'wallet')),
                getDocFromServer(doc(db, 'saves', currentUid)).catch(() => null),
              ]);
              if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return false;
              if (wSnap.exists()) {
                const w = wSnap.data();
                const srvRev = Number.isFinite(Number(w.rev)) ? Math.max(0, Math.floor(Number(w.rev))) : 0;
                if (srvRev !== walletRevRef.current) {
                  walletRevRef.current = srvRev;
                  const conflict = resolveWalletRevisionConflict({
                    localState: stateRef.current,
                    serverWallet: {
                      cash: capValue(w.cash, 1e13),
                      gems: capValue(w.gems, 1e9),
                      ...(w.buddyCoins !== undefined ? { buddyCoins: capBuddyCoins(w.buddyCoins) } : {}),
                      stk: cleanStickersMap(w.stk),
                    },
                    serverSave:
                      sSnap && sSnap.exists() ? (sSnap.data()?.save as Partial<GameState> | undefined) : undefined,
                    hasLocalMutationsDuringWrite: true,
                    preWriteWallet,
                  });
                  const prevTct = Number(stateRef.current.taxColT || 0);
                  const nextTct = Number(conflict.nextState.taxColT || 0);
                  const nextTaxPool = prevTct > nextTct ? stateRef.current.taxPool : conflict.nextState.taxPool;
                  const mergedConflictState: GameState = {
                    ...conflict.nextState,
                    taxPool: Math.max(0, Number(nextTaxPool) || 0),
                    ...(Math.max(prevTct, nextTct) > 0 ? { taxColT: Math.max(prevTct, nextTct) } : {}),
                  };
                  stateRef.current = mergedConflictState;
                  saveLocal(mergedConflictState, currentUid);
                  setState(mergedConflictState);
                }
              }
            } catch {
              // Fall through to bounded retry below
            }
          }
          pendingDirtyRef.current = true;
          if (syncRetryCountRef.current < MAX_TRANSIENT_RETRIES && isOnlineRef.current) {
            syncRetryCountRef.current += 1;
            const backoff = computeSyncRetryBackoffMs(syncRetryCountRef.current, Math.random() * 0.25);
            syncErrorRef.current = { active: false, label: '' };
            syncRetryTimerRef.current = window.setTimeout(() => {
              syncRetryTimerRef.current = null;
              if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                void performCloudSync(false);
              }
            }, backoff);
          } else {
            syncErrorRef.current = {
              active: true,
              label: classified.kind === 'version-conflict' ? 'Sync Conflict' : 'Sync Error',
            };
            recordAppError({
              source: 'sync',
              code: classified.code || undefined,
              path: `players/${currentUid}`,
              message: classified.message || 'Cloud sync failed — tap Sync Error to retry',
            });
            if (immediate) addToast(formatFirebaseError(err));
          }
        } else {
          pendingDirtyRef.current = true;
          syncErrorRef.current = { active: true, label: 'Sync Error' };
          recordAppError({
            source: 'sync',
            code: classified.code || undefined,
            path: `players/${currentUid}`,
            message: classified.message || 'Cloud sync failed — tap Sync Error to retry',
          });
          if (immediate) addToast(formatFirebaseError(err));
        }
      } finally {
        expectedWalletRevRef.current = null;
        cloudSyncBusyRef.current = false;
        setCloudSyncBusy(false);
        if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
          refreshCloudStatus();
          if (
            cloudDirtyRef.current &&
            isOnlineRef.current &&
            !cloudSyncPermDeniedRef.current &&
            !cloudSyncQuotaPausedRef.current
          ) {
            cloudDirtyRef.current = false;
            cloudRetryTailTimerRef.current = window.setTimeout(() => {
              cloudRetryTailTimerRef.current = null;
              if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                void performCloudSync(false);
              }
            }, SYNC_TAIL_DRAIN_MS);
          }
        }
      }
      return syncConfirmed;
    },
    [addToast, getWriteQueue, handleKicked, refreshCloudStatus, saveLocal],
  );

  const scheduleCloudSync = useCallback(
    (delayMs = SYNC_COALESCE_DEBOUNCE_MS) => {
      mutationSeqRef.current += 1;
      pendingDirtyRef.current = true;
      syncErrorRef.current = { active: false, label: '' };
      const capturedUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (
        !capturedUid ||
        !cloudReadyRef.current ||
        kickedRef.current ||
        needsOnboardingRef.current ||
        cloudSyncPermDeniedRef.current ||
        cloudSyncQuotaPausedRef.current
      ) {
        if (capturedUid) refreshCloudStatus();
        return;
      }
      if (!isOnlineRef.current || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        isOnlineRef.current = false;
        refreshCloudStatus();
        return;
      }
      if (syncRetryCountRef.current > 0) {
        syncRetryCountRef.current = 0;
      }
      if (conflictRetryCountRef.current > 0) {
        conflictRetryCountRef.current = 0;
      }
      if (syncRetryTimerRef.current) {
        window.clearTimeout(syncRetryTimerRef.current);
        syncRetryTimerRef.current = null;
      }
      if (cloudSyncBusyRef.current) {
        cloudDirtyRef.current = true;
        refreshCloudStatus();
        return;
      }

      const now = Date.now();
      const { delayMs: coalescedDelay, nextFirstDirtyAtMs } = computeCoalescedDelayMs(
        { firstDirtyAtMs: firstDirtyAtRef.current, scheduledAtMs: cloudScheduledFireAtRef.current },
        delayMs,
        now,
        SYNC_MAX_WAIT_MS,
      );
      firstDirtyAtRef.current = nextFirstDirtyAtMs;
      const targetFireAt = now + coalescedDelay;

      if (
        cloudSyncTimerRef.current !== null &&
        cloudScheduledFireAtRef.current !== null &&
        cloudScheduledFireAtRef.current <= targetFireAt
      ) {
        refreshCloudStatus();
        return;
      }

      if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
      cloudScheduledFireAtRef.current = targetFireAt;
      refreshCloudStatus();
      cloudSyncTimerRef.current = window.setTimeout(() => {
        cloudSyncTimerRef.current = null;
        cloudScheduledFireAtRef.current = null;
        if (isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) {
          void performCloudSync(false);
        }
      }, coalescedDelay);
    },
    [performCloudSync, refreshCloudStatus],
  );

  // Build Welcome / Daily Streak modal from pure daily & offline check outcome
  const buildEntryDialog = useCallback((res: DailyOfflineCheckResult): DialogConfig | null => {
    const formatAwayDuration = (sec: number): string => {
      const s = Math.max(0, Math.floor(sec));
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      if (h > 0 && m > 0) return `${h}h ${m}m`;
      if (h > 0) return `${h}h`;
      return `${Math.max(1, m)}m`;
    };
    const awayLabel = formatAwayDuration(res.offlineAwaySec);
    if (res.dailyGrant) {
      const g = res.dailyGrant;
      return {
        title: `Day ${g.streak} Streak!`,
        body: (
          <div>
            <p>Welcome back! Here is today&apos;s treasury bonus:</p>
            <p style={{ fontSize: 18, color: 'var(--gold)', fontFamily: 'var(--d)' }}>
              +₨ {formatNumber(g.cashAdded)} {g.gemsAdded > 0 ? `· +${g.gemsAdded} Diamonds` : ''}
              {g.sticker ? ` · ${g.sticker.n}` : ''}
            </p>
            {g.sticker && (
              <div style={{ margin: '8px auto' }}>
                <StickerArt id={g.sticker.id} size={34} />
              </div>
            )}
            {res.offlineCredited >= 1 && (
              <div style={{ fontSize: 12.5, marginTop: 8, opacity: 0.92 }}>
                <div className="ok" style={{ fontWeight: 700 }}>
                  Plus +₨ {formatNumber(res.offlineCredited)} offline earnings added to Treasury Cash!
                </div>
                <div style={{ opacity: 0.8, marginTop: 2 }}>
                  Away {awayLabel}{res.offlineWasCapped ? ' (30m cap)' : ''} · Equivalent online: ₨{' '}
                  {formatNumber(res.offlineEquivalentOnlineEarnings)} × 20%
                </div>
              </div>
            )}
          </div>
        ),
        actions: [{ label: 'Collect', variant: 'gold', onClick: () => setDialog(null) }],
      };
    }
    if (res.offlineCredited >= 1) {
      return {
        title: 'Welcome Back!',
        body: (
          <div>
            <p style={{ margin: '0 0 8px' }}>
              Your nation kept producing while you were away for <b>{awayLabel}</b>
              {res.offlineWasCapped ? ' (30m offline cap reached)' : ''}.
            </p>
            <p style={{ margin: '0 0 6px', fontSize: 13, opacity: 0.88 }}>
              Equivalent online earnings: ₨ {formatNumber(res.offlineEquivalentOnlineEarnings)} × 20% offline rate
            </p>
            <p style={{ margin: 0, fontSize: 16 }}>
              <b className="ok">+₨ {formatNumber(res.offlineCredited)}</b> added to Treasury Cash
            </p>
          </div>
        ),
        actions: [{ label: 'Collect', variant: 'mint', onClick: () => setDialog(null) }],
      };
    }
    return null;
  }, []);

  const resetSessionStateForAccountSwitch = useCallback(
    (nextUid: string | null) => {
      if (cloudSyncTimerRef.current) {
        window.clearTimeout(cloudSyncTimerRef.current);
        cloudSyncTimerRef.current = null;
      }
      if (syncRetryTimerRef.current) {
        window.clearTimeout(syncRetryTimerRef.current);
        syncRetryTimerRef.current = null;
      }
      if (localSaveTimerRef.current) {
        window.clearTimeout(localSaveTimerRef.current);
        localSaveTimerRef.current = null;
      }
      if (cloudRetryTailTimerRef.current) {
        window.clearTimeout(cloudRetryTailTimerRef.current);
        cloudRetryTailTimerRef.current = null;
      }
      if (loadAutoRetryTimerRef.current) {
        window.clearTimeout(loadAutoRetryTimerRef.current);
        loadAutoRetryTimerRef.current = null;
      }
      if (loadCheckpointRef.current) {
        loadCheckpointRef.current.aborted = true;
        loadCheckpointRef.current = null;
      }
      if (loadAbortRef.current) {
        loadAbortRef.current.abort();
        loadAbortRef.current = null;
      }

      writeQueueRef.current?.invalidate();
      writeQueueRef.current = null;
      cloudLoadingRef.current = false;
      setCloudLoading(false);
      setPlayerLoadingState(createInitialPlayerLoadingState(isOnlineRef.current));
      kickedRef.current = false;
      setKicked(false);
      walletRevRef.current = 0;
      expectedWalletRevRef.current = null;
      firstDirtyAtRef.current = null;
      cloudScheduledFireAtRef.current = null;
      mutationSeqRef.current = 0;
      lastSyncedAtRef.current = 0;
      lastPubMetricsAtRef.current = 0;
      lastPubMetricsHashRef.current = '';
      lastSavedSaveHashRef.current = '';
      cloudSyncBusyRef.current = false;
      cloudDirtyRef.current = false;
      pendingDirtyRef.current = false;
      syncRetryCountRef.current = 0;
      conflictRetryCountRef.current = 0;
      cloudSyncPermDeniedRef.current = false;
      cloudSyncQuotaPausedRef.current = false;
      quotaPausedAtRef.current = 0;
      permWarnShownRef.current = false;
      syncErrorRef.current = { active: false, label: '' };
      completedTradesRef.current = 0;
      settlingTradesRef.current = false;
      lastSettledTradeCheckRef.current = 0;
      serverTimeVerifiedRef.current = false;
      setServerTimeVerified(false);
      wakeOfflineBusyRef.current = false;
      serverOffsetMsRef.current = 0;
      lastHeartbeatSuccessAtRef.current = 0;
      lastHeartbeatAttemptAtRef.current = 0;
      lastTickAtRef.current = 0;
      ownLastSeenMsRef.current = 0;
      leaderboardRawRef.current = [];
      projBusyRef.current.clear();
      projPayBusyRef.current.clear();
      projClaimedLocalRef.current.clear();
      projCreatingRef.current = false;
      justCreatedProjIdsRef.current.clear();
      projStartedLocalAtRef.current = {};
      projLiveRef.current = {};
      projLastSyncRef.current = {};
      projPrevTickMsRef.current = {};
      markingNotifIdsRef.current.clear();
      markDmInflightRef.current.clear();
      seenNotifIdsRef.current.clear();
      notifsInitializedRef.current = false;
      socialToastTimersRef.current.forEach((tId) => window.clearTimeout(tId));
      socialToastTimersRef.current.clear();
      for (const tid of toastTimersRef.current) window.clearTimeout(tid);
      toastTimersRef.current.clear();
      for (const tid of floatTimersRef.current) window.clearTimeout(tid);
      floatTimersRef.current.clear();
      cosmeticBuyBusyRef.current = false;
      rankBuyBusyRef.current = false;
      rewardClaimBusyRef.current.clear();
      adClaimBusyRef.current.clear();
      lastStreakCheckKeyRef.current = '';
      streakCheckInFlightKeyRef.current = '';
      subBuyBusyRef.current = false;
      queueSubBuyBusyRef.current = false;
      lastExpiredSubKeyRef.current = '';
      lastExpiredTrialKeyRef.current = '';
      cloudReadyRef.current = false;
      needsOnboardingRef.current = false;

      clearInMemoryAvatarCache();
      clearErrorLog();
      setDismissedErrorId(null);
      setErrorLogOpen(false);
      serverBuddyCoinsRef.current = 0;
      lastBuddyCoinSyncKeyRef.current = '';
      setIsBuddyAdmin(false);
      setBuddyCoinAdminOpen(false);
      setUnlockModal(null);
      setClaimedCanonicalKeys([]);
      setPermanentClaimHistory([]);
      setClaimingRewardId(null);
      setPreviewLoadout({});
      setSelectedBuildingId(null);
      setFocusRequest(null);
      setLandmarkFocusRequest(null);
      setAuthMsg('');
      setTab('home');
      setGovtSubTab('infra');
      setPlayersSubTab('lb');
      setGiftsSubTab('in');
      setShopSubTab('rank');
      setToasts([]);
      setFloats([]);

      setServerOffsetMs(0);
      setCloudReady(false);
      setNeedsOnboarding(false);
      setPubProfile(null);
      setTrades([]);
      setNotifications([]);
      setProjects([]);
      setLeaderboard([]);
      setLbLoaded(false);
      setSentToday(0);
      setLiveProjectProgress({});
      setFriendships([]);
      setFriendRequests([]);
      setBlockedUids([]);
      setBlockedProfiles({});
      setBuddyStreaks([]);
      setDmThreads([]);
      setPeerProfiles({});
      fetchedPeerUidsRef.current.clear();
      setDmMessages([]);
      setOlderDmMessages([]);
      setDmHasMoreOlder(false);
      setDmLoadingOlder(false);
      dmOldestCursorRef.current = null;
      setDmRecipient(null);
      setSocialToasts([]);
      setDialog(null);
      setGiftModal(null);
      setProfileView(null);
      setOwnAvatarUrl(undefined);
      setAvatarModalOpen(false);
      setNotifsOpen(false);
      setSettingsOpen(false);
      setAiRestriction(null);
      setEconomyRestriction(null);
      economyRestrictionRef.current = null;
      const resetNow = Date.now();
      const resetPerf = typeof performance !== 'undefined' ? performance.now() : null;
      sessionSyncCtrlRef.current.resetForSession(nextUid, authSeqRef.current, resetNow);
      clockAnchorRef.current = createClockAnchorSnapshot(resetNow, resetPerf, 0);
      lastActivityRef.current = resetNow;
      inactivityCtrlRef.current?.resetForSession(resetNow);
      refreshCloudStatus();

      if (nextUid === null) {
        const offlineState = readAccountSave(null) || freshState();
        stateRef.current = offlineState;
        setState(offlineState);
      } else {
        const clean = freshState();
        stateRef.current = clean;
        setState(clean);
      }
    },
    [refreshCloudStatus],
  );

  const loadCloudSession = useCallback(
    async (u: User, seq: number, opts?: { preserveCheckpoint?: boolean }) => {
      if (!isSessionStillValid(uidRef.current, u.uid, authSeqRef.current, seq)) return;
      if (loadAutoRetryTimerRef.current) {
        window.clearTimeout(loadAutoRetryTimerRef.current);
        loadAutoRetryTimerRef.current = null;
      }
      if (loadAbortRef.current) {
        loadAbortRef.current.abort();
      }
      const abortCtrl = new AbortController();
      loadAbortRef.current = abortCtrl;

      const canReuseCheckpoint =
        Boolean(opts?.preserveCheckpoint) &&
        loadCheckpointRef.current &&
        loadCheckpointRef.current.uid === u.uid &&
        loadCheckpointRef.current.seq === seq &&
        !loadCheckpointRef.current.aborted;

      const checkpoint = canReuseCheckpoint
        ? loadCheckpointRef.current!
        : createPlayerLoadCheckpoint(u.uid, seq);
      loadCheckpointRef.current = checkpoint;

      cloudLoadingRef.current = true;
      setCloudLoading(true);
      cloudSyncPermDeniedRef.current = false;
      cloudSyncQuotaPausedRef.current = false;
      quotaPausedAtRef.current = 0;
      permWarnShownRef.current = false;
      syncRetryCountRef.current = 0;
      syncErrorRef.current = { active: false, label: '' };
      setGateOpen(false);
      setAuthMsg('');
      refreshCloudStatus();

      let latestEcoRestrictedFromProfile = false;
      let latestAvatarHandled = false;

      const outcome = await runIndependentPlayerLoad({
        uid: u.uid,
        seq,
        playerLabel: u.email || u.displayName || undefined,
        checkpoint,
        signal: abortCtrl.signal,
        isStillValid: () => isSessionStillValid(uidRef.current, u.uid, authSeqRef.current, seq),
        isOnline: () =>
          typeof navigator === 'undefined' ? isOnlineRef.current : navigator.onLine !== false,
        onProgress: (snap) => {
          setPlayerLoadingState(snap);
        },
        handlers: {
          version: async () => {
            if (pwaMandatoryRef.current) {
              return { kind: 'update_required' };
            }
            if (pwaVerifyVersionRef.current) {
              const res = await pwaVerifyVersionRef.current(true);
              if (res.outdated || pwaMandatoryRef.current) {
                return { kind: 'update_required' };
              }
              if (!res.verified) {
                throw makeLoadingStepError(
                  res.errorCode || 'UPDATE_CHECK_FAILED',
                  res.message || 'Unable to verify server game version.',
                  { isUpdateError: true, showReturnToLogin: false },
                );
              }
            }
            return { kind: 'continue', data: { versionVerified: true } };
          },

          config: async () => {
            if (
              !isFirebaseConfigured ||
              !db ||
              !auth ||
              !FIREBASE_CONFIG.apiKey ||
              !FIREBASE_CONFIG.projectId ||
              COUNTRIES.length === 0 ||
              BUILDINGS.length === 0 ||
              RANKS.length === 0
            ) {
              throw makeLoadingStepError(
                'CONFIG_INVALID',
                'Required Firebase or game economy configuration is missing or invalid.',
                { retryable: true, showReturnToLogin: false },
              );
            }
            return { kind: 'continue', data: { ok: true } };
          },

          auth: async () => {
            if (!u.uid || u.uid !== uidRef.current) {
              throw makeLoadingStepError(
                'AUTH_SESSION_MISMATCH',
                'Signed-in account changed during verification.',
                { retryable: false, showReturnToLogin: true },
              );
            }
            const forceRefresh = checkpoint.steps.some((s) => s.retryCount > 0);
            const token = await u.getIdToken(forceRefresh);
            if (!token) {
              throw makeLoadingStepError(
                'AUTH_VERIFICATION_FAILED',
                'Firebase returned an empty authentication token.',
                { retryable: true, showReturnToLogin: true },
              );
            }
            return { kind: 'continue', data: { uid: u.uid } };
          },

          session: async () => {
            if (!db) {
              throw makeLoadingStepError('CONFIG_INVALID', 'Firestore client is unavailable.', {
                retryable: false,
                showReturnToLogin: false,
              });
            }
            const sessionRef = doc(db, 'players', u.uid, 'private', 'session');
            await setDoc(sessionRef, {
              sid: sidRef.current,
              t: serverTimestamp(),
            });
            if (!isSessionStillValid(uidRef.current, u.uid, authSeqRef.current, seq)) {
              throw makeLoadingStepError('SESSION_ABORTED', 'Session cancelled.', {
                retryable: false,
              });
            }
            let sesSnap = await getDocFromServer(sessionRef);
            if (!sesSnap.exists() || !timestampToMs(sesSnap.data()?.t)) {
              sesSnap = await getDocFromServer(sessionRef);
            }
            if (sesSnap.exists()) {
              const srvMs = timestampToMs(sesSnap.data()?.t);
              if (srvMs > 0) updateServerOffset(srvMs);
            }
            return { kind: 'continue', data: { calibrated: true } };
          },

          profile: async () => {
            if (!db) {
              throw makeLoadingStepError('CONFIG_INVALID', 'Firestore client is unavailable.');
            }
            const pRef = doc(db, 'players', u.uid);
            const pSnap = await getDocFromServer(pRef);
            if (!isSessionStillValid(uidRef.current, u.uid, authSeqRef.current, seq)) {
              throw makeLoadingStepError('SESSION_ABORTED', 'Session cancelled.', {
                retryable: false,
              });
            }

            if (!pSnap.exists()) {
              const clean = freshState();
              stateRef.current = clean;
              setState(clean);
              needsOnboardingRef.current = true;
              cloudReadyRef.current = false;
              cloudLoadingRef.current = false;
              setCloudLoading(false);
              setNeedsOnboarding(true);
              setCloudReady(false);
              authResolvedRef.current = true;
              setAuthResolved(true);
              refreshCloudStatus();
              return { kind: 'onboarding', data: { exists: false } };
            }

            const pData = pSnap.data() as Omit<PlayerProfile, 'id'>;
            setPubProfile({ ...pData, id: u.uid, seen: timestampToMs(pData.lastSeen) });
            completedTradesRef.current = pData.stats?.completedTrades || 0;

            // Optional 30-min AI ad restriction check (non-fatal if doc absent or network transient)
            try {
              const restRef = doc(db, 'players', u.uid, 'private', 'aiAdRestriction');
              const restSnap = await getDocFromServer(restRef).catch(() => null);
              if (isSessionStillValid(uidRef.current, u.uid, authSeqRef.current, seq) && restSnap?.exists()) {
                const rd = restSnap.data();
                const untilMs = Number(rd.restrictedUntilMs || 0);
                const curSrvMs = Date.now() + serverOffsetMsRef.current;
                if (rd.active === true && untilMs > curSrvMs) {
                  setAiRestriction({
                    restricted: true,
                    reason: String(
                      rd.reason || 'Repeated invalid or automated ad verification attempts detected.',
                    ),
                    restrictedAtMs: Number(rd.restrictedAtMs || 0),
                    restrictedUntilMs: untilMs,
                    remainingMs: untilMs - curSrvMs,
                    strikeCount: Number(rd.strikeCount || 0),
                    ...(typeof rd.appealSubmittedAtMs === 'number'
                      ? { appealSubmittedAtMs: rd.appealSubmittedAtMs }
                      : {}),
                    ...(typeof rd.appealMessage === 'string'
                      ? { appealMessage: rd.appealMessage }
                      : {}),
                  });
                } else {
                  setAiRestriction(null);
                }
              }
            } catch {
              // Non-fatal optional restriction check
            }

            if (!latestAvatarHandled) {
              latestAvatarHandled = true;
              const nextUrl = typeof pData.avatarUrl === 'string' ? pData.avatarUrl.trim() : '';
              const nextVer =
                typeof pData.avatarVer === 'number' && Number.isFinite(pData.avatarVer)
                  ? pData.avatarVer
                  : 0;
              syncPlayerAvatarMeta(u.uid, nextUrl, nextVer);
              if (nextVer > 0 || nextUrl) {
                void loadPlayerAvatar(u.uid, nextUrl, {
                  authoritative: true,
                  avatarVer: nextVer,
                }).then((loadedUrl) => {
                  if (isSessionStillValid(uidRef.current, u.uid, authSeqRef.current, seq)) {
                    setOwnAvatarUrl(loadedUrl);
                  }
                });
              } else {
                invalidatePlayerAvatar(u.uid, true);
                setOwnAvatarUrl(null);
              }
            }

            return { kind: 'continue', data: pData };
          },

          wallet: async () => {
            if (!db) {
              throw makeLoadingStepError('CONFIG_INVALID', 'Firestore client is unavailable.');
            }
            const wRef = doc(db, 'players', u.uid, 'private', 'wallet');
            const wSnap = await getDocFromServer(wRef);
            return {
              kind: 'continue',
              data: wSnap.exists() ? { exists: true, data: wSnap.data() } : { exists: false, data: null },
            };
          },

          save: async ({ completedData }) => {
            if (!db) {
              throw makeLoadingStepError('CONFIG_INVALID', 'Firestore client is unavailable.');
            }
            const sRef = doc(db, 'saves', u.uid);
            const ecoSesRef = doc(db, 'players', u.uid, 'private', 'economySession');
            const [sSnap, ecoSesSnap] = await Promise.all([
              getDocFromServer(sRef),
              getDocFromServer(ecoSesRef).catch(() => null),
            ]);
            if (!isSessionStillValid(uidRef.current, u.uid, authSeqRef.current, seq)) {
              throw makeLoadingStepError('SESSION_ABORTED', 'Session cancelled.', {
                retryable: false,
              });
            }

            const pData = completedData.profile as Omit<PlayerProfile, 'id'>;
            const walletResult = completedData.wallet as {
              exists: boolean;
              data: Record<string, unknown> | null;
            };
            const cloudSaveRaw = sSnap.exists()
              ? (sSnap.data()?.save as Partial<GameState> | undefined)
              : null;
            const srvNowInitial = Date.now() + serverOffsetMsRef.current;
            const cloudLoaded = buildInitialCloudState(
              cloudSaveRaw,
              pData.countryCode || 'PK',
              pData.countryName || 'Pakistan',
              srvNowInitial,
            );

            // Firebase may have been unavailable or quota-paused during the previous
            // session. Check only this signed-in UID's own browser checkpoint before
            // replacing it with an older cloud snapshot. The wallet is still replaced
            // below with authoritative server balances before the state is committed.
            const localSaveRaw = readAccountSave(u.uid);
            const localSavedAt = readAccountSaveTimestamp(u.uid);
            const localSaveForTimestamp = localSavedAt ? { t: localSavedAt } : localSaveRaw;
            const localLoaded = localSaveRaw
              ? buildInitialCloudState(
                  localSaveRaw,
                  pData.countryCode || 'PK',
                  pData.countryName || 'Pakistan',
                  srvNowInitial,
                )
              : null;
            const localDiffersFromCloud = Boolean(
              localLoaded &&
                buildMeaningfulSaveFingerprint(localLoaded, srvNowInitial) !==
                  buildMeaningfulSaveFingerprint(cloudLoaded, srvNowInitial),
            );
            const recoverLocalCheckpoint = Boolean(
              localLoaded &&
                localDiffersFromCloud &&
                isLocalSaveNewerThanCloud(
                  localSaveForTimestamp,
                  cloudSaveRaw,
                  Date.now(),
                  srvNowInitial,
                ),
            );
            let loaded = recoverLocalCheckpoint ? localLoaded! : cloudLoaded;
            if (recoverLocalCheckpoint) {
              // Keep this dirty so the recovered local checkpoint is written back to
              // Firestore after the rest of the session has loaded successfully.
              pendingDirtyRef.current = true;
            }
            if (ecoSesSnap?.exists()) {
              const ecoSesData = ecoSesSnap.data() as {
                activeThemeTrial?: ThemeTrialState | null;
                themeTrialManaged?: boolean;
              };
              const trialSynced = mergeAuthoritativeThemeTrialState(
                loaded,
                ecoSesData.activeThemeTrial ?? null,
                Boolean(ecoSesData.themeTrialManaged),
                srvNowInitial,
              );
              loaded = trialSynced.next;
              if (trialSynced.changed) {
                pendingDirtyRef.current = true;
              }
            }

            if (walletResult?.exists && walletResult.data) {
              const w = walletResult.data;
              const rawRev = Number(w.rev);
              walletRevRef.current = Number.isFinite(rawRev) ? Math.max(0, Math.floor(rawRev)) : 0;
              loaded.cash = capValue(w.cash as number, 1e13);
              loaded.gems = capValue(w.gems as number, 1e9);
              loaded.buddyCoins =
                w.buddyCoins !== undefined
                  ? capBuddyCoins(w.buddyCoins as number)
                  : capBuddyCoins(loaded.buddyCoins);
              serverBuddyCoinsRef.current = loaded.buddyCoins;
              loaded.stk = cleanStickersMap(w.stk as Record<string, number> | undefined);
            } else {
              loaded.buddyCoins = capBuddyCoins(loaded.buddyCoins);
              serverBuddyCoinsRef.current = loaded.buddyCoins;
              walletRevRef.current = 0;
              pendingDirtyRef.current = true;
            }
            if (!sSnap.exists()) {
              pendingDirtyRef.current = true;
            }

            if (latestEcoRestrictedFromProfile) {
              const nowForClaim = Date.now() + serverOffsetMsRef.current;
              loaded.offClaimT = Math.max(loaded.offClaimT || 0, nowForClaim);
            }

            const srvNow = Date.now() + serverOffsetMsRef.current;
            if (!pendingDirtyRef.current) {
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(loaded, srvNow);
            }
            lastPubMetricsAtRef.current = Date.now();
            lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
              loaded,
              pData.stats,
              completedTradesRef.current,
              srvNow,
            );

            stateRef.current = loaded;
            setState(loaded);
            needsOnboardingRef.current = false;
            cloudReadyRef.current = true;
            cloudLoadingRef.current = false;
            setCloudLoading(false);
            setNeedsOnboarding(false);
            setCloudReady(true);
            setAuthResolved(true);
            authResolvedRef.current = true;
            setInactivityNotice(null);
            const sessionStartMs = Date.now();
            const sessionStartPerf = typeof performance !== 'undefined' ? performance.now() : null;
            sessionSyncCtrlRef.current.resetForSession(u.uid, seq, sessionStartMs);
            clockAnchorRef.current = createClockAnchorSnapshot(
              sessionStartMs,
              sessionStartPerf,
              serverOffsetMsRef.current,
            );
            lastActivityRef.current = sessionStartMs;
            inactivityCtrlRef.current?.resetForSession(sessionStartMs);
            writeAccountSave(u.uid, loaded);
            lastTickAtRef.current = sessionStartMs;
            refreshCloudStatus();

            return { kind: 'continue', data: { entered: true } };
          },
        },
      });

      if (!isSessionStillValid(uidRef.current, u.uid, authSeqRef.current, seq)) return;
      if (loadAbortRef.current === abortCtrl) {
        loadAbortRef.current = null;
      }

      if (outcome.status === 'ready') {
        loadCheckpointRef.current = null;
        cloudLoadingRef.current = false;
        setCloudLoading(false);
        // Non-blocking background tasks after the player enters the game
        if (pendingDirtyRef.current) {
          void performCloudSync(true);
        }
        void refreshPermanentClaimHistory(u.uid, seq);
        if (isOnlineRef.current) {
          void fetchEconomyRestrictionStatusOnline()
            .then((ecoStatus) => {
              if (!isSessionStillValid(uidRef.current, u.uid, authSeqRef.current, seq)) return;
              if (ecoStatus?.usedServer && !ecoStatus.rejected) {
                if (typeof ecoStatus.serverNowMs === 'number' && ecoStatus.serverNowMs > 0) {
                  updateServerOffset(ecoStatus.serverNowMs);
                }
                if (ecoStatus.restriction) {
                  applyEconomyRestrictionFromServer(ecoStatus.restriction);
                }
                if (ecoStatus.themeTrialManaged || ecoStatus.activeThemeTrial !== undefined) {
                  reconcileServerThemeTrialFromSnapshot(
                    ecoStatus.activeThemeTrial ?? null,
                    ecoStatus.themeTrialManaged,
                    ecoStatus.serverNowMs,
                  );
                }
              }
            })
            .catch(() => null);
        }
        return;
      }

      if (outcome.status === 'needs_onboarding') {
        loadCheckpointRef.current = null;
        cloudLoadingRef.current = false;
        setCloudLoading(false);
        return;
      }

      if (outcome.status === 'aborted') {
        cloudLoadingRef.current = false;
        setCloudLoading(false);
        return;
      }

      // Failed essential loading step or mandatory update block: keep player on LoadingScreen / Update screen
      cloudLoadingRef.current = false;
      setCloudLoading(false);
      cloudReadyRef.current = false;
      setCloudReady(false);
      authResolvedRef.current = true;
      setAuthResolved(true);
      setPlayerLoadingState(outcome.state);

      if (outcome.status === 'error' && outcome.state.error) {
        const errInfo = outcome.state.error;
        if (errInfo.isOffline) {
          isOnlineRef.current = false;
          syncErrorRef.current = { active: false, label: '' };
        } else {
          syncErrorRef.current = { active: true, label: errInfo.title };
        }
        recordAppError({
          source: errInfo.stepId === 'auth' ? 'auth' : 'firestore',
          code: errInfo.code,
          message: `${errInfo.failedOperation}: ${errInfo.explanation}`,
        });
        refreshCloudStatus();

        // Controlled bounded auto-retry ONLY on transient non-offline errors while online
        if (
          errInfo.autoRetryable &&
          !errInfo.isOffline &&
          checkpoint.autoRetryCount < MAX_AUTO_RETRIES &&
          isOnlineRef.current
        ) {
          checkpoint.autoRetryCount += 1;
          const delayMs = 1500 * checkpoint.autoRetryCount;
          loadAutoRetryTimerRef.current = window.setTimeout(() => {
            loadAutoRetryTimerRef.current = null;
            if (
              userRef.current &&
              !cloudReadyRef.current &&
              !needsOnboardingRef.current &&
              !cloudLoadingRef.current &&
              isSessionStillValid(uidRef.current, u.uid, authSeqRef.current, seq)
            ) {
              void loadCloudSession(userRef.current, seq, { preserveCheckpoint: true });
            }
          }, delayMs);
        }
      }
    },
    [
      applyEconomyRestrictionFromServer,
      mergeAuthoritativeThemeTrialState,
      performCloudSync,
      reconcileServerThemeTrialFromSnapshot,
      refreshCloudStatus,
      refreshPermanentClaimHistory,
      updateServerOffset,
    ],
  );

  const handleRetryLoadingStep = useCallback(async () => {
    const activeUser = userRef.current;
    if (!activeUser || cloudLoadingRef.current) return;
    if (loadCheckpointRef.current) {
      loadCheckpointRef.current.autoRetryCount = 0;
    }
    // If previous failure involved permission or auth, refresh token cleanly before retrying failed step
    const prevErr = playerLoadingState.error;
    if (
      prevErr &&
      (prevErr.code === 'PERMISSION_DENIED' || prevErr.code.startsWith('AUTH_'))
    ) {
      await activeUser.getIdToken(true).catch(() => null);
    }
    void loadCloudSession(activeUser, authSeqRef.current, { preserveCheckpoint: true });
  }, [loadCloudSession, playerLoadingState.error]);

  const rollbackOptimisticMutation = useCallback(
    (
      preState: GameState,
      expectedUid: string,
      errorMessage: string,
      onRollbackExtra?: (restored: GameState) => void,
    ) => {
      stateRef.current = preState;
      saveLocal(preState, expectedUid);
      onRollbackExtra?.(preState);
      setState(preState);
      pendingDirtyRef.current = false;
      refreshCloudStatus();
      addToast(errorMessage);
      if (userRef.current) {
        void loadCloudSession(userRef.current, authSeqRef.current);
      }
    },
    [addToast, loadCloudSession, refreshCloudStatus, saveLocal],
  );

  // Automatically recover cloud sync, heartbeat, and presence listeners on connectivity or tab resume
  useEffect(() => {
    const onOffline = () => {
      isOnlineRef.current = false;
      if (syncRetryTimerRef.current) {
        window.clearTimeout(syncRetryTimerRef.current);
        syncRetryTimerRef.current = null;
      }
      if (cloudRetryTailTimerRef.current) {
        window.clearTimeout(cloudRetryTailTimerRef.current);
        cloudRetryTailTimerRef.current = null;
      }
      if (loadAutoRetryTimerRef.current) {
        window.clearTimeout(loadAutoRetryTimerRef.current);
        loadAutoRetryTimerRef.current = null;
      }
      setPlayerLoadingState((prev) =>
        prev.phase === 'ready'
          ? prev
          : {
              ...prev,
              isOnline: false,
              syncStatus: 'Connection offline — waiting for network…',
            },
      );
      refreshCloudStatus();
    };
    const onOnline = () => {
      isOnlineRef.current = true;
      syncRetryCountRef.current = 0;
      syncErrorRef.current = { active: false, label: '' };
      setPlayerLoadingState((prev) => ({
        ...prev,
        isOnline: true,
      }));
      if (
        userRef.current &&
        !cloudReadyRef.current &&
        !needsOnboardingRef.current &&
        !cloudLoadingRef.current &&
        !kickedRef.current &&
        !gateOpenRef.current
      ) {
        if (loadCheckpointRef.current) {
          loadCheckpointRef.current.autoRetryCount = 0;
        }
        refreshCloudStatus();
        void loadCloudSession(userRef.current, authSeqRef.current, { preserveCheckpoint: true });
        return;
      }
      if (
        uidRef.current &&
        cloudReadyRef.current &&
        !kickedRef.current &&
        !needsOnboardingRef.current &&
        !cloudSyncPermDeniedRef.current
      ) {
        if (cloudSyncQuotaPausedRef.current && Date.now() - quotaPausedAtRef.current >= 60_000) {
          cloudSyncQuotaPausedRef.current = false;
        }
        const reconnectUid = uidRef.current;
        const reconnectSeq = authSeqRef.current;
        const reconnectNow = Date.now();
        sessionSyncCtrlRef.current.resetPendingDeltaOnTransition(reconnectNow, true);
        refreshCloudStatus();
        if ((pendingDirtyRef.current || cloudDirtyRef.current) && !cloudSyncQuotaPausedRef.current) {
          void performCloudSync(false);
        } else if (!cloudSyncQuotaPausedRef.current) {
          void triggerHeartbeat();
        }
        if (typeof document === 'undefined' || !document.hidden) {
          void sessionSyncCtrlRef.current
            .enqueueSerialized(reconnectUid, reconnectSeq, async () => {
              if (!isSessionStillValid(uidRef.current, reconnectUid, authSeqRef.current, reconnectSeq)) {
                return null;
              }
              return syncEconomySessionTickOnline({
                sid: sidRef.current,
                documentHidden: Boolean(document?.hidden),
                clientActiveDeltaSec: 0,
                clientTaxPool: stateRef.current.taxPool,
                tickSeq: sessionSyncCtrlRef.current.nextTickSeq(),
                syncReason: 'network_reconnect',
                ...(serverTimeVerifiedRef.current
                  ? { clientNowMs: Date.now() + serverOffsetMsRef.current }
                  : {}),
              });
            })
            .then((tickRes) => {
              if (!tickRes) return;
              if (tickRes.serverNowMs) updateServerOffset(tickRes.serverNowMs);
              if (tickRes.restriction) applyEconomyRestrictionFromServer(tickRes.restriction);
            })
            .catch(() => null);
        }
      } else {
        refreshCloudStatus();
      }
    };
    document.body.classList.toggle('doc-hidden', document.visibilityState === 'hidden');
    const flushStateOnBackground = () => {
      saveLocal(stateRef.current, uidRef.current);
      if (
        isOnlineRef.current &&
        uidRef.current &&
        cloudReadyRef.current &&
        !kickedRef.current &&
        !needsOnboardingRef.current &&
        !cloudSyncPermDeniedRef.current &&
        !cloudSyncQuotaPausedRef.current &&
        (pendingDirtyRef.current ||
          cloudDirtyRef.current ||
          Date.now() - lastSyncedAtRef.current >= 15_000)
      ) {
        pendingDirtyRef.current = true;
        void performCloudSync(false);
      }
    };
    const onVisChange = () => {
      document.body.classList.toggle('doc-hidden', document.visibilityState === 'hidden');
      const nowVis = Date.now();
      const visUid = uidRef.current;
      const visSeq = authSeqRef.current;
      if (document.visibilityState === 'hidden') {
        sessionSyncCtrlRef.current.resetPendingDeltaOnTransition(nowVis, true);
        lastTickAtRef.current = 0;
        flushStateOnBackground();
        if (
          isOnlineRef.current &&
          visUid &&
          cloudReadyRef.current &&
          !kickedRef.current &&
          !needsOnboardingRef.current
        ) {
          void sessionSyncCtrlRef.current
            .enqueueSerialized(visUid, visSeq, async () => {
              if (!isSessionStillValid(uidRef.current, visUid, authSeqRef.current, visSeq)) {
                return null;
              }
              return syncEconomySessionTickOnline({
                sid: sidRef.current,
                documentHidden: true,
                clientActiveDeltaSec: 0,
                clientTaxPool: stateRef.current.taxPool,
                tickSeq: sessionSyncCtrlRef.current.nextTickSeq(),
                syncReason: 'visibility_hidden',
                ...(serverTimeVerifiedRef.current
                  ? { clientNowMs: Date.now() + serverOffsetMsRef.current }
                  : {}),
              });
            })
            .then((tickRes) => {
              if (tickRes?.serverNowMs) updateServerOffset(tickRes.serverNowMs);
            })
            .catch(() => null);
        }
      } else if (
        document.visibilityState === 'visible' &&
        visUid &&
        cloudReadyRef.current &&
        !kickedRef.current &&
        !needsOnboardingRef.current
      ) {
        sessionSyncCtrlRef.current.resetPendingDeltaOnTransition(nowVis, true);
        lastTickAtRef.current = nowVis;
        if (pendingDirtyRef.current && isOnlineRef.current && !cloudSyncQuotaPausedRef.current) {
          void performCloudSync(false);
        } else if (
          isHeartbeatDue(lastHeartbeatSuccessAtRef.current, lastHeartbeatAttemptAtRef.current, nowVis, 60_000, 15_000)
        ) {
          void triggerHeartbeat();
        }
        if (isOnlineRef.current) {
          void sessionSyncCtrlRef.current
            .enqueueSerialized(visUid, visSeq, async () => {
              if (!isSessionStillValid(uidRef.current, visUid, authSeqRef.current, visSeq)) {
                return null;
              }
              return syncEconomySessionTickOnline({
                sid: sidRef.current,
                documentHidden: false,
                clientActiveDeltaSec: 0,
                clientTaxPool: stateRef.current.taxPool,
                tickSeq: sessionSyncCtrlRef.current.nextTickSeq(),
                syncReason: 'visibility_visible',
                ...(serverTimeVerifiedRef.current
                  ? { clientNowMs: Date.now() + serverOffsetMsRef.current }
                  : {}),
              });
            })
            .then((tickRes) => {
              if (!tickRes) return;
              if (tickRes.serverNowMs) updateServerOffset(tickRes.serverNowMs);
              if (tickRes.restriction) {
                applyEconomyRestrictionFromServer(tickRes.restriction);
              }
            })
            .catch(() => null);
        }
      }
    };
    const onPageHide = () => {
      sessionSyncCtrlRef.current.resetPendingDeltaOnTransition(Date.now(), true);
      lastTickAtRef.current = 0;
      flushStateOnBackground();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      document.body.classList.remove('doc-hidden');
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [loadCloudSession, performCloudSync, refreshCloudStatus, saveLocal, triggerHeartbeat, updateServerOffset]);

  // Firebase bootstrap & auth listener
  useEffect(() => {
    if (!HAS_FIREBASE_AUTH || !auth || !db) {
      authResolvedRef.current = true;
      setAuthResolved(true);
      return;
    }
    void getRedirectResult(auth).catch((err) => {
      recordAppError({
        source: 'auth',
        code: extractErrorCode(err) || undefined,
        message: extractErrorMessage(err),
      });
      setAuthMsg(formatFirebaseError(err));
    });

    const unsub = onAuthStateChanged(auth, async (u) => {
      const seq = ++authSeqRef.current;
      const prevUid = prevAuthUidRef.current;
      const nextUid = u?.uid || null;
      const hadSignedInUser = typeof prevUid === 'string' && prevUid.length > 0;
      prevAuthUidRef.current = nextUid;

      uidRef.current = nextUid;
      userRef.current = u;
      setUser(u);
      setUid(nextUid);

      if (prevUid !== nextUid || !u) {
        teardownActiveListeners();
        resetSessionStateForAccountSwitch(nextUid);
      }

      if (!u) {
        if (hadSignedInUser) {
          entryCheckedKeyRef.current = 'signed-out';
          markExplicitLogout(true);
        }
        authResolvedRef.current = true;
        setAuthResolved(true);
        const params = new URLSearchParams(window.location.search);
        const shouldOpenGate = shouldOpenLoginGateAfterAuth({
          uid: null,
          autostart: params.get('autostart') === '1',
          hasOffline: hasOfflineSave(),
          explicitLogout: hasExplicitLogout(),
          hadSignedInUser,
        });
        setGateOpen(shouldOpenGate);
        if (!shouldOpenGate) {
          void loadPlayerAvatar(null).then((url) => {
            if (isSessionStillValid(uidRef.current, null, authSeqRef.current, seq)) {
              setOwnAvatarUrl(url);
            }
          });
        }
        return;
      }

      markExplicitLogout(false);
      await loadCloudSession(u, seq);
    });

    return () => unsub();
  }, [loadCloudSession, resetSessionStateForAccountSwitch, teardownActiveListeners]);

  // Run daily & offline check ONCE for offline mode only after Firebase auth is confirmed signed-out (or unconfigured)
  useEffect(() => {
    const canRunOffline = shouldRunOfflineEntryCheck({
      isFirebaseConfigured: HAS_FIREBASE_AUTH,
      authResolved,
      uid,
      gateOpen,
      completedEntryKey: entryCheckedKeyRef.current,
    });
    if (!canRunOffline) return;

    entryCheckedKeyRef.current = 'offline';
    const checkedRes = computeDailyAndOfflineChecks(stateRef.current, 0, Date.now() + serverOffsetMsRef.current);
    stateRef.current = checkedRes.state;
    setState(checkedRes.state);
    saveLocal(checkedRes.state, null);
    if (checkedRes.promoBannerText) addToast(checkedRes.promoBannerText);
    const entryDlg = buildEntryDialog(checkedRes);
    if (entryDlg) setDialog(entryDlg);
  }, [authResolved, gateOpen, uid, buildEntryDialog, saveLocal, addToast]);

  // Two minutes of inactivity saves progress, pauses gameplay, and asks for a short resume code.
  // The player is NEVER signed out by this inactivity flow.
  useEffect(() => {
    const ctrl = new InactivityController({
      timeoutMs: INACTIVITY_TIMEOUT_MS,
      isEnabled: () =>
        Boolean(
          uidRef.current &&
            HAS_FIREBASE_AUTH &&
            auth &&
            !gateOpenRef.current &&
            !needsOnboardingRef.current &&
            !kickedRef.current &&
            !otherTabLockedRef.current &&
            !signingOutRef.current &&
            !authBusyRef.current,
        ),
      saveDurably: async () => {
        const curUid = uidRef.current;
        if (!curUid) return { ok: false, error: 'No signed-in session to save.' };
        if ((typeof navigator !== 'undefined' && navigator.onLine === false) || !isOnlineRef.current) {
          saveLocal(stateRef.current, curUid);
          return {
            ok: false,
            error: 'You are offline. Your progress was saved locally; cloud sync will retry when connection returns.',
          };
        }
        saveLocal(stateRef.current, curUid);
        let saveTimeout: number | null = null;
        const synced = await Promise.race([
          performCloudSync(true),
          new Promise<boolean>((resolve) => {
            saveTimeout = window.setTimeout(() => resolve(false), 8_000);
          }),
        ]).finally(() => {
          if (saveTimeout !== null) window.clearTimeout(saveTimeout);
        });
        if (
          !synced ||
          pendingDirtyRef.current ||
          syncErrorRef.current.active ||
          cloudSyncPermDeniedRef.current ||
          cloudSyncQuotaPausedRef.current
        ) {
          return {
            ok: false,
            error:
              syncErrorRef.current.label ||
              'Cloud save could not be confirmed. Your local progress is retained and cloud sync can retry later.',
          };
        }
        return { ok: true };
      },
      onStateChange: (snap) => {
        if (snap.phase === 'challenge_required' && !inactivityChallengeOpenRef.current) {
          inactivityChallengeOpenRef.current = true;
          setInactivityChallengeCode(generateInactivityVerificationCode());
          setInactivityChallengeInput('');
          setInactivityChallengeMessage('');
        }
        if (snap.phase === 'active') {
          inactivityChallengeOpenRef.current = false;
          setInactivityChallengeCode('');
          setInactivityChallengeInput('');
          setInactivityChallengeMessage('');
        }
        setInactivityState({ phase: snap.phase, saveError: snap.saveError });
      },
    });
    inactivityCtrlRef.current = ctrl;
    return () => {
      ctrl.dispose();
      if (inactivityCtrlRef.current === ctrl) {
        inactivityCtrlRef.current = null;
      }
    };
  }, [performCloudSync, saveLocal]);

  // Run deferred daily & offline check once server clock is calibrated if initial login read missed serverTimestamp
  useEffect(() => {
    if (!uid || !cloudReady || needsOnboarding || kicked || !serverTimeVerified) return;
    const cloudEntryKey = `cloud:${uid}`;
    if (entryCheckedKeyRef.current === cloudEntryKey) return;
    entryCheckedKeyRef.current = cloudEntryKey;
    const capturedSeq = authSeqRef.current;
    let cancelled = false;

    void (async () => {
      const prev = stateRef.current;
      const nowForClaim = Date.now() + serverOffsetMsRef.current;
      let inputForDaily: GameState = prev;
      let serverOfflineToast: string | null = null;

      if (isEconomyEarningRestricted(nowForClaim)) {
        inputForDaily = {
          ...prev,
          offClaimT: Math.max(prev.offClaimT || 0, nowForClaim),
        };
      } else if (isOnlineRef.current) {
        const offRes = await sessionSyncCtrlRef.current
          .enqueueSerialized(uid, capturedSeq, async () => {
            if (!isSessionStillValid(uidRef.current, uid, authSeqRef.current, capturedSeq)) return null;
            return claimOfflineEarningsOnline({
              sid: sidRef.current,
              clientNowMs: nowForClaim,
            });
          })
          .catch(() => null);
        if (cancelled || !isSessionStillValid(uidRef.current, uid, authSeqRef.current, capturedSeq)) return;
        sessionSyncCtrlRef.current.resetPendingDeltaOnTransition(Date.now(), false);
        if (offRes?.serverNowMs) {
          updateServerOffset(offRes.serverNowMs);
        }
        if (offRes?.code === 'ECONOMY_RESTRICTED' && offRes.restriction) {
          applyEconomyRestrictionFromServer(offRes.restriction);
          inputForDaily = {
            ...prev,
            offClaimT: Math.max(prev.offClaimT || 0, nowForClaim),
          };
        } else if (offRes?.usedServer && !offRes.rejected) {
          if (typeof offRes.walletRev === 'number') {
            walletRevRef.current = Math.max(walletRevRef.current, offRes.walletRev);
          }
          const claimNow = Date.now() + serverOffsetMsRef.current;
          inputForDaily = {
            ...prev,
            ...(typeof offRes.nextCash === 'number' ? { cash: capValue(offRes.nextCash, 1e13) } : {}),
            ...(typeof offRes.nextGems === 'number' ? { gems: capValue(offRes.nextGems, 1e9) } : {}),
            ...(typeof offRes.nextBuddyCoins === 'number'
              ? { buddyCoins: capBuddyCoins(offRes.nextBuddyCoins) }
              : {}),
            offClaimT: claimNow,
            t: claimNow,
          };
          if ((offRes.credited || 0) >= 1) {
            const durNote = offRes.wasCapped
              ? '30m max cap'
              : `${Math.max(1, Math.round((offRes.awaySec || 0) / 60))}m away`;
            serverOfflineToast = `Welcome back! +₨ ${formatNumber(offRes.credited || 0)} offline earnings (20% rate · ${durNote}).`;
          }
        }
      }

      const checkedRes = computeDailyAndOfflineChecks(
        inputForDaily,
        tradeTierRef.current,
        Date.now() + serverOffsetMsRef.current,
      );
      if (
        checkedRes.changed ||
        checkedRes.state.cash !== prev.cash ||
        checkedRes.state.lastDaily !== prev.lastDaily ||
        checkedRes.state.offClaimT !== prev.offClaimT ||
        checkedRes.state.taxPool !== prev.taxPool ||
        checkedRes.state.questDay !== prev.questDay ||
        checkedRes.state.subPromo !== prev.subPromo
      ) {
        stateRef.current = checkedRes.state;
        setState(checkedRes.state);
        saveLocal(checkedRes.state, uid);
        pendingDirtyRef.current = true;
        void performCloudSync(true);
      }
      if (serverOfflineToast) addToast(serverOfflineToast);
      if (checkedRes.promoBannerText) addToast(checkedRes.promoBannerText);
      const entryDlg = buildEntryDialog(checkedRes);
      if (entryDlg) setDialog(entryDlg);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    uid,
    cloudReady,
    needsOnboarding,
    kicked,
    serverTimeVerified,
    saveLocal,
    performCloudSync,
    addToast,
    buildEntryDialog,
    isEconomyEarningRestricted,
    applyEconomyRestrictionFromServer,
  ]);

  // Trigger initial sync after sign-in if daily/offline rewards updated local state
  useEffect(() => {
    if (uid && cloudReady && !needsOnboarding && !kicked && pendingDirtyRef.current) {
      void performCloudSync(true);
    }
  }, [uid, cloudReady, needsOnboarding, kicked, performCloudSync]);

  const handleSnapshotError = useCallback(
    (path: string, err: unknown) => {
      if (signingOutRef.current || !uidRef.current || !auth?.currentUser) return;
      const info = recordFirestoreError(err, OperationType.GET, path);
      console.error('Firestore Snapshot Error: ', JSON.stringify(info));
      const raw = err instanceof Error ? err.message : String(err || '');
      const code = (err as { code?: string })?.code || '';
      if (/permission-denied|Missing or insufficient permissions/i.test(code + raw) && !permWarnShownRef.current) {
        permWarnShownRef.current = true;
        cloudSyncPermDeniedRef.current = true;
        addToast(formatFirebaseError(err));
        refreshCloudStatus();
      }
    },
    [addToast, refreshCloudStatus],
  );

  // Realtime Firestore listeners when signed in & onboarded
  useEffect(() => {
    void listenerEpoch;
    if (!uid || !cloudReady || needsOnboarding || kicked || signingOutRef.current) return;
    const capturedUid = uid;
    const capturedSeq = authSeqRef.current;
    const unsubs: Unsubscribe[] = [];
    const queries = buildQueryHelpers();

    // 1. Session lock listener + continuous clock calibration
    unsubs.push(
      registerRealtimeUnsub(
        onSnapshot(
          doc(db, 'players', uid, 'private', 'session'),
          (snap) => {
            if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
            if (!snap.exists()) return;
            const d = snap.data();
            if (d?.sid && d.sid !== sidRef.current) {
              handleKicked();
              return;
            }
            if (!snap.metadata.hasPendingWrites && d?.t) {
              updateServerOffset(timestampToMs(d.t));
            }
          },
          (err) => handleSnapshotError(`players/${uid}/private/session`, err),
        ),
      ),
    );

    // 2. Wallet listener (authoritative balance updates from gifts, ignoring self-echoes)
    unsubs.push(
      registerRealtimeUnsub(
        onSnapshot(
          doc(db, 'players', uid, 'private', 'wallet'),
          (snap) => {
            if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
            if (!snap.exists()) return;
            const w = snap.data();
            const newRev = Number(w.rev) || 0;
            if (newRev > walletRevRef.current) {
              const incomingBuddyCoins =
                w.buddyCoins !== undefined
                  ? capBuddyCoins(w.buddyCoins)
                  : capBuddyCoins(stateRef.current.buddyCoins);
              const buddyCoinsChanged =
                Math.abs(incomingBuddyCoins - capBuddyCoins(stateRef.current.buddyCoins)) > 0.05;
              const isOwnInFlightEcho =
                !w.tradeId &&
                !buddyCoinsChanged &&
                cloudSyncBusyRef.current &&
                w.sid === sidRef.current &&
                expectedWalletRevRef.current === newRev;
              walletRevRef.current = newRev;
              if (!isOwnInFlightEcho) {
                const cash = capValue(w.cash, 1e13);
                const gems = capValue(w.gems, 1e9);
                const buddyCoins = incomingBuddyCoins;
                const stk = cleanStickersMap(w.stk);
                const next: GameState = { ...stateRef.current, cash, gems, buddyCoins, stk };
                stateRef.current = next;
                saveLocal(next);
                setState((prev) => ({ ...prev, cash, gems, buddyCoins, stk }));
                if (w.buddyCoins !== undefined) {
                  applyAuthoritativeBuddyCoins(buddyCoins);
                }
                if (db && !cosmeticBuyBusyRef.current && !cloudSyncBusyRef.current) {
                  void Promise.all([
                    getDocFromServer(doc(db, 'saves', capturedUid)).catch(() => null),
                    getDocFromServer(doc(db, 'players', capturedUid, 'private', 'economySession')).catch(() => null),
                  ]).then(([saveSnap, ecoSnap]) => {
                    if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) {
                      return;
                    }
                    if (cosmeticBuyBusyRef.current) return;
                    const srvNow = Date.now() + serverOffsetMsRef.current;
                    let base = stateRef.current;
                    let dirty = false;
                    if (saveSnap?.exists()) {
                      const rawSave = saveSnap.data()?.save as Partial<GameState> | undefined;
                      if (rawSave && typeof rawSave === 'object') {
                        const migrated = migrateState(rawSave, srvNow);
                        base = {
                          ...base,
                          cos: migrated.cos,
                          cosEq: migrated.cosEq,
                          cosHist: migrated.cosHist,
                          theme: migrated.theme,
                          themeTrial: migrated.themeTrial,
                        };
                        dirty = true;
                      }
                    }
                    if (ecoSnap?.exists()) {
                      const ecoData = ecoSnap.data() as {
                        activeThemeTrial?: ThemeTrialState | null;
                        themeTrialManaged?: boolean;
                      };
                      const syncedTrial = mergeAuthoritativeThemeTrialState(
                        base,
                        ecoData.activeThemeTrial ?? null,
                        Boolean(ecoData.themeTrialManaged),
                        srvNow,
                      );
                      base = syncedTrial.next;
                      dirty = dirty || syncedTrial.changed;
                    }
                    if (dirty) {
                      stateRef.current = base;
                      saveLocal(base, capturedUid);
                      syncLocalPubCosmetics(base);
                      setState((prev) => ({
                        ...prev,
                        cos: base.cos,
                        cosEq: base.cosEq,
                        cosHist: base.cosHist,
                        theme: base.theme,
                        themeTrial: base.themeTrial,
                      }));
                    }
                  });
                }
              }
            }
          },
          (err) => handleSnapshotError(`players/${uid}/private/wallet`, err),
        ),
      ),
    );

    // 3. Own player profile listener
    unsubs.push(
      registerRealtimeUnsub(
        onSnapshot(
          doc(db, 'players', uid),
          (snap) => {
            if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
            if (!snap.exists()) return;
            const d = snap.data({ serverTimestamps: 'estimate' }) as Omit<PlayerProfile, 'id'>;
            const seenMs = timestampToMs(d.lastSeen);
            if (!snap.metadata.hasPendingWrites && seenMs > ownLastSeenMsRef.current) {
              ownLastSeenMsRef.current = seenMs;
              if (!serverTimeVerifiedRef.current) {
                updateServerOffset(seenMs);
              }
            }
            completedTradesRef.current = d.stats?.completedTrades || 0;
            const serverBc =
              typeof d.buddyCoins === 'number' && Number.isFinite(d.buddyCoins)
                ? capBuddyCoins(d.buddyCoins)
                : serverBuddyCoinsRef.current;
            if (typeof d.buddyCoins === 'number' && Number.isFinite(d.buddyCoins)) {
              serverBuddyCoinsRef.current = serverBc;
            }
            const nextProfile: PlayerProfile = { ...d, id: snap.id, buddyCoins: serverBc, seen: seenMs };
            setPubProfile(nextProfile);
            if (!snap.metadata.hasPendingWrites) {
              const cloudUrl = typeof d.avatarUrl === 'string' ? d.avatarUrl.trim() : '';
              const cloudVer =
                typeof d.avatarVer === 'number' && Number.isFinite(d.avatarVer) ? d.avatarVer : 0;
              const prevMeta = getKnownPlayerAvatarMeta(uid);
              syncPlayerAvatarMeta(uid, cloudUrl, cloudVer);
              if (cloudVer > 0 || cloudUrl) {
                if (
                  prevMeta?.ver !== cloudVer ||
                  prevMeta?.url !== cloudUrl ||
                  getCachedPlayerAvatarSource(uid) !== 'live'
                ) {
                  void loadPlayerAvatar(uid, cloudUrl, {
                    authoritative: true,
                    avatarVer: cloudVer,
                  }).then((loaded) => {
                    if (isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) {
                      setOwnAvatarUrl(loaded);
                    }
                  });
                }
              } else {
                invalidatePlayerAvatar(uid, true);
                setOwnAvatarUrl(null);
              }
            }
          setLeaderboard((prev) => {
            if (prev.length === 0) return prev;
            const merged = mergeLeaderboardProfiles(
              prev,
              prev,
              uid,
              Date.now() + serverOffsetMsRef.current,
              { ownProfileOverride: nextProfile },
            );
            leaderboardRawRef.current = merged;
            return areLeaderboardListsEqual(prev, merged) ? prev : merged;
          });
          },
          (err) => handleSnapshotError(`players/${uid}`, err),
        ),
      ),
    );

    // 5. Gifts/trades listener + expired gift auto-settlement
    unsubs.push(
      registerRealtimeUnsub(
        onSnapshot(
          queries.tradesQuery(uid),
          (snap) => {
            if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
            const list: TradeOffer[] = snap.docs.map((d) => {
            const x = d.data({ serverTimestamps: 'estimate' });
            return {
              id: d.id,
              from: String(x.from || ''),
              to: String(x.to || ''),
              fromName: String(x.fromName || ''),
              toName: String(x.toName || ''),
              fromCountry: String(x.fromCountry || ''),
              toCountry: String(x.toCountry || ''),
              participants: Array.isArray(x.participants) ? (x.participants as string[]) : [],
              offerCash: Number(x.offerCash) || 0,
              offerGems: Number(x.offerGems) || 0,
              offerStk: (x.offerStk as Record<string, number>) || {},
              reqCash: Number(x.reqCash) || 0,
              reqGems: Number(x.reqGems) || 0,
              reqStk: (x.reqStk as Record<string, number>) || {},
              message: String(x.message || ''),
              status: (x.status as TradeOffer['status']) || 'pending',
              refunded: Boolean(x.refunded),
              createdMs: timestampToMs(x.createdAt),
              expMs: timestampToMs(x.expiresAt),
              resMs: timestampToMs(x.resolvedAt),
            };
          });
          setTrades((prev) => (areTradesEqual(prev, list) ? prev : list));
          if (!settlingTradesRef.current) {
            const capturedSettleSeq = authSeqRef.current;
            settlingTradesRef.current = true;
            void getWriteQueue(uid, capturedSettleSeq)
              .enqueue(() =>
                settleExpiredTrades(
                  list,
                  uid,
                  sidRef.current,
                  handleKicked,
                  serverOffsetMsRef.current,
                ),
              )
              .catch(() => null)
              .finally(() => {
                settlingTradesRef.current = false;
              });
          }
        },
          (err) => handleSnapshotError('trades', err),
        ),
      ),
    );

    // 6. Daily gift limit listener handled in dedicated dayKey effect below

    // 7. Notifications listener + Discord-style social popups
    unsubs.push(
      registerRealtimeUnsub(
        onSnapshot(
          queries.notifsQuery(uid),
          (snap) => {
            if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
            const items: NotificationItem[] = snap.docs.map((d) => {
            const x = d.data({ serverTimestamps: 'estimate' });
            return {
              id: d.id,
              type: (x.type as NotificationItem['type']) || 'dm',
              text: String(x.text || ''),
              tradeId: (x.tradeId as string | null) || null,
              read: Boolean(x.read),
              from: String(x.from || ''),
              fromName: x.fromName ? String(x.fromName) : undefined,
              fromCc: x.fromCc ? String(x.fromCc) : undefined,
              fromAvatarUrl: x.fromAvatarUrl ? String(x.fromAvatarUrl) : undefined,
              linkTab: x.linkTab ? (String(x.linkTab) as TabId) : undefined,
              linkSubTab: x.linkSubTab ? (String(x.linkSubTab) as PlayersSubTab) : undefined,
              linkUid: x.linkUid ? String(x.linkUid) : undefined,
              ms: timestampToMs(x.createdAt),
            };
          });

          if (!notifsInitializedRef.current) {
            notifsInitializedRef.current = true;
            for (const n of items) seenNotifIdsRef.current.add(n.id);
          } else {
            const freshSocial: SocialToastNotification[] = [];
            const suppressedDmNotifIds: string[] = [];
            for (const n of items) {
              if (seenNotifIdsRef.current.has(n.id)) continue;
              seenNotifIdsRef.current.add(n.id);
              if (n.read) continue;
              if (
                shouldSuppressIncomingDmToast({
                  type: n.type,
                  fromUid: n.from,
                  activeTab: tabRef.current,
                  playersSubTab: playersSubTabRef.current,
                  activeDmRecipientUid: dmRecipientRef.current?.uid,
                })
              ) {
                if (!markingNotifIdsRef.current.has(n.id)) {
                  suppressedDmNotifIds.push(n.id);
                }
                continue;
              }
              const liveSender =
                (n.from ? peerProfilesRef.current[n.from] : undefined) ||
                (n.from ? leaderboardRef.current.find((p) => p.id === n.from) : undefined);
              const resolvedAvatar =
                liveSender && typeof liveSender.avatarUrl === 'string'
                  ? liveSender.avatarUrl
                  : n.fromAvatarUrl;
              const resolvedName = liveSender?.username || n.fromName || 'Player';
              const title =
                n.type === 'dm'
                  ? resolvedName
                  : n.type === 'friend_request'
                    ? 'Friend Request'
                    : n.type === 'friend_accepted'
                      ? 'Friend Accepted'
                      : n.type === 'buddy_coin_reward'
                        ? 'Buddy Coin Earned!'
                        : n.type === 'streak_maintained'
                          ? 'Buddy Streak Maintained'
                          : n.type === 'streak_at_risk'
                            ? 'Buddy Streak At Risk'
                            : n.type === 'new_offer'
                              ? 'New Gift Offer'
                              : 'Update';
              freshSocial.push({
                id: n.id,
                type: n.type,
                title,
                preview: n.text,
                fromUid: n.from,
                fromName: resolvedName,
                fromCc: liveSender?.countryCode || n.fromCc,
                fromAvatarUrl: resolvedAvatar,
                ms: n.ms || Date.now(),
                unread: !n.read,
                linkSubTab: n.linkSubTab,
              });
            }
            if (suppressedDmNotifIds.length > 0) {
              for (const id of suppressedDmNotifIds) markingNotifIdsRef.current.add(id);
              void markNotificationsRead(uid, suppressedDmNotifIds)
                .catch(() => null)
                .finally(() => {
                  for (const id of suppressedDmNotifIds) markingNotifIdsRef.current.delete(id);
                });
            }
            if (freshSocial.length > 0) {
              setSocialToasts((prev) => mergeSocialToastNotifications(prev, freshSocial));
              for (const st of freshSocial) {
                const timerKey =
                  st.type === 'dm' && st.fromUid ? `dm:${st.fromUid}` : st.id;
                const existingTimer = socialToastTimersRef.current.get(timerKey);
                if (existingTimer) {
                  window.clearTimeout(existingTimer);
                }
                const durationMs = getSocialToastDurationMs(st.type);
                const timerId = window.setTimeout(() => {
                  socialToastTimersRef.current.delete(timerKey);
                  setSocialToasts((prev) =>
                    prev.filter((item) =>
                      st.type === 'dm' && st.fromUid
                        ? !(item.type === 'dm' && item.fromUid === st.fromUid)
                        : item.id !== st.id,
                    ),
                  );
                }, durationMs);
                socialToastTimersRef.current.set(timerKey, timerId);
              }
            }
          }

          setNotifications((prev) => (areNotificationsEqual(prev, items) ? prev : items));
        },
          (err) => handleSnapshotError(`players/${uid}/notifications`, err),
        ),
      ),
    );

    // 8. Gov projects listener (guard pending writes & calibrate server offset only from fresh server writes)
    unsubs.push(
      registerRealtimeUnsub(
        onSnapshot(
          queries.projectsQuery(uid),
          (snap) => {
            if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
            for (const ch of snap.docChanges()) {
            const raw = ch.doc.data();
            if (!ch.doc.metadata.hasPendingWrites) {
              if (justCreatedProjIdsRef.current.has(ch.doc.id) && raw.startedAt) {
                justCreatedProjIdsRef.current.delete(ch.doc.id);
                const startMs = timestampToMs(raw.startedAt);
                if (startMs > 0) {
                  updateServerOffset(startMs);
                  projPrevTickMsRef.current[ch.doc.id] = startMs;
                }
              } else if (ch.type === 'modified' && raw.lastTickAt) {
                const tickMs = timestampToMs(raw.lastTickAt);
                const prevTick = projPrevTickMsRef.current[ch.doc.id] || 0;
                if (tickMs > prevTick) {
                  projPrevTickMsRef.current[ch.doc.id] = tickMs;
                  updateServerOffset(tickMs);
                }
              } else if (raw.lastTickAt) {
                const tickMs = timestampToMs(raw.lastTickAt);
                if (tickMs > (projPrevTickMsRef.current[ch.doc.id] || 0)) {
                  projPrevTickMsRef.current[ch.doc.id] = tickMs;
                }
              }
            }
          }
          const nowEst = Date.now() + serverOffsetMsRef.current;
          const normalized = snap.docs.map((d) =>
            normalizeProject(
              d.id,
              d.data({ serverTimestamps: 'estimate' }) as Record<string, unknown>,
              nowEst,
              d.metadata.hasPendingWrites,
            ),
          );
          const nextLive: Record<string, number> = {};
          const activeIds = new Set<string>();
          for (const p of normalized) {
            activeIds.add(p.id);
            nextLive[p.id] = Math.max(projLiveRef.current[p.id] || 0, p.progressMs);
          }
          // Prune per-project refs for projects removed from the active snapshot window
          for (const id of Object.keys(projStartedLocalAtRef.current)) {
            if (!activeIds.has(id)) delete projStartedLocalAtRef.current[id];
          }
          for (const id of Object.keys(projLastSyncRef.current)) {
            if (!activeIds.has(id)) delete projLastSyncRef.current[id];
          }
          for (const id of Object.keys(projPrevTickMsRef.current)) {
            if (!activeIds.has(id)) delete projPrevTickMsRef.current[id];
          }
          for (const id of Array.from(projClaimedLocalRef.current)) {
            if (!activeIds.has(id)) projClaimedLocalRef.current.delete(id);
          }
          const hadPrevLive = Object.keys(projLiveRef.current).length > 0;
          projLiveRef.current = nextLive;
          setProjects(normalized);
          if (normalized.length > 0 || hadPrevLive) {
            setLiveProjectProgress(nextLive);
          }
        },
          (err) => handleSnapshotError(`players/${uid}/projects`, err),
        ),
      ),
    );

    // 9. Friendships listener
    unsubs.push(
      registerRealtimeUnsub(
        onSnapshot(
          queries.friendshipsQuery(uid),
          (snap) => {
            if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
            const list: FriendshipItem[] = snap.docs
            .map((d) => {
              const x = d.data();
              const users = Array.isArray(x.users) ? (x.users as string[]) : [];
              const friendUid = users.find((u) => u && u !== uid) || '';
              if (!friendUid) return null;
              const profiles = (x.profiles && typeof x.profiles === 'object'
                ? x.profiles
                : {}) as Record<string, { username?: string; countryCode?: string; avatarUrl?: string }>;
              const peerProf = profiles[friendUid] || {};
              return {
                pairId: String(x.pairId || d.id),
                friendUid,
                friendName: String(peerProf.username || 'Player'),
                friendCc: String(peerProf.countryCode || 'PK'),
                friendAvatarUrl: typeof peerProf.avatarUrl === 'string' && peerProf.avatarUrl ? peerProf.avatarUrl : undefined,
                createdMs: Number(x.createdMs) || timestampToMs(x.createdAt),
              } as FriendshipItem;
            })
            .filter((item): item is FriendshipItem => item !== null)
            .sort((a, b) => a.friendName.localeCompare(b.friendName));
          setFriendships(list);
        },
          (err) => handleSnapshotError('friendships', err),
        ),
      ),
    );

    // 10. Friend requests listener
    unsubs.push(
      registerRealtimeUnsub(
        onSnapshot(
          queries.friendRequestsQuery(uid),
          (snap) => {
            if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
            const list: FriendRequestItem[] = snap.docs.map((d) => {
            const x = d.data();
            return {
              id: d.id,
              fromUid: String(x.fromUid || ''),
              toUid: String(x.toUid || ''),
              fromName: String(x.fromName || 'Player'),
              fromCc: String(x.fromCc || 'PK'),
              fromAvatarUrl: typeof x.fromAvatarUrl === 'string' && x.fromAvatarUrl ? x.fromAvatarUrl : undefined,
              toName: String(x.toName || 'Player'),
              toCc: String(x.toCc || 'PK'),
              toAvatarUrl: typeof x.toAvatarUrl === 'string' && x.toAvatarUrl ? x.toAvatarUrl : undefined,
              participants: Array.isArray(x.participants) ? (x.participants as string[]) : [],
              status: (x.status as FriendRequestItem['status']) || 'pending',
              createdMs: Number(x.createdMs) || 0,
              updatedMs: Number(x.updatedMs) || 0,
            };
          });
          setFriendRequests(list.sort((a, b) => b.updatedMs - a.updatedMs));
        },
          (err) => handleSnapshotError('friendRequests', err),
        ),
      ),
    );

    // 11. Blocked players listener
    unsubs.push(
      registerRealtimeUnsub(
        onSnapshot(
          queries.blockedQuery(uid),
          (snap) => {
            if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
            const ids: string[] = [];
          const profMap: Record<string, PlayerProfile> = {};
          for (const d of snap.docs) {
            ids.push(d.id);
            const x = d.data();
            if (x.username) {
              profMap[d.id] = {
                id: d.id,
                username: String(x.username || 'Player'),
                usernameLower: String(x.username || 'player').toLowerCase(),
                countryCode: String(x.countryCode || 'PK'),
                countryName: String(x.countryName || ''),
                gdp: 0,
                cash: 0,
                gems: 0,
                level: 1,
                rank: 1,
                avatarUrl: typeof x.avatarUrl === 'string' ? x.avatarUrl : undefined,
                stats: {
                  buildings: 0,
                  completedTrades: 0,
                  tradesSent: 0,
                  tradesReceived: 0,
                  cashTraded: 0,
                  gemsTraded: 0,
                },
              };
            }
          }
          setBlockedUids(ids);
          setBlockedProfiles(profMap);
        },
          (err) => handleSnapshotError(`players/${uid}/blocked`, err),
        ),
      ),
    );

    // 12. Buddy streaks listener
    unsubs.push(
      registerRealtimeUnsub(
        onSnapshot(
          queries.buddyStreaksQuery(uid),
          (snap) => {
            if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
            const list: BuddyStreakInfo[] = snap.docs.map((d) => {
            const x = d.data();
            const users = Array.isArray(x.users) && x.users.length >= 2
              ? ([String(x.users[0]), String(x.users[1])] as [string, string])
              : ([uid, ''] as [string, string]);
            return {
              pairId: String(x.pairId || d.id),
              users,
              streakCount: Math.max(0, Math.floor(Number(x.streakCount) || 0)),
              lastCompletedDay: String(x.lastCompletedDay || ''),
              dayActivityDay: String(x.dayActivityDay || ''),
              sentTodayByUser: (x.sentTodayByUser && typeof x.sentTodayByUser === 'object'
                ? x.sentTodayByUser
                : {}) as Record<string, boolean>,
              updatedMs: Number(x.updatedMs) || 0,
            };
          });
          setBuddyStreaks(list);
        },
          (err) => handleSnapshotError('buddyStreaks', err),
        ),
      ),
    );

    // 13. DM threads listener
    unsubs.push(
      registerRealtimeUnsub(
        onSnapshot(
          queries.dmThreadsQuery(uid),
          (snap) => {
            if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
            const list: DmThreadSummary[] = snap.docs
            .map((d) => {
              const x = d.data();
              const users = Array.isArray(x.users) ? (x.users as string[]) : [];
              const otherUid = users.find((u) => u && u !== uid) || '';
              if (!otherUid) return null;
              const unreadBy = (x.unreadBy && typeof x.unreadBy === 'object'
                ? x.unreadBy
                : {}) as Record<string, unknown>;
              const lastSenderUid = String(x.lastSenderUid || '');
              return {
                pairId: String(x.pairId || d.id),
                otherUid,
                otherName:
                  lastSenderUid === otherUid && x.lastSenderName
                    ? String(x.lastSenderName)
                    : 'Friend',
                otherCc: 'PK',
                lastText: String(x.lastMessage || ''),
                lastFrom: lastSenderUid,
                lastMs: Number(x.lastMs) || timestampToMs(x.updatedAt),
                unreadCount: Math.max(0, Math.floor(Number(unreadBy[uid]) || 0)),
              } as DmThreadSummary;
            })
            .filter((item): item is DmThreadSummary => item !== null)
            .sort((a, b) => b.lastMs - a.lastMs);
          setDmThreads(list);
        },
          (err) => handleSnapshotError('dmThreads', err),
        ),
      ),
    );

    // Initial heartbeat + resilience loop (retries transient failures within 30s, normal cadence 3m)
    if (!pendingDirtyRef.current) {
      void triggerHeartbeat();
    } else {
      const initHbTimer = window.setTimeout(() => {
        if (isHeartbeatDue(lastHeartbeatSuccessAtRef.current, lastHeartbeatAttemptAtRef.current, Date.now(), HEARTBEAT_MS, 5000)) {
          void triggerHeartbeat();
        }
      }, 2500);
      unsubs.push(registerRealtimeUnsub(() => window.clearTimeout(initHbTimer)));
    }

    const hb = window.setInterval(() => {
      if (
        !document.hidden &&
        isHeartbeatDue(lastHeartbeatSuccessAtRef.current, lastHeartbeatAttemptAtRef.current, Date.now())
      ) {
        void triggerHeartbeat();
      }
    }, 30_000);
    unsubs.push(registerRealtimeUnsub(() => window.clearInterval(hb)));

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [uid, cloudReady, needsOnboarding, kicked, listenerEpoch, getWriteQueue, handleKicked, handleSnapshotError, mergeAuthoritativeThemeTrialState, registerRealtimeUnsub, saveLocal, syncLocalPubCosmetics, triggerHeartbeat, updateServerOffset]);

  // Dedicated realtime active-players listener + periodic presence pruning & window sliding
  useEffect(() => {
    void listenerEpoch;
    if (!uid || !cloudReady || needsOnboarding || kicked || signingOutRef.current) return;
    void presenceQueryEpoch;
    const capturedUid = uid;
    const capturedSeq = authSeqRef.current;
    const queries = buildQueryHelpers();
    const unsub = registerRealtimeUnsub(
      onSnapshot(
        queries.playersActiveQuery(serverOffsetMsRef.current),
        (snap) => {
          if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
          const nowEst = Date.now() + serverOffsetMsRef.current;
          const rawRows = snap.docs.map((d) => {
            const data = d.data({ serverTimestamps: 'estimate' }) as Omit<PlayerProfile, 'id'>;
            return { ...data, id: d.id, seen: timestampToMs(data.lastSeen) };
          });
          for (const p of rawRows) {
            if (p.id === uid) continue;
            const nextUrl = typeof p.avatarUrl === 'string' ? p.avatarUrl.trim() : '';
            const nextVer =
              typeof p.avatarVer === 'number' && Number.isFinite(p.avatarVer) ? p.avatarVer : 0;
            const prevMeta = getKnownPlayerAvatarMeta(p.id);
            syncPlayerAvatarMeta(p.id, nextUrl, nextVer);
            const cachedUrl = getCachedPlayerAvatar(p.id) ?? '';
            const cachedSource = getCachedPlayerAvatarSource(p.id);
            if (nextVer > 0) {
              if (prevMeta?.ver !== nextVer || cachedSource !== 'live') {
                void loadPlayerAvatar(p.id, undefined, { authoritative: true, avatarVer: nextVer });
              }
            } else if (cachedSource !== 'live' || cachedUrl !== nextUrl) {
              void loadPlayerAvatar(p.id, nextUrl, { authoritative: true, avatarVer: 0 });
            }
          }
          setLeaderboard((prev) => {
            const nextList = mergeLeaderboardProfiles(prev, rawRows, uid, nowEst, {
              fromCache: snap.metadata.fromCache,
              ownProfileOverride: pubProfileRef.current,
            });
            leaderboardRawRef.current = nextList;
            return areLeaderboardListsEqual(prev, nextList) ? prev : nextList;
          });
          setLbLoaded(true);
        },
        (err) => {
          if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
          setLbLoaded(true);
          handleSnapshotError('players', err);
        },
      ),
    );

    const pruneTimer = window.setInterval(() => {
      if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
      if (leaderboardRawRef.current.length > 0) {
        const nowEst = Date.now() + serverOffsetMsRef.current;
        setLeaderboard((prev) => {
          const nextList = mergeLeaderboardProfiles(
            leaderboardRawRef.current,
            leaderboardRawRef.current,
            uid,
            nowEst,
            { isPrunePass: true, ownProfileOverride: pubProfileRef.current },
          );
          leaderboardRawRef.current = nextList;
          return areLeaderboardListsEqual(prev, nextList) ? prev : nextList;
        });
      }
    }, 15_000);
    const stopPrune = registerRealtimeUnsub(() => window.clearInterval(pruneTimer));

    return () => {
      stopPrune();
      unsub();
    };
  }, [uid, cloudReady, needsOnboarding, kicked, presenceQueryEpoch, listenerEpoch, handleSnapshotError, registerRealtimeUnsub]);

  // Direct messages listener for active DM recipient (keyed only on primitive UID)
  const dmUid = dmRecipient?.uid || '';
  useEffect(() => {
    void listenerEpoch;
    setOlderDmMessages([]);
    setDmHasMoreOlder(false);
    setDmLoadingOlder(false);
    dmOldestCursorRef.current = null;
    if (!uid || !cloudReady || !dmUid || signingOutRef.current) {
      setDmMessages((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const capturedUid = uid;
    const capturedSeq = authSeqRef.current;
    let hasPagedOlder = false;
    const q = buildQueryHelpers().dmQuery(uid, dmUid);
    const unsub = registerRealtimeUnsub(
      onSnapshot(
        q,
        (snap) => {
          if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
          const curRec = dmRecipientRef.current;
          const peerName = curRec?.name || 'Player';
          const peerCc = curRec?.cc || '';
          const msgs: DmMessageExtended[] = snap.docs
            .map((d) => {
              const x = d.data({ serverTimestamps: 'estimate' });
              const senderUid = String(x.from || '');
              const isMe = senderUid === uid;
              return {
                id: d.id,
                from: senderUid,
                fromName: isMe ? pubProfileRef.current?.username || 'You' : String(x.fromName || peerName),
                fromCc: isMe ? stateRef.current.country[0] : String(x.fromCc || peerCc),
                fromAvatarUrl: typeof x.fromAvatarUrl === 'string' && x.fromAvatarUrl ? x.fromAvatarUrl : undefined,
                to: String(x.to || (isMe ? dmUid : uid)),
                text: String(x.text || ''),
                readBy: (x.readBy && typeof x.readBy === 'object' ? x.readBy : undefined) as Record<string, boolean> | undefined,
                status: (x.status as DmMessageExtended['status']) || undefined,
                ms: Number(x.ms) || timestampToMs(x.createdAt),
              };
            })
            .reverse();
          if (!hasPagedOlder && dmOldestCursorRef.current === null && snap.docs.length > 0) {
            const oldestDoc = snap.docs[snap.docs.length - 1];
            const od = oldestDoc.data();
            dmOldestCursorRef.current =
              (od.createdAt as Timestamp | undefined) || Number(od.ms) || null;
            setDmHasMoreOlder(snap.docs.length >= 40);
            hasPagedOlder = true;
          }
          setDmMessages((prev) => (areDmMessagesEqual(prev, msgs) ? prev : msgs));
        },
        (err) => handleSnapshotError(`dms/${dmUid}`, err),
      ),
    );
    return () => unsub();
  }, [uid, cloudReady, dmUid, listenerEpoch, handleSnapshotError, registerRealtimeUnsub]);

  const mergedDmMessages = useMemo(() => {
    if (olderDmMessages.length === 0) return dmMessages;
    const byId = new Map<string, DmMessageExtended>();
    for (const m of olderDmMessages) byId.set(m.id, m);
    for (const m of dmMessages) byId.set(m.id, m);
    return Array.from(byId.values()).sort((a, b) => a.ms - b.ms);
  }, [olderDmMessages, dmMessages]);

  const handleLoadOlderDm = useCallback(async () => {
    const currentUid = uidRef.current;
    const curRec = dmRecipientRef.current;
    const cursor = dmOldestCursorRef.current;
    if (!currentUid || !curRec || cursor === null || dmLoadingOlder) return;
    setDmLoadingOlder(true);
    try {
      const page = await fetchOlderDmMessagesSpark({
        uidA: currentUid,
        uidB: curRec.uid,
        cursorCreatedAt: cursor,
        peerFallbackName: curRec.name,
        peerFallbackCc: curRec.cc,
        ownName: pubProfileRef.current?.username || 'You',
        ownCc: stateRef.current.country[0],
        pageSize: 30,
      });
      if (dmRecipientRef.current?.uid !== curRec.uid || uidRef.current !== currentUid) return;
      dmOldestCursorRef.current = page.nextCursor;
      setDmHasMoreOlder(page.hasMore && page.nextCursor !== null);
      if (page.messages.length > 0) {
        setOlderDmMessages((prev) => {
          const byId = new Map<string, DmMessageExtended>();
          for (const m of page.messages) byId.set(m.id, m);
          for (const m of prev) byId.set(m.id, m);
          return Array.from(byId.values()).sort((a, b) => a.ms - b.ms);
        });
      }
    } catch (err) {
      recordFirestoreError(err, OperationType.LIST, `dms/${curRec.uid}`);
    } finally {
      setDmLoadingOlder(false);
    }
  }, [dmLoadingOlder]);

  const srvMinute = Math.floor((state.t || Date.now() + serverOffsetMs) / 60_000);
  const dayKey = useMemo(() => dayKeyFor(srvMinute * 60_000), [srvMinute]);
  const weekKey = useMemo(() => weekKeyFor(srvMinute * 60_000), [srvMinute]);

  // Sync Buddy Streaks & daily Buddy Coin reward when friends, streaks, or Karachi day rollover change
  useEffect(() => {
    if (!uid || !cloudReady || needsOnboarding || kicked || !isOnlineRef.current) return;
    if (friendships.length === 0) return;
    const key = `${uid}:${dayKey}:${friendships.length}:${buddyStreaks.map((s) => `${s.pairId}:${s.lastCompletedDay}`).join(',')}`;
    if (lastStreakCheckKeyRef.current === key || streakCheckInFlightKeyRef.current === key) return;
    streakCheckInFlightKeyRef.current = key;
    const capturedUid = uid;
    const capturedSeq = authSeqRef.current;
    const friendIds = friendships.map((f) => f.friendUid);
    void checkBuddyStreaksOnline(friendIds, {
      sid: sidRef.current,
      serverOffsetMs: serverOffsetMsRef.current,
    })
      .then((res) => {
        if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
        if (!res.usedServer || res.rejected) return;
        lastStreakCheckKeyRef.current = key;
        if (typeof res.walletRev === 'number' && Number.isFinite(res.walletRev)) {
          walletRevRef.current = Math.max(walletRevRef.current, Math.floor(res.walletRev));
        }
        if (typeof res.buddyCoins === 'number') {
          const nextBc = capBuddyCoins(res.buddyCoins);
          applyAuthoritativeBuddyCoins(nextBc);
          if (nextBc !== capBuddyCoins(stateRef.current.buddyCoins)) {
            const patched = { ...stateRef.current, buddyCoins: nextBc };
            stateRef.current = patched;
            saveLocal(patched, capturedUid);
            setState((prev) => ({ ...prev, buddyCoins: nextBc }));
          }
        }
        if (res.awardedToday) {
          addToast('+1 Buddy Coin earned from today’s Buddy Streak!');
        }
      })
      .finally(() => {
        if (streakCheckInFlightKeyRef.current === key) {
          streakCheckInFlightKeyRef.current = '';
        }
      });
  }, [uid, dayKey, cloudReady, needsOnboarding, kicked, friendships, buddyStreaks, saveLocal, addToast, applyAuthoritativeBuddyCoins]);

  // Non-destructively reconcile server-authoritative Buddy Coins onto players/{uid} and detect Admin access once per session
  useEffect(() => {
    if (!uid || !cloudReady || needsOnboarding || kicked) return;
    const syncKey = `${uid}:${authSeqRef.current}`;
    if (lastBuddyCoinSyncKeyRef.current === syncKey) return;
    lastBuddyCoinSyncKeyRef.current = syncKey;
    const capturedUid = uid;
    const capturedSeq = authSeqRef.current;
    void syncBuddyCoinsOnline().then((res) => {
      if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
      if (!res.ok) {
        if (lastBuddyCoinSyncKeyRef.current === syncKey) {
          lastBuddyCoinSyncKeyRef.current = '';
        }
        return;
      }
      setIsBuddyAdmin(Boolean(res.isAdmin));
      if (typeof res.walletRev === 'number' && Number.isFinite(res.walletRev)) {
        walletRevRef.current = Math.max(walletRevRef.current, Math.floor(res.walletRev));
      }
      if (typeof res.buddyCoins === 'number') {
        const nextBc = capBuddyCoins(res.buddyCoins);
        applyAuthoritativeBuddyCoins(nextBc);
        if (nextBc !== capBuddyCoins(stateRef.current.buddyCoins)) {
          const patched = { ...stateRef.current, buddyCoins: nextBc };
          stateRef.current = patched;
          saveLocal(patched, capturedUid);
          setState((prev) => ({ ...prev, buddyCoins: nextBc }));
        }
      }
    });
  }, [uid, cloudReady, needsOnboarding, kicked, applyAuthoritativeBuddyCoins, saveLocal]);

  // Keep an open ProfileModal synchronized with the latest server-confirmed Buddy Coins balance
  useEffect(() => {
    if (!profileView || profileView.id === 'offline') return;
    if (uid && profileView.id === uid && pubProfile) {
      const targetBc =
        typeof pubProfile.buddyCoins === 'number'
          ? capBuddyCoins(pubProfile.buddyCoins)
          : serverBuddyCoinsRef.current;
      if (capBuddyCoins(profileView.buddyCoins) !== targetBc) {
        setProfileView((prev) => (prev && prev.id === uid ? { ...prev, buddyCoins: targetBc } : prev));
      }
      return;
    }
    const lbMatch = leaderboard.find((p) => p.id === profileView.id);
    if (lbMatch && typeof lbMatch.buddyCoins === 'number') {
      const targetBc = capBuddyCoins(lbMatch.buddyCoins);
      if (capBuddyCoins(profileView.buddyCoins) !== targetBc) {
        setProfileView((prev) => (prev && prev.id === lbMatch.id ? { ...prev, buddyCoins: targetBc } : prev));
      }
    }
  }, [profileView, pubProfile, leaderboard, uid]);

  const tradeTier = useMemo(
    () => tierOfCompletedTrades(pubProfile?.stats?.completedTrades),
    [pubProfile?.stats?.completedTrades],
  );
  const tradeTierRef = useRef<number>(tradeTier);
  tradeTierRef.current = tradeTier;

  // Main 1-second simulation & save loop
  const tickCountRef = useRef(0);
  const projectsRef = useRef<GovProject[]>([]);
  projectsRef.current = projects;

  useEffect(() => {
    if (
      mandatoryUpdateLocked ||
      gateOpen ||
      otherTabLocked ||
      kicked ||
      (HAS_FIREBASE_AUTH && !authResolved) ||
      needsOnboarding ||
      (Boolean(uid) && !cloudReady)
    ) {
      return;
    }

    const iv = window.setInterval(() => {
      if (pwaMandatoryRef.current) return;
      const now = Date.now();
      const nowPerf = typeof performance !== 'undefined' ? performance.now() : null;
      const isHidden = typeof document !== 'undefined' && document.hidden;
      const clockStep = advanceClockAndResolveNow({
        anchor: clockAnchorRef.current,
        nowWallMs: now,
        nowPerfMs: nowPerf,
        serverOffsetMs: serverOffsetMsRef.current,
        wasHidden: isHidden,
      });
      clockAnchorRef.current = clockStep.nextAnchor;
      const nowSrv = clockStep.protectedNowMs;
      const prevTickWallMs = lastTickAtRef.current;
      lastTickAtRef.current = now;

      const isIdle =
        now - lastActivityRef.current >= INACTIVITY_TIMEOUT_MS ||
        Boolean(inactivityCtrlRef.current?.isInteractionLocked);
      const activeRestriction = economyRestrictionRef.current;
      if (activeRestriction?.restricted && activeRestriction.restrictedUntilMs <= nowSrv) {
        economyRestrictionRef.current = null;
        setEconomyRestriction(null);
        if (uidRef.current && isOnlineRef.current) {
          void fetchEconomyRestrictionStatusOnline()
            .then((st) => {
              if (st.usedServer && !st.rejected && st.restriction) {
                applyEconomyRestrictionFromServer(st.restriction);
              }
            })
            .catch(() => null);
        }
      }
      const isEcoRestricted = Boolean(
        economyRestrictionRef.current?.restricted && economyRestrictionRef.current.restrictedUntilMs > nowSrv,
      );
      const isMiningPaused =
        isHidden ||
        otherTabLockedRef.current ||
        kickedRef.current ||
        isIdle ||
        isEcoRestricted ||
        Boolean(aiRestrictionRef.current?.restricted);
      const isUserActive = !isMiningPaused;

      // Evaluate 2-minute genuine inactivity timer (does not reset activity itself).
      void inactivityCtrlRef.current?.evaluateIdle(now);
      // Freeze the complete gameplay/economy tick while saving or waiting for the resume code.
      if (inactivityCtrlRef.current?.isInteractionLocked) {
        lastTickAtRef.current = now;
        return;
      }

      const activeDeltaInc = computeActiveTickDeltaSec({
        isMiningPaused,
        wallDeltaMs: clockStep.evaluation.wallDeltaMs,
        wasSleepGap: clockStep.evaluation.kind === 'sleep_or_resume_gap',
        isActiveClockJump: clockStep.evaluation.isActiveClockJump,
      });
      if (activeDeltaInc > 0) {
        sessionSyncCtrlRef.current.accumulateActiveSeconds(activeDeltaInc, now, isOnlineRef.current);
      }

      const tickUid = uidRef.current;
      const tickSeqAuth = authSeqRef.current;
      if (
        !isHidden &&
        tickUid &&
        cloudReadyRef.current &&
        isOnlineRef.current &&
        !needsOnboardingRef.current &&
        !kickedRef.current &&
        sessionSyncCtrlRef.current.isDueForPeriodicTick(now)
      ) {
        const reserved = sessionSyncCtrlRef.current.takeDeltaForPeriodicTick(now);
        void sessionSyncCtrlRef.current
          .enqueueSerialized(tickUid, tickSeqAuth, async (capturedEpoch) => {
            if (!isSessionStillValid(uidRef.current, tickUid, authSeqRef.current, tickSeqAuth)) {
              return null;
            }
            const hiddenAtSend = typeof document !== 'undefined' && document.hidden;
            const res = await syncEconomySessionTickOnline({
              sid: sidRef.current,
              documentHidden: hiddenAtSend,
              clientActiveDeltaSec: hiddenAtSend ? 0 : reserved.deltaSec,
              clientTaxPool: stateRef.current.taxPool,
              tickSeq: reserved.tickSeq,
              syncReason: 'periodic',
              ...(serverTimeVerifiedRef.current
                ? { clientNowMs: Date.now() + serverOffsetMsRef.current }
                : {}),
            });
            if (!res.usedServer) {
              sessionSyncCtrlRef.current.restoreDeltaAfterTransientFailure(
                reserved.deltaSec,
                capturedEpoch,
                Date.now(),
              );
            }
            return res;
          })
          .then((tickRes) => {
            if (!tickRes) return;
            if (tickRes.serverNowMs) updateServerOffset(tickRes.serverNowMs);
            if (tickRes.code === 'ECONOMY_RESTRICTED' && tickRes.restriction) {
              applyEconomyRestrictionFromServer(tickRes.restriction);
            } else if (tickRes.usedServer && !tickRes.rejected) {
              if (tickRes.restriction) {
                applyEconomyRestrictionFromServer(tickRes.restriction);
              }
              if (tickRes.themeTrialManaged || tickRes.activeThemeTrial !== undefined) {
                reconcileServerThemeTrialFromSnapshot(
                  tickRes.activeThemeTrial ?? null,
                  tickRes.themeTrialManaged,
                  tickRes.serverNowMs,
                );
              }
            }
          })
          .catch(() => {
            sessionSyncCtrlRef.current.restoreDeltaAfterTransientFailure(
              reserved.deltaSec,
              reserved.epoch,
              Date.now(),
            );
          });
      }

      const activeTradeTier = tradeTierRef.current;
      tickCountRef.current += 1;

      // Pre-roll event outside setState so React state setters never fire inside updater callbacks
      let triggerDecisionId: string | null = null;
      let passiveEvent: { kind: 'bonus' | 'fine'; amt: number } | null = null;
      const curSnap = stateRef.current;
      let resumeOfflineRes: ReturnType<typeof applyOfflineEarnings> | null = null;

      // Wake-from-sleep / resumed gap check: strictly single-claim 20% / max 30m, suppressed if hidden or restricted
      if (
        !isHidden &&
        !isEcoRestricted &&
        !clockStep.evaluation.isActiveClockJump &&
        prevTickWallMs > 0 &&
        now - prevTickWallMs > 60_000
      ) {
        const wakeUid = uidRef.current;
        const wakeSeq = authSeqRef.current;
        if (wakeUid && HAS_FIREBASE_AUTH) {
          if (isOnlineRef.current && db && !wakeOfflineBusyRef.current) {
            wakeOfflineBusyRef.current = true;
            sessionSyncCtrlRef.current.resetPendingDeltaOnTransition(now, true);
            const claimAt = Date.now() + serverOffsetMsRef.current;
            void sessionSyncCtrlRef.current
              .enqueueSerialized(wakeUid, wakeSeq, async () => {
                if (!isSessionStillValid(uidRef.current, wakeUid, authSeqRef.current, wakeSeq)) {
                  return null;
                }
                return claimOfflineEarningsOnline({
                  sid: sidRef.current,
                  ...(serverTimeVerifiedRef.current ? { clientNowMs: claimAt } : {}),
                });
              })
              .then(async (srvRes) => {
                if (!srvRes) return;
                if (!isSessionStillValid(uidRef.current, wakeUid, authSeqRef.current, wakeSeq)) return;
                sessionSyncCtrlRef.current.resetPendingDeltaOnTransition(Date.now(), false);
                if (srvRes.serverNowMs) updateServerOffset(srvRes.serverNowMs);
                if (srvRes.code === 'ECONOMY_RESTRICTED' && srvRes.restriction) {
                  applyEconomyRestrictionFromServer(srvRes.restriction);
                  return;
                }
                if (srvRes.usedServer && !srvRes.rejected) {
                  if (typeof srvRes.walletRev === 'number') {
                    walletRevRef.current = Math.max(walletRevRef.current, srvRes.walletRev);
                  }
                  const verifiedNow = Date.now() + serverOffsetMsRef.current;
                  const nextState: GameState = {
                    ...stateRef.current,
                    ...(typeof srvRes.nextCash === 'number' ? { cash: capValue(srvRes.nextCash, 1e13) } : {}),
                    ...(typeof srvRes.nextGems === 'number' ? { gems: capValue(srvRes.nextGems, 1e9) } : {}),
                    offClaimT: verifiedNow,
                    t: verifiedNow,
                  };
                  stateRef.current = nextState;
                  saveLocal(nextState, wakeUid);
                  setState((prev) => ({
                    ...prev,
                    ...(typeof srvRes.nextCash === 'number' ? { cash: capValue(srvRes.nextCash, 1e13) } : {}),
                    ...(typeof srvRes.nextGems === 'number' ? { gems: capValue(srvRes.nextGems, 1e9) } : {}),
                    offClaimT: verifiedNow,
                    t: verifiedNow,
                  }));
                  if ((srvRes.credited || 0) >= 1) {
                    addToast(
                      `Welcome back! +₨ ${formatNumber(srvRes.credited || 0)} offline earnings (20% rate) added to Treasury Cash.`,
                    );
                  }
                  return;
                }
                if (srvRes.usedServer) return;

                // Fallback only if server offline-claim route returned 404 / unavailable
                const sessRef = doc(db, 'players', wakeUid, 'private', 'session');
                await setDoc(sessRef, { sid: sidRef.current, t: serverTimestamp() });
                const sesSnap = await getDocFromServer(sessRef);
                if (!isSessionStillValid(uidRef.current, wakeUid, authSeqRef.current, wakeSeq)) return;
                const srvMs = sesSnap.exists() ? timestampToMs(sesSnap.data()?.t) : 0;
                if (srvMs <= 0) return;
                updateServerOffset(srvMs);
                const verifiedNowSrv = Date.now() + serverOffsetMsRef.current;
                const wakeRes = applyOfflineEarnings(
                  stateRef.current,
                  verifiedNowSrv,
                  tradeTierRef.current,
                );
                if (
                  wakeRes.credited >= 1 &&
                  (stateRef.current.offClaimT || 0) < (wakeRes.state.offClaimT || 0)
                ) {
                  const nextState: GameState = {
                    ...stateRef.current,
                    cash: Math.min(1e13, Math.max(0, stateRef.current.cash) + wakeRes.credited),
                    offClaimT: wakeRes.state.offClaimT,
                    t: verifiedNowSrv,
                  };
                  stateRef.current = nextState;
                  saveLocal(nextState, wakeUid);
                  setState((prev) =>
                    (prev.offClaimT || 0) < (wakeRes.state.offClaimT || 0)
                      ? {
                          ...prev,
                          cash: Math.min(1e13, Math.max(0, prev.cash) + wakeRes.credited),
                          offClaimT: wakeRes.state.offClaimT,
                          t: verifiedNowSrv,
                        }
                      : prev,
                  );
                  pendingDirtyRef.current = true;
                  addToast(
                    `Welcome back! +₨ ${formatNumber(wakeRes.credited)} offline earnings (20% rate) added to Treasury Cash.`,
                  );
                  void performCloudSync(true);
                }
              })
              .catch(() => {
                // Ignore transient wake check failures
              })
              .finally(() => {
                wakeOfflineBusyRef.current = false;
              });
          }
        } else {
          const sleepRes = applyOfflineEarnings(curSnap, nowSrv, activeTradeTier);
          if (sleepRes.credited >= 1) {
            resumeOfflineRes = sleepRes;
          }
        }
      }

      const queueCompleted = isUserActive ? tickConstructionQueue(curSnap, nowSrv).completed : [];
      const upgradeCompleted = isUserActive ? tickUpgradeQueue(curSnap, nowSrv).completed : [];
      const researchCompleted = isUserActive ? tickResearchQueue(curSnap, nowSrv).completedName : null;
      const megaCompleted = isUserActive ? tickLocalMegaProjects(curSnap, nowSrv).finishedTypes : [];
      const preRolledDyn =
        isUserActive && tickCountRef.current % 15 === 0 ? rollDynamicEventIfDue(curSnap, nowSrv) : curSnap;
      const newDynEvent =
        preRolledDyn.dynEvent?.id && preRolledDyn.dynEvent.id !== curSnap.dynEvent?.id
          ? DYNAMIC_EVENTS_16.find((e) => e.id === preRolledDyn.dynEvent?.id) || null
          : null;
      const expiredSubTier =
        curSnap.sub?.tier && curSnap.sub?.exp && curSnap.sub.exp <= nowSrv ? curSnap.sub : null;
      const expiredSubKey = expiredSubTier ? `${expiredSubTier.tier}_${expiredSubTier.exp}` : '';
      const shouldNotifyExpiredSub = Boolean(expiredSubKey && lastExpiredSubKeyRef.current !== expiredSubKey);
      if (shouldNotifyExpiredSub) {
        lastExpiredSubKeyRef.current = expiredSubKey;
      }
      const expiredTrial =
        curSnap.themeTrial &&
        !isThemeOwned(curSnap, curSnap.themeTrial.themeId) &&
        getEffectiveThemeTrialExpiresAtMs(curSnap.themeTrial) <= nowSrv
          ? curSnap.themeTrial
          : null;
      const expiredTrialKey = expiredTrial
        ? `${expiredTrial.themeId}_${expiredTrial.startedAtMs}_${expiredTrial.expiresAtMs}`
        : '';
      const shouldNotifyExpiredTrial = Boolean(
        expiredTrialKey && lastExpiredTrialKeyRef.current !== expiredTrialKey,
      );
      if (shouldNotifyExpiredTrial) {
        lastExpiredTrialKeyRef.current = expiredTrialKey;
      }
      if (isUserActive && curSnap.ev - 1 <= 0) {
        const curInc = calculateIncome(curSnap, { tradeTier: activeTradeTier, nowMs: nowSrv });
        if (curInc.gross > 8 && !modalOpenRef.current && Math.random() < 0.55) {
          const pick = EXEC_DECISIONS[Math.floor(Math.random() * EXEC_DECISIONS.length)];
          triggerDecisionId = pick.id;
        } else if (curInc.gross > 5 && Math.random() < 0.65) {
          if (Math.random() < 0.65) {
            const bonus = Math.max(100, Math.floor(Math.max(1, Math.abs(curInc.net)) * 45));
            passiveEvent = { kind: 'bonus', amt: bonus };
          } else {
            const fine = Math.min(Math.floor(curSnap.cash * 0.05), Math.floor(curInc.gross * 25));
            if (fine > 0) passiveEvent = { kind: 'fine', amt: fine };
          }
        }
      }

      setState((prev) => {
        // Clear expired shop income boost & sub cleanly on server clock even while paused
        let nextActiveFx = prev.activeFx;
        if (nextActiveFx?.incomeBoostEnd && nextActiveFx.incomeBoostEnd <= nowSrv) {
          nextActiveFx = { ...nextActiveFx };
          delete nextActiveFx.incomeBoostEnd;
          delete nextActiveFx.incomeBoostMult;
          delete nextActiveFx.incomeBoostId;
        }
        const clearedSub =
          prev.sub?.tier && prev.sub?.exp && prev.sub.exp <= nowSrv ? {} : prev.sub;

        // Permanently pause background mining & passive accumulation when hidden, idle (>=2m), or restricted
        if (isMiningPaused) {
          return resolveExpiredThemeTrial(
            {
              ...prev,
              activeFx: nextActiveFx,
              sub: clearedSub,
              t: nowSrv,
            },
            nowSrv,
          );
        }

        const inc = calculateIncome(prev, { tradeTier: activeTradeTier, nowMs: nowSrv });
        const capPool = Math.max(0, inc.net * getTaxPoolCapSeconds(prev));
        const prevPool = prev.taxPool || 0;
        const nextTaxPool =
          inc.net > 0
            ? prevPool >= capPool
              ? Math.min(1e13, prevPool)
              : Math.min(1e13, Math.min(capPool, prevPool + inc.net))
            : Math.max(0, prevPool + inc.net);

        const targHap = targetHappiness(prev, nowSrv);
        const nextHap = Math.max(0, Math.min(100, prev.hap + (targHap - prev.hap) * 0.04));
        const targAppr = targetApproval(prev, nowSrv);
        const nextAppr = Math.max(0, Math.min(100, prev.appr + (targAppr - prev.appr) * 0.02));
        const promoTick = rollWeeklySubPromo(prev, nowSrv);
        const nextSubPromo = promoTick.rolled ? promoTick.state.subPromo : prev.subPromo;
        const nextPop = Math.min(
          100_000,
          Math.max(
            1,
            prev.pop +
              (nextHap - 45) * 0.0005 +
              ((prev.b.hospitals || 0) * 0.00025 +
                (prev.b.railways || 0) * 0.0003 +
                (prev.b.roads || 0) * 0.0002 +
                (prev.b.greenhouses || 0) * 0.00015 +
                (prev.transitSub || 0) * 0.00004),
          ),
        );

        const applyWakeOfflineCash =
          resumeOfflineRes &&
          (prev.offClaimT || 0) < (resumeOfflineRes.state.offClaimT || 0);
        let nextCash = applyWakeOfflineCash
          ? Math.min(1e13, Math.max(0, prev.cash) + resumeOfflineRes!.credited)
          : prev.cash;
        const nextOffClaimT = applyWakeOfflineCash
          ? resumeOfflineRes!.state.offClaimT
          : prev.offClaimT;
        let nextGx = prev.gx;
        const nextDay = prev.day + 1 / 12;
        let nextEv = prev.ev - 1;

        // Gov infrastructure decay & daily expenses on active play
        const acc = (prev.gx.acc || 0) + 1;
        let nextCond = prev.gx.cond;
        if (tickCountRef.current % 15 === 0) {
          nextCond = { ...prev.gx.cond };
          const decayStep = 0.15 * getInfraDecayMult(prev);
          for (const [k] of [...GX_GOV_BUILDINGS, ...GX_ROADS]) {
            nextCond[k] = Math.max(0, (nextCond[k] ?? 100) - decayStep);
          }
        }
        let blk = prev.gx.blk || 0;
        if (blk > 0) blk -= 1;

        if (acc >= GOV_DAY_SEC) {
          const dailyGross = Math.max(0, inc.gross) * GOV_DAY_SEC;
          const sal = Math.floor(dailyGross * 0.03);
          const el = Math.floor(dailyGross * 0.015);
          const inf = Math.floor(dailyGross * 0.015);
          const total = sal + el + inf;
          const paid = Math.min(nextCash, total);
          nextCash = Math.max(0, nextCash - paid);
          const unpaidEl = Math.max(0, el - Math.max(0, paid - sal));
          if (unpaidEl > 0) blk = Math.max(blk, 90);
          const dayNum = (prev.gx.exp?.n || 0) + 1;
          const msg = `Day ${dayNum}: Paid ₨ ${formatNumber(paid)} of ₨ ${formatNumber(total)} expenses`;
          nextGx = {
            ...prev.gx,
            cond: nextCond,
            acc: 0,
            blk,
            exp: { sal, el, inf, total, paid, n: dayNum, t: now },
            log: [msg, ...prev.gx.log].slice(0, 8),
          };
        } else {
          nextGx = { ...prev.gx, cond: nextCond, acc, blk };
        }

        // Apply pre-rolled passive windfall/fine or reset executive event countdown
        if (nextEv <= 0) {
          nextEv = 150;
          if (passiveEvent?.kind === 'bonus') {
            nextCash = Math.min(1e13, nextCash + passiveEvent.amt);
          } else if (passiveEvent?.kind === 'fine') {
            nextCash = Math.max(0, nextCash - passiveEvent.amt);
          }
        }

        // Push GDP history every 5s
        let nextHist = prev.hist;
        if (tickCountRef.current % 5 === 0) {
          nextHist = [...prev.hist, calculateGdp({ ...prev, cash: nextCash })].slice(-60);
        }

        const bondInterestTick = inc.snapshot?.bondInterestCost || 0;
        const nextFinance =
          (prev.finance?.debt || 0) > 0 && bondInterestTick > 0
            ? {
                debt: prev.finance?.debt || 0,
                borrowedTotal: prev.finance?.borrowedTotal || 0,
                interestPaid: Math.round(((prev.finance?.interestPaid || 0) + bondInterestTick) * 100) / 100,
              }
            : prev.finance;

        const nextNational: GameState = {
          ...prev,
          cash: nextCash,
          taxPool: nextTaxPool,
          day: nextDay,
          hap: nextHap,
          appr: nextAppr,
          pop: nextPop,
          boost: Math.max(0, (prev.boost || 0) - 1),
          ev: nextEv,
          hist: nextHist,
          activeFx: nextActiveFx,
          gx: nextGx,
          sub: clearedSub,
          subPromo: nextSubPromo,
          finance: nextFinance,
          ...(nextOffClaimT ? { offClaimT: nextOffClaimT } : {}),
          t: nowSrv,
        };

        let nextSim = tickConstructionQueue(nextNational, nowSrv).state;
        nextSim = tickUpgradeQueue(nextSim, nowSrv).state;
        nextSim = tickResearchQueue(nextSim, nowSrv).state;
        nextSim = tickLocalMegaProjects(nextSim, nowSrv).state;
        nextSim = tickResourceStockpiles(nextSim, 1);
        if (inc.snapshot) {
          nextSim = tickMacroEconomy(nextSim, inc.snapshot, 1, nowSrv);
        }
        if (tickCountRef.current % 15 === 0) {
          nextSim = rollDynamicEventIfDue(nextSim, nowSrv);
        }
        nextSim = resolveExpiredThemeTrial(nextSim, nowSrv);
        return nextSim;
      });

      if (resumeOfflineRes && !isMiningPaused) {
        if ((stateRef.current.offClaimT || 0) < (resumeOfflineRes.state.offClaimT || 0)) {
          const patchedWake: GameState = {
            ...stateRef.current,
            cash: Math.min(1e13, Math.max(0, stateRef.current.cash) + resumeOfflineRes.credited),
            offClaimT: resumeOfflineRes.state.offClaimT,
            t: nowSrv,
          };
          stateRef.current = patchedWake;
          saveLocal(patchedWake, uidRef.current);
        }
        addToast(
          `Welcome back! +₨ ${formatNumber(resumeOfflineRes.credited)} offline earnings (20% rate) added to Treasury Cash.`,
        );
        scheduleSaveLocal();
      }

      if (queueCompleted.length > 0) {
        const label = queueCompleted.map((c) => (c.qty > 1 ? `${c.name} ×${c.qty}` : c.name)).join(', ');
        addToast(`Construction complete: ${label}!`);
        playSfx('win', !!curSnap.set.sfx);
        scheduleCloudSync(SYNC_COALESCE_DEBOUNCE_MS);
      }

      if (upgradeCompleted.length > 0) {
        const label = upgradeCompleted.map((u) => `${u.name} Lv ${u.toLevel}`).join(', ');
        addToast(`Upgrade complete: ${label}!`);
        playSfx('win', !!curSnap.set.sfx);
        scheduleCloudSync(SYNC_COALESCE_DEBOUNCE_MS);
      }

      if (researchCompleted) {
        addToast(`Research completed: ${researchCompleted}!`);
        playSfx('win', !!curSnap.set.sfx);
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      }

      if (megaCompleted.length > 0) {
        const label = megaCompleted.map((t) => GX_PROJECT_TYPES[t]?.n || t).join(', ');
        addToast(`Mega Project ready to claim: ${label}!`);
        playSfx('win', !!curSnap.set.sfx);
        scheduleCloudSync(SYNC_COALESCE_DEBOUNCE_MS);
      }

      if (newDynEvent) {
        addToast(`National Event: ${newDynEvent.title} (Gov → Ecosystem)`);
      }

      if (shouldNotifyExpiredSub && expiredSubTier) {
        const expDef = SUBSCRIPTIONS.find((x) => x.id === expiredSubTier.tier);
        addToast(`${expDef ? expDef.n : 'Subscription'} expired — you can renew anytime in Shop.`);
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      }

      if (shouldNotifyExpiredTrial && expiredTrial) {
        const trDef = getCosmeticDef(`theme_${expiredTrial.themeId}`);
        addToast(`${trDef?.name || expiredTrial.themeId} trial expired — previous theme restored.`);
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      }

      if (tickCountRef.current % 6 === 0) {
        scheduleSaveLocal();
      }

      if (passiveEvent?.kind === 'bonus') {
        addToast(`Trade Windfall! +₨ ${formatNumber(passiveEvent.amt)}`);
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      } else if (passiveEvent?.kind === 'fine') {
        addToast(`Grid Maintenance Fee: −₨ ${formatNumber(passiveEvent.amt)}`);
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      } else if (triggerDecisionId) {
        const dec = EXEC_DECISIONS.find((d) => d.id === triggerDecisionId);
        if (dec) {
          const quote = getExecDecisionQuote(curSnap, dec.id, activeTradeTier, nowSrv);
          let decisionHandled = false;
          setDialog({
            title: `Cabinet Briefing: ${dec.title}`,
            body: (
              <div>
                <p style={{ margin: '0 0 10px', fontSize: 13 }}>{dec.summary}</p>
                <div className="notifs" style={{ marginBottom: 4 }}>
                  <div className="notif unread">
                    <b>{dec.options[0].label}</b>
                    <small>
                      Cost: ₨ {formatNumber(quote.spendCost)} · {dec.options[0].hint}
                    </small>
                  </div>
                  <div className="notif">
                    <b>{dec.options[1].label}</b>
                    <small>
                      Gain: +₨ {formatNumber(quote.gainCash)} · {dec.options[1].hint}
                    </small>
                  </div>
                </div>
              </div>
            ),
            actions: [
              {
                label: `${dec.options[0].label} (−₨ ${formatNumber(quote.spendCost)})`,
                variant: dec.options[0].variant,
                onClick: () => {
                  if (decisionHandled) return;
                  const nowExec = Date.now() + serverOffsetMsRef.current;
                  const res = resolveExecutiveDecision(stateRef.current, dec.id, 0, activeTradeTier, nowExec);
                  if (!res.ok) {
                    addToast(res.summary);
                    return;
                  }
                  decisionHandled = true;
                  stateRef.current = res.state;
                  saveLocal(res.state);
                  playSfx('win', !!res.state.set.sfx);
                  triggerBuzz(16, !!res.state.set.vib);
                  setState((prev) => {
                    const recheck = resolveExecutiveDecision(prev, dec.id, 0, activeTradeTier, nowExec);
                    return recheck.ok ? recheck.state : prev;
                  });
                  scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
                  addToast(res.summary);
                  setDialog(null);
                },
              },
              {
                label: `${dec.options[1].label} (+₨ ${formatNumber(quote.gainCash)})`,
                variant: dec.options[1].variant,
                onClick: () => {
                  if (decisionHandled) return;
                  const nowExec = Date.now() + serverOffsetMsRef.current;
                  const res = resolveExecutiveDecision(stateRef.current, dec.id, 1, activeTradeTier, nowExec);
                  if (res.ok) {
                    decisionHandled = true;
                    stateRef.current = res.state;
                    saveLocal(res.state);
                    playSfx('coin', !!res.state.set.sfx);
                    setState((prev) => {
                      const recheck = resolveExecutiveDecision(prev, dec.id, 1, activeTradeTier, nowExec);
                      return recheck.ok ? recheck.state : prev;
                    });
                    scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
                    addToast(res.summary);
                  }
                  setDialog(null);
                },
              },
            ],
          });
        }
      }

      // Near-real-time Spark-optimized passive sync:
      // 1. Lightweight 1-write public metrics update (~3.5s) when cash/GDP/rank/sub changed (0 extra reads).
      // 2. Coalesced full save flush (~15s) ONLY if meaningful save state changed or dirty.
      const capturedTickUid = uidRef.current;
      const capturedTickSeq = authSeqRef.current;
      if (
        !document.hidden &&
        isOnlineRef.current &&
        capturedTickUid &&
        cloudReadyRef.current &&
        !needsOnboardingRef.current &&
        !kickedRef.current &&
        !cloudSyncPermDeniedRef.current &&
        !cloudSyncQuotaPausedRef.current
      ) {
        if (
          !cloudSyncBusyRef.current &&
          !pendingDirtyRef.current &&
          !writeQueueRef.current?.isBusy() &&
          now - lastPubMetricsAtRef.current >= PUBLIC_METRICS_FAST_INTERVAL_MS
        ) {
          const nextPubHash = buildPublicMetricsFingerprint(
            stateRef.current,
            pubProfileRef.current?.stats,
            completedTradesRef.current,
            nowSrv,
          );
          if (nextPubHash !== lastPubMetricsHashRef.current) {
            lastPubMetricsAtRef.current = now;
            lastPubMetricsHashRef.current = nextPubHash;
            void getWriteQueue(capturedTickUid, capturedTickSeq)
              .enqueue(() => {
                if (!isSessionStillValid(uidRef.current, capturedTickUid, authSeqRef.current, capturedTickSeq)) {
                  return Promise.resolve();
                }
                return syncPublicProfileMetrics({
                  expectedUid: capturedTickUid,
                  state: stateRef.current,
                  pubStats: pubProfileRef.current?.stats,
                  nowSrvMs: Date.now() + serverOffsetMsRef.current,
                });
              })
              .then(() => {
                if (isSessionStillValid(uidRef.current, capturedTickUid, authSeqRef.current, capturedTickSeq)) {
                  lastHeartbeatSuccessAtRef.current = Date.now();
                }
              })
              .catch(() => {
                if (isSessionStillValid(uidRef.current, capturedTickUid, authSeqRef.current, capturedTickSeq)) {
                  lastPubMetricsHashRef.current = '';
                }
              });
          }
        }

        if (
          !cloudSyncBusyRef.current &&
          !writeQueueRef.current?.isBusy() &&
          now - lastSyncedAtRef.current >= PASSIVE_FULL_SAVE_INTERVAL_MS
        ) {
          const nextSaveHash = buildMeaningfulSaveFingerprint(stateRef.current, nowSrv);
          if (pendingDirtyRef.current || (isUserActive && nextSaveHash !== lastSavedSaveHashRef.current)) {
            syncRetryCountRef.current = 0;
            void performCloudSync(false);
          }
        }
      }

      // Settle expired outgoing gifts periodically (every 5s) even without a new Firestore trade snapshot
      const curUid = uidRef.current;
      const curSettleSeq = authSeqRef.current;
      if (
        curUid &&
        cloudReadyRef.current &&
        !settlingTradesRef.current &&
        now - lastSettledTradeCheckRef.current >= 5000 &&
        tradesRef.current.some(
          (t) =>
            (t.from === curUid && t.status === 'pending' && t.expMs > 0 && t.expMs + 4500 <= nowSrv) ||
            (t.from === curUid && (t.status === 'rejected' || t.status === 'expired') && !t.refunded),
        )
      ) {
        lastSettledTradeCheckRef.current = now;
        settlingTradesRef.current = true;
        void getWriteQueue(curUid, curSettleSeq)
          .enqueue(() =>
            settleExpiredTrades(
              tradesRef.current,
              curUid,
              sidRef.current,
              handleKicked,
              serverOffsetMsRef.current,
            ),
          )
          .catch(() => null)
          .finally(() => {
            settlingTradesRef.current = false;
          });
      }

        // Tick active Gov Projects in Firestore
        const capturedProjUid = curUid;
        const capturedProjSeq = authSeqRef.current;
        if (
          capturedProjUid &&
          cloudReadyRef.current &&
          projectsRef.current.length > 0 &&
          !cloudSyncPermDeniedRef.current &&
          !cloudSyncQuotaPausedRef.current
        ) {
          let liveDirty = false;
          const speedMult = getProjectSpeedMult(stateRef.current, nowSrv);
          const stepMs = Math.max(1000, Math.floor(1000 * speedMult));
          const onProjWriteErr = (pid: string, err: unknown) => {
            if (!isSessionStillValid(uidRef.current, capturedProjUid, authSeqRef.current, capturedProjSeq)) return;
            const code = extractErrorCode(err);
            if (code === 'resource-exhausted') {
              cloudSyncQuotaPausedRef.current = true;
              quotaPausedAtRef.current = Date.now();
              refreshCloudStatus();
              return;
            }
            if (code === 'permission-denied') {
              cloudSyncPermDeniedRef.current = true;
              refreshCloudStatus();
            }
            if (code !== 'aborted') {
              recordFirestoreError(err, OperationType.UPDATE, `players/${capturedProjUid}/projects/${pid}`);
            }
          };

          for (const p of projectsRef.current) {
            if (p.status === 'active') {
              const curLive = Math.max(p.progressMs, projLiveRef.current[p.id] || 0);
              const alreadyDoneLocally = curLive >= p.t.dur && p.paid >= PROJECT_STAGES;
              if (alreadyDoneLocally) {
                const lastSync = projLastSyncRef.current[p.id] || 0;
                if (now - lastSync >= 10_000 && !projBusyRef.current.has(p.id)) {
                  projLastSyncRef.current[p.id] = now;
                  projBusyRef.current.add(p.id);
                  void finishGovProject(capturedProjUid, p.id, 'done', p.t.dur)
                    .catch((err) => onProjWriteErr(p.id, err))
                    .finally(() => projBusyRef.current.delete(p.id));
                }
              } else if (
                serverTimeVerifiedRef.current &&
                !p.pending &&
                p.st > 0 &&
                nowSrv >= p.dl &&
                now - (projStartedLocalAtRef.current[p.id] || 0) >= 30_000
              ) {
                if (!projBusyRef.current.has(p.id)) {
                  projBusyRef.current.add(p.id);
                  void finishGovProject(capturedProjUid, p.id, 'failed')
                    .catch((err) => onProjWriteErr(p.id, err))
                    .finally(() => projBusyRef.current.delete(p.id));
                }
              } else if (isUserActive && !p.pending) {
                const capMs = Math.floor((p.t.dur * p.paid) / PROJECT_STAGES);
                if (curLive < capMs) {
                  const nextMs = Math.min(capMs, curLive + stepMs);
                  projLiveRef.current[p.id] = nextMs;
                  liveDirty = true;
                  if (nextMs >= p.t.dur && p.paid >= PROJECT_STAGES && !projBusyRef.current.has(p.id)) {
                    projLastSyncRef.current[p.id] = now;
                    projBusyRef.current.add(p.id);
                    void finishGovProject(capturedProjUid, p.id, 'done', p.t.dur)
                      .catch((err) => onProjWriteErr(p.id, err))
                      .finally(() => projBusyRef.current.delete(p.id));
                  } else {
                    const lastSync = projLastSyncRef.current[p.id] || 0;
                    const hitStageCap = nextMs >= capMs && p.progressMs < capMs;
                    if ((hitStageCap || now - lastSync >= 60_000) && !projBusyRef.current.has(p.id)) {
                      projLastSyncRef.current[p.id] = now;
                      projBusyRef.current.add(p.id);
                      void tickGovProject(capturedProjUid, p.id, nextMs)
                        .catch((err) => onProjWriteErr(p.id, err))
                        .finally(() => projBusyRef.current.delete(p.id));
                    }
                  }
                } else if (p.progressMs < capMs && p.paid < PROJECT_STAGES && !projBusyRef.current.has(p.id)) {
                  projLastSyncRef.current[p.id] = now;
                  projBusyRef.current.add(p.id);
                  void tickGovProject(capturedProjUid, p.id, capMs)
                    .catch((err) => onProjWriteErr(p.id, err))
                    .finally(() => projBusyRef.current.delete(p.id));
                }
              }
            } else if (
              !p.claimed &&
              !projClaimedLocalRef.current.has(p.id) &&
              (p.status === 'done' || p.status === 'failed')
            ) {
              if (!projBusyRef.current.has(p.id)) {
                projBusyRef.current.add(p.id);
                void claimGovProject(capturedProjUid, p.id)
                  .then((resStatus) => {
                    if (!isSessionStillValid(uidRef.current, capturedProjUid, authSeqRef.current, capturedProjSeq)) {
                      return;
                    }
                    if (resStatus) projClaimedLocalRef.current.add(p.id);
                    if (resStatus === 'done') {
                      const early = p.rs > 0 && p.dl > p.st && (p.dl - p.rs) / (p.dl - p.st) > 0.5;
                      const profit = Math.ceil(p.t.cost * 0.4 * (early ? 1.5 : 1));
                      const cashReward = p.t.cost + profit;
                      const applyDoneReward = (s: GameState): GameState => ({
                        ...s,
                        cash: Math.min(1e13, s.cash + cashReward),
                        hap: Math.min(100, s.hap + 3),
                        gx: {
                          ...s.gx,
                          pb: Math.min(0.4, (s.gx.pb || 0) + p.t.pb),
                          ph: Math.min(16, (s.gx.ph || 0) + p.t.ph),
                          log: [
                            `${p.t.n} completed${early ? ' EARLY' : ''}! +₨ ${formatNumber(cashReward)}`,
                            ...s.gx.log,
                          ].slice(0, 8),
                        },
                      });
                      const nextSnap = applyDoneReward(stateRef.current);
                      stateRef.current = nextSnap;
                      saveLocal(nextSnap, capturedProjUid);
                      setState(applyDoneReward);
                      addToast(`${p.t.n} finished! +₨ ${formatNumber(cashReward)}`);
                      scheduleCloudSync(150);
                    } else if (resStatus === 'failed') {
                      const refund = Math.ceil((p.t.cost / PROJECT_STAGES) * p.paid * 0.75);
                      const applyFailedRefund = (s: GameState): GameState => ({
                        ...s,
                        cash: Math.min(1e13, s.cash + refund),
                        gx: {
                          ...s.gx,
                          log: [`${p.t.n} missed deadline (75% refunded)`, ...s.gx.log].slice(0, 8),
                        },
                      });
                      const nextSnap = applyFailedRefund(stateRef.current);
                      stateRef.current = nextSnap;
                      saveLocal(nextSnap, capturedProjUid);
                      setState(applyFailedRefund);
                      addToast(`${p.t.n} missed deadline — ₨ ${formatNumber(refund)} refunded`);
                      scheduleCloudSync(150);
                    }
                  })
                  .catch((err) => onProjWriteErr(p.id, err))
                  .finally(() => projBusyRef.current.delete(p.id));
              }
            }
          }
          if (liveDirty && isSessionStillValid(uidRef.current, capturedProjUid, authSeqRef.current, capturedProjSeq)) {
            setLiveProjectProgress({ ...projLiveRef.current });
          }
        }
      }, 1000);

      return () => {
        lastTickAtRef.current = 0;
        window.clearInterval(iv);
      };
    }, [
      mandatoryUpdateLocked,
      gateOpen,
      otherTabLocked,
      kicked,
      authResolved,
      needsOnboarding,
      uid,
      cloudReady,
      addToast,
      saveLocal,
      scheduleSaveLocal,
      performCloudSync,
      refreshCloudStatus,
      scheduleCloudSync,
      getWriteQueue,
      handleKicked,
      applyEconomyRestrictionFromServer,
      reconcileServerThemeTrialFromSnapshot,
      updateServerOffset,
    ]);

  // Helper to commit state + persist + sync without double-invoking updater
  const updateState = useCallback(
    (updater: (prev: GameState) => GameState, syncDelay = SYNC_COALESCE_DEBOUNCE_MS) => {
      if (isGameplayBlocked()) return;
      const targetUid = uidRef.current;
      const immediateNext = updater(stateRef.current);
      stateRef.current = immediateNext;
      saveLocal(immediateNext, targetUid);
      setState(immediateNext);
      scheduleCloudSync(syncDelay);
    },
    [isGameplayBlocked, saveLocal, scheduleCloudSync],
  );

  // Actions (all mutations validate atomically against both live stateRef and functional React prev)
  const handleCollectTax = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      recordGenuineActivity();
      if (isGameplayBlocked()) return;
      if (isEconomyEarningRestricted()) {
        addToast(economyRestrictionRef.current?.reason || 'Tax & mining collection paused during 30m safeguard.');
        return;
      }
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const rolls = [Math.random(), Math.random(), Math.random(), Math.random()];
      const makeRng = () => {
        let i = 0;
        return () => rolls[i++ % rolls.length];
      };
      const res = applyCollectTax(stateRef.current, tradeTier, nowSrv, makeRng());
      if (!res.ok) {
        addToast('Tax pool is empty — wait a moment!');
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('coin', !!res.state.set.sfx);
      triggerBuzz(14, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(`+₨ ${formatNumber(res.collected)}`, rect.left + rect.width / 2, rect.top, '#3fe0b0');

      setState((prev) => {
        const recheck = applyCollectTax(prev, tradeTier, nowSrv, makeRng());
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);

      if (res.bonusApplied) {
        addToast(`Tax Surge added +₨ ${formatNumber(res.bonusAmount)}!`);
      }
      if (res.portDrop.gems > 0) {
        addToast(`Trade Port Export: +${res.portDrop.gems} Diamond!`);
      } else if (res.portDrop.sticker) {
        addToast(`Trade Port Export: ${res.portDrop.sticker.n} sticker!`);
      }
    },
    [isGameplayBlocked, isEconomyEarningRestricted, recordGenuineActivity, tradeTier, addToast, spawnFloat, saveLocal, scheduleCloudSync],
  );

  const handleActivateGemBoost = useCallback(() => {
    if (isGameplayBlocked()) return;
    const res = applyActivateGemBoost(stateRef.current);
    if (!res.ok) return;
    stateRef.current = res.state;
    saveLocal(res.state);
    playSfx('buy', !!res.state.set.sfx);
    triggerBuzz(18, !!res.state.set.vib);
    setState((prev) => {
      const recheck = applyActivateGemBoost(prev);
      return recheck.ok ? recheck.state : prev;
    });
    scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
    addToast('×2 Boost active for 30s!');
  }, [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync]);

  const handleSelectBuilding = useCallback((id: string | null) => {
    setSelectedBuildingId(id);
  }, []);

  const handleFocusBuilding = useCallback((id: string) => {
    focusSeqRef.current += 1;
    setSelectedBuildingId(id);
    setFocusRequest({ id, seq: focusSeqRef.current });
    setTab('build');
  }, []);

  const handleBuyBuilding = useCallback(
    (id: string, qty: 1 | 5, e?: React.MouseEvent<HTMLButtonElement>) => {
      if (isGameplayBlocked()) return;
      const def = BUILDINGS.find((b) => b.id === id);
      if (!def) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyBuyBuilding(stateRef.current, id, qty, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }

      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('buy', !!res.state.set.sfx);
      triggerBuzz(15, !!res.state.set.vib);
      const rect = e?.currentTarget?.getBoundingClientRect();
      const fxX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const fxY = rect ? rect.top : 220;
      if (res.instant) {
        spawnFloat(`${def.n} Lv ${res.newCount}`, fxX, fxY, '#ffc23d');
      } else {
        spawnFloat(`Queued · ${res.durationSec}s`, fxX, fxY, '#5ccbff');
        addToast(`Construction started: ${def.n}${qty > 1 ? ` ×${qty}` : ''} (${res.durationSec}s)`);
      }

      setState((prev) => {
        const recheck = applyBuyBuilding(prev, id, qty, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_COALESCE_DEBOUNCE_MS);
    },
    [isGameplayBlocked, addToast, spawnFloat, saveLocal, scheduleCloudSync],
  );

  const handleDemolishBuilding = useCallback(
    (id: string, qty: 1 | 5) => {
      if (isGameplayBlocked()) return;
      const def = BUILDINGS.find((b) => b.id === id);
      if (!def) return;
      const res = applyDemolishBuilding(stateRef.current, id, qty);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('buy', !!res.state.set.sfx);
      triggerBuzz(14, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyDemolishBuilding(prev, id, qty);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_COALESCE_DEBOUNCE_MS);
      addToast(`Demolished ${def.n} (+₨ ${formatNumber(res.refund)} refund)`);
    },
    [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync],
  );

  const handleSetBuildingPolicy = useCallback(
    (id: string, policyId: BuildingPolicyId) => {
      if (isGameplayBlocked()) return;
      const def = BUILDINGS.find((b) => b.id === id);
      const res = applySetBuildingPolicy(stateRef.current, id, policyId);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(14, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applySetBuildingPolicy(prev, id, policyId);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast(`Updated policy for ${def?.n || id}!`);
    },
    [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync],
  );

  const handleChangeTimeMode = useCallback(
    (mode: CityTimeMode) => {
      updateState((prev) => ({ ...prev, cityTimeMode: mode }), 2500);
    },
    [updateState],
  );

  const handleChangeWeather = useCallback(
    (mode: CityWeatherMode) => {
      updateState((prev) => ({ ...prev, cityWeather: mode }), 2500);
    },
    [updateState],
  );

  const handleFixInfra = useCallback(
    (key: string, full: boolean) => {
      if (isGameplayBlocked()) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyFixInfra(stateRef.current, key, full, nowSrv);
      if (!res.ok) return;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('buy', !!res.state.set.sfx);
      setState((prev) => {
        const recheck = applyFixInfra(prev, key, full, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast('Infrastructure repaired!');
    },
    [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync],
  );

  const handleUpgradeBuilding = useCallback(
    (id: string) => {
      if (isGameplayBlocked()) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const def = BUILDINGS.find((b) => b.id === id);
      const res = applyStartBuildingUpgrade(stateRef.current, id, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('buy', !!res.state.set.sfx);
      triggerBuzz(15, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyStartBuildingUpgrade(prev, id, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_COALESCE_DEBOUNCE_MS);
      const durText = res.slot ? `${res.slot.totalSec}s` : '';
      const targetLvl = res.slot ? `Lv ${res.slot.toLevel}` : '';
      addToast(`Upgrading ${def?.n || id} to ${targetLvl} (${durText})!`);
    },
    [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync],
  );

  const handleUnlockTech = useCallback(
    (techId: string, e: React.MouseEvent<HTMLButtonElement>) => {
      if (isGameplayBlocked()) return;
      const tDef = TECH_TREE.find((x) => x.id === techId);
      if (!tDef) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyUnlockTech(stateRef.current, techId, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(tDef.n, rect.left + rect.width / 2, rect.top, '#a88bff');
      setState((prev) => {
        const recheck = applyUnlockTech(prev, techId, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast(`Researched ${tDef.n}!`);
    },
    [isGameplayBlocked, addToast, spawnFloat, saveLocal, scheduleCloudSync],
  );

  const handleStartResearch = useCallback(
    (techId: string, e: React.MouseEvent<HTMLButtonElement>) => {
      if (isGameplayBlocked()) return;
      const tDef = TECH_TREE.find((x) => x.id === techId);
      if (!tDef) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyStartResearch(stateRef.current, techId, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('buy', !!res.state.set.sfx);
      triggerBuzz(16, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(`${tDef.n} (${res.durSec}s)`, rect.left + rect.width / 2, rect.top, '#a88bff');
      setState((prev) => {
        const recheck = applyStartResearch(prev, techId, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast(`Research started: ${tDef.n} (${res.durSec}s)`);
    },
    [isGameplayBlocked, addToast, spawnFloat, saveLocal, scheduleCloudSync],
  );

  const handleStartLocalMegaProject = useCallback(
    (type: ProjectType) => {
      if (isGameplayBlocked()) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const def = GX_PROJECT_TYPES[type];
      const res = applyStartLocalMegaProject(stateRef.current, type, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('buy', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyStartLocalMegaProject(prev, type, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast(`Mega Project launched: ${def?.n || type}!`);
    },
    [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync],
  );

  const handleClaimLocalMegaProject = useCallback(
    (projectId: string) => {
      if (isGameplayBlocked()) return;
      if (isEconomyEarningRestricted()) {
        addToast(economyRestrictionRef.current?.reason || 'Project reward claims paused during 30m safeguard.');
        return;
      }
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = claimLocalMegaProject(stateRef.current, projectId, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(22, !!res.state.set.vib);
      setState((prev) => {
        const recheck = claimLocalMegaProject(prev, projectId, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast(`Mega Project completed! +₨ ${formatNumber(res.coinsAdded)} & +${res.gemsAdded} Diamonds`);
    },
    [isGameplayBlocked, isEconomyEarningRestricted, addToast, saveLocal, scheduleCloudSync],
  );

  const handleAdvanceLocalMegaProjectStage = useCallback(
    (projectId: string) => {
      if (isGameplayBlocked()) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyAdvanceLocalMegaProjectStage(stateRef.current, projectId, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('buy', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyAdvanceLocalMegaProjectStage(prev, projectId, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast(`Mega Project advanced to Stage ${res.nextStage}!`);
    },
    [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync],
  );

  const handleClaimLocalMegaProjectStageMilestone = useCallback(
    (projectId: string) => {
      if (isGameplayBlocked()) return;
      if (isEconomyEarningRestricted()) {
        addToast(economyRestrictionRef.current?.reason || 'Stage milestone claims paused during 30m safeguard.');
        return;
      }
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = claimLocalMegaProjectStageMilestone(stateRef.current, projectId, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('coin', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      setState((prev) => {
        const recheck = claimLocalMegaProjectStageMilestone(prev, projectId, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast(`Stage ${res.stage} milestone claimed! +₨ ${formatNumber(res.coinsAdded)} & +${res.gemsAdded} Diamonds`);
    },
    [isGameplayBlocked, isEconomyEarningRestricted, addToast, saveLocal, scheduleCloudSync],
  );

  const handleBorrowBond = useCallback(
    (amount: number) => {
      if (isGameplayBlocked()) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const snap = computeEconomySnapshot(stateRef.current, { nowMs: nowSrv });
      const res = applyBorrowBond(stateRef.current, amount, snap.realGdp, snap.stabilityScore ?? 65);
      addToast(res.msg);
      if (!res.ok) return;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('coin', !!res.state.set.sfx);
      triggerBuzz(16, !!res.state.set.vib);
      setState((prev) => {
        const pSnap = computeEconomySnapshot(prev, { nowMs: nowSrv });
        const recheck = applyBorrowBond(prev, amount, pSnap.realGdp, pSnap.stabilityScore ?? 65);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
    },
    [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync],
  );

  const handleRepayBond = useCallback(
    (amount: number) => {
      if (isGameplayBlocked()) return;
      const res = applyRepayBond(stateRef.current, amount);
      addToast(res.msg);
      if (!res.ok) return;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('buy', !!res.state.set.sfx);
      triggerBuzz(16, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyRepayBond(prev, amount);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
    },
    [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync],
  );

  const handleSendEnvoy = useCallback(
    (partnerCode: string) => {
      if (isGameplayBlocked()) return;
      const res = applyDiplomacyEnvoy(stateRef.current, partnerCode);
      addToast(res.msg);
      if (!res.ok) return;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('buy', !!res.state.set.sfx);
      triggerBuzz(14, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyDiplomacyEnvoy(prev, partnerCode);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
    },
    [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync],
  );

  const handleSignTreaty = useCallback(
    (treatyId: string) => {
      if (isGameplayBlocked()) return;
      const res = applyDiplomacyTreaty(stateRef.current, treatyId);
      addToast(res.msg);
      if (!res.ok) return;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyDiplomacyTreaty(prev, treatyId);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
    },
    [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync],
  );

  const handleResolveDynamicEvent = useCallback(
    (choiceIdx: 0 | 1) => {
      if (isGameplayBlocked()) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyResolveDynamicEvent(stateRef.current, choiceIdx, nowSrv);
      addToast(res.msg);
      if (!res.ok) return;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyResolveDynamicEvent(prev, choiceIdx, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
    },
    [isGameplayBlocked, addToast, saveLocal, scheduleCloudSync],
  );

  const handleBuyStickerWithDiamonds = useCallback(
    (stickerId: string) => {
      const lockKey = `stk_unlock_${stickerId}`;
      if (isGameplayBlocked() || rewardClaimBusyRef.current.has(lockKey)) return;
      const res = applyBuyStickerWithDiamonds(stateRef.current, stickerId);
      if (!res.ok || !res.sticker) {
        if (res.reason) addToast(res.reason);
        return;
      }
      rewardClaimBusyRef.current.add(lockKey);
      const preOptimisticState = stateRef.current;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyBuyStickerWithDiamonds(prev, stickerId);
        return recheck.ok ? recheck.state : prev;
      });
      addToast(`Unlocked ${res.sticker.n} Sticker (−${res.cost} Diamonds)!`);
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await purchaseStickerOnline({
              mode: 'diamond_unlock',
              stickerId,
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              const patched: GameState = {
                ...stateRef.current,
                ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                ...(srv.nextStk ? { stk: srv.nextStk } : {}),
              };
              stateRef.current = patched;
              saveLocal(patched, currentUid);
              setState((prev) => ({
                ...prev,
                ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                ...(srv.nextStk ? { stk: srv.nextStk } : {}),
              }));
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Sticker unlock rejected by server.',
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Sticker unlock could not be verified.',
              );
            }
          })
          .finally(() => {
            rewardClaimBusyRef.current.delete(lockKey);
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => rewardClaimBusyRef.current.delete(lockKey));
      }
    },
    [
      isGameplayBlocked,
      addToast,
      saveLocal,
      scheduleCloudSync,
      getWriteQueue,
      rollbackOptimisticMutation,
      refreshCloudStatus,
    ],
  );

  const handleStartProject = useCallback(
    async (type: ProjectType) => {
      if (isGameplayBlocked()) return;
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (!currentUid || !cloudReadyRef.current || projCreatingRef.current) return;
      const pendingNewCount = Array.from(justCreatedProjIdsRef.current).filter(
        (id) => !projectsRef.current.some((p) => p.id === id),
      ).length;
      const activeCount = projectsRef.current.filter((p) => p.status === 'active').length + pendingNewCount;
      if (activeCount >= 3) {
        addToast('Max 3 active projects at once.');
        return;
      }
      const def = GX_PROJECT_TYPES[type];
      const stageCost = Math.ceil(def.cost / PROJECT_STAGES);
      if (!Number.isFinite(stateRef.current.cash) || stateRef.current.cash < stageCost) {
        addToast('Not enough cash for Stage 1.');
        return;
      }
      projCreatingRef.current = true;
      // Deduct optimistically so the same cash cannot be concurrently spent while awaiting Firestore
      updateState((prev) => ({ ...prev, cash: Math.max(0, prev.cash - stageCost) }), SYNC_IMMEDIATE_DELAY_MS);
      try {
        await createGovProject(currentUid, type, (newId) => {
          if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
            justCreatedProjIdsRef.current.add(newId);
            projStartedLocalAtRef.current[newId] = Date.now();
          }
        });
        if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return;
        playSfx('buy', !!stateRef.current.set.sfx);
        addToast(`Started ${def.n}!`);
      } catch (err) {
        if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return;
        updateState((prev) => ({ ...prev, cash: Math.min(1e13, prev.cash + stageCost) }), SYNC_IMMEDIATE_DELAY_MS);
        recordFirestoreError(err, OperationType.CREATE, `players/${currentUid}/projects`);
        addToast(formatFirebaseError(err));
      } finally {
        if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
          projCreatingRef.current = false;
        }
      }
    },
    [addToast, isGameplayBlocked, updateState],
  );

  const handlePayProjectStage = useCallback(
    async (projectId: string) => {
      if (isGameplayBlocked()) return;
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (!currentUid || !cloudReadyRef.current || projPayBusyRef.current.has(projectId)) return;
      const proj = projectsRef.current.find((p) => p.id === projectId);
      if (!proj || proj.status !== 'active' || proj.paid >= PROJECT_STAGES) return;
      const stageCost = Math.ceil(proj.t.cost / PROJECT_STAGES);
      if (!Number.isFinite(stateRef.current.cash) || stateRef.current.cash < stageCost) {
        addToast('Not enough cash for next stage.');
        return;
      }
      projPayBusyRef.current.add(projectId);
      updateState((prev) => ({ ...prev, cash: Math.max(0, prev.cash - stageCost) }), SYNC_IMMEDIATE_DELAY_MS);
      try {
        await payGovProjectStage(currentUid, projectId, proj.paid);
        if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return;
        playSfx('buy', !!stateRef.current.set.sfx);
        addToast(`Paid stage ${proj.paid + 1}/${PROJECT_STAGES}`);
      } catch (err) {
        if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return;
        updateState((prev) => ({ ...prev, cash: Math.min(1e13, prev.cash + stageCost) }), SYNC_IMMEDIATE_DELAY_MS);
        recordFirestoreError(err, OperationType.UPDATE, `players/${currentUid}/projects/${projectId}`);
        addToast(formatFirebaseError(err));
      } finally {
        if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
          projPayBusyRef.current.delete(projectId);
        }
      }
    },
    [addToast, isGameplayBlocked, updateState],
  );

  const handleCommitFiscalReform = useCallback(
    (draft: Partial<Record<keyof GameState, number>>): boolean => {
      if (isGameplayBlocked()) return false;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyCommitFiscalReform(stateRef.current, draft, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return false;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('buy', !!res.state.set.sfx);
      triggerBuzz(14, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyCommitFiscalReform(prev, draft, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast(`Fiscal reform enacted (−₨ ${formatNumber(res.cost)})!`);
      return true;
    },
    [addToast, isGameplayBlocked, saveLocal, scheduleCloudSync],
  );

  const handleChangePolicyStance = useCallback(
    (catId: PolicyCategoryId, stance: 0 | 1 | 2) => {
      if (isGameplayBlocked()) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyChangePolicyStance(stateRef.current, catId, stance, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(16, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyChangePolicyStance(prev, catId, stance, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast(`Policy enacted: ${res.label || catId}`);
    },
    [addToast, isGameplayBlocked, saveLocal, scheduleCloudSync],
  );

  const handleChangeGov = useCallback(
    (govId: string) => {
      if (isGameplayBlocked()) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyChangeGov(stateRef.current, govId, nowSrv);
      if (!res.ok || !res.govName) return;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      setState((prev) => {
        const recheck = applyChangeGov(prev, govId, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast(`Switched government to ${res.govName}!`);
    },
    [addToast, isGameplayBlocked, saveLocal, scheduleCloudSync],
  );

  const handleFuseSticker = useCallback(
    (stickerId: string) => {
      if (isGameplayBlocked()) return;
      const roll = Math.random();
      const res = fuseSticker(stateRef.current, stickerId, () => roll);
      if (!res.ok || !res.granted) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(20, !!res.state.set.vib);
      setState((prev) => {
        const recheck = fuseSticker(prev, stickerId, () => roll);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      setDialog({
        title: 'Sticker Fused!',
        body: (
          <div className="stkcard big">
            <StickerArt id={res.granted.id} size={40} />
            <span className="stk-n">{res.granted.n}</span>
            <span className="stk-r" style={{ color: '#ffc93c' }}>
              <RarityStars filled={res.granted.r} size={12} color="#ffc93c" />
            </span>
          </div>
        ),
        actions: [{ label: 'Awesome', variant: 'gold', onClick: () => setDialog(null) }],
      });
    },
    [addToast, isGameplayBlocked, saveLocal, scheduleCloudSync],
  );

  const handleBuyStickerCrate = useCallback(
    (kind: 'cash' | 'gems', e: React.MouseEvent<HTMLButtonElement>) => {
      const lockKey = `stk_crate_${kind}`;
      if (isGameplayBlocked() || rewardClaimBusyRef.current.has(lockKey)) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const rolls = [Math.random(), Math.random(), Math.random(), Math.random()];
      const makeRng = () => {
        let i = 0;
        return () => rolls[i++ % rolls.length];
      };
      const res = buyStickerCrate(stateRef.current, kind, nowSrv, makeRng());
      if (!res.ok || res.granted.length === 0) {
        if (res.reason) addToast(res.reason);
        return;
      }
      rewardClaimBusyRef.current.add(lockKey);
      const preOptimisticState = stateRef.current;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(`+${res.granted.length} Sticker`, rect.left + rect.width / 2, rect.top, '#ffc23d');
      setState((prev) => {
        const recheck = buyStickerCrate(prev, kind, nowSrv, makeRng());
        return recheck.ok ? recheck.state : prev;
      });
      setDialog({
        title: kind === 'gems' ? 'Royal Crate Opened!' : 'Standard Crate Opened!',
        body: (
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            {res.granted.map((st, idx) => (
              <div key={`${st.id}_${idx}`} className="stkcard" style={{ minWidth: 120 }}>
                <StickerArt id={st.id} size={36} />
                <span className="stk-n">{st.n}</span>
                <span className="stk-r" style={{ color: '#ffc93c' }}>
                  <RarityStars filled={st.r} size={11} color="#ffc93c" />
                </span>
              </div>
            ))}
          </div>
        ),
        actions: [{ label: 'Collect', variant: 'gold', onClick: () => setDialog(null) }],
      });
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await purchaseStickerOnline({
              mode: kind === 'gems' ? 'crate_gems' : 'crate_cash',
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              const patched: GameState = {
                ...stateRef.current,
                ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                ...(typeof srv.crateCd === 'number' ? { crateCd: srv.crateCd } : {}),
                ...(srv.nextStk ? { stk: srv.nextStk } : {}),
              };
              stateRef.current = patched;
              saveLocal(patched, currentUid);
              setState((prev) => ({
                ...prev,
                ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                ...(typeof srv.crateCd === 'number' ? { crateCd: srv.crateCd } : {}),
                ...(srv.nextStk ? { stk: srv.nextStk } : {}),
              }));
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Sticker crate purchase rejected by server.',
                () => setDialog(null),
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Sticker crate purchase could not be verified.',
                () => setDialog(null),
              );
            }
          })
          .finally(() => {
            rewardClaimBusyRef.current.delete(lockKey);
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => rewardClaimBusyRef.current.delete(lockKey));
      }
    },
    [
      addToast,
      isGameplayBlocked,
      spawnFloat,
      saveLocal,
      scheduleCloudSync,
      getWriteQueue,
      rollbackOptimisticMutation,
      refreshCloudStatus,
    ],
  );

  const handleClaimDailySlot = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (isGameplayBlocked() || rewardClaimBusyRef.current.has('daily_slot')) return;
      if (isEconomyEarningRestricted()) {
        addToast(economyRestrictionRef.current?.reason || 'Reward claims paused during 30m safeguard.');
        return;
      }
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const roll = Math.random();
      const res = applyClaimDailySlot(stateRef.current, nowSrv, () => roll);
      if (!res.ok || !res.slot) {
        if (res.reason) addToast(res.reason);
        return;
      }
      rewardClaimBusyRef.current.add('daily_slot');
      setClaimingRewardId('daily_slot');
      const preOptimisticState = stateRef.current;
      const daySlotId = `day_${res.slot.day}`;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(
        `+${res.diamondsAdded} Diamonds`,
        rect.left + rect.width / 2,
        rect.top,
        '#5ccbff',
      );
      setState((prev) => {
        const recheck = applyClaimDailySlot(prev, nowSrv, () => roll);
        return recheck.ok ? recheck.state : prev;
      });
      addToast(
        `Day ${res.slot.day} claimed! +${formatCoinsCompact(res.coinsAdded)} Coins & +${res.diamondsAdded} Diamonds${
          res.sticker ? ` · ${res.sticker.n}` : ''
        }`,
      );
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await claimRewardOnline({
              kind: 'daily_slot',
              rewardId: daySlotId,
              periodKey: dayKeyFor(nowSrv),
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              if (typeof srv.nextCash === 'number' || typeof srv.nextGems === 'number' || srv.nextStk) {
                const patched: GameState = {
                  ...stateRef.current,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                  ...(srv.nextStk ? { stk: srv.nextStk } : {}),
                };
                stateRef.current = patched;
                saveLocal(patched, currentUid);
                setState((prev) => ({
                  ...prev,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                  ...(srv.nextStk ? { stk: srv.nextStk } : {}),
                }));
              }
              mergeClaimRecordAndKeys(
                srv.canonicalRewardKey ? [srv.canonicalRewardKey] : undefined,
                srv.claimRecord,
              );
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              if (srv.code === 'ECONOMY_RESTRICTED' && srv.restriction) {
                applyEconomyRestrictionFromServer(srv.restriction);
              }
              if (srv.code === 'ALREADY_CLAIMED') {
                void refreshPermanentClaimHistory(currentUid, capturedSeq);
              }
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Daily reward claim rejected by server.',
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Daily reward claim could not be verified.',
              );
            }
          })
          .finally(() => {
            rewardClaimBusyRef.current.delete('daily_slot');
            setClaimingRewardId((cur) => (cur === 'daily_slot' ? null : cur));
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => {
          rewardClaimBusyRef.current.delete('daily_slot');
          setClaimingRewardId((cur) => (cur === 'daily_slot' ? null : cur));
        });
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      mergeClaimRecordAndKeys,
      rollbackOptimisticMutation,
      refreshCloudStatus,
      refreshPermanentClaimHistory,
      saveLocal,
      scheduleCloudSync,
      spawnFloat,
    ],
  );

  const handleTogglePreviewCosmetic = useCallback((item: CosmeticItemDef) => {
    setPreviewLoadout((prev) => toggleItemInPreviewLoadout(prev, item));
  }, []);

  const handleCancelCosmeticPreview = useCallback(() => {
    setPreviewLoadout({});
  }, []);

  const handleResetCosmeticPreview = useCallback(() => {
    setPreviewLoadout({});
    if (isGameplayBlocked()) return;
    const prevTrial = stateRef.current.themeTrial
      ? { ...stateRef.current.themeTrial, paused: true }
      : stateRef.current.themeTrial;
    const nextState: GameState = {
      ...stateRef.current,
      cosEq: {},
      theme: 'midnight_galaxy',
      ...(prevTrial !== undefined ? { themeTrial: prevTrial } : {}),
    };
    stateRef.current = nextState;
    saveLocal(nextState);
    syncLocalPubCosmetics(nextState);
    setState((prev) => ({
      ...prev,
      cosEq: {},
      theme: 'midnight_galaxy',
      ...(prev.themeTrial ? { themeTrial: { ...prev.themeTrial, paused: true } } : {}),
    }));
    scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
    addToast('Identity & theme reset to Default (Midnight Galaxy).');
  }, [addToast, isGameplayBlocked, saveLocal, scheduleCloudSync, syncLocalPubCosmetics]);

  const handlePreviewLandmarkInCity = useCallback((asset: DiamondAssetDef) => {
    setPreviewLoadout((prev) => ({
      ...prev,
      landmarkId: asset.id,
      focusItemId: asset.id,
    }));
    landmarkFocusSeqRef.current += 1;
    setLandmarkFocusRequest({ id: asset.id, seq: landmarkFocusSeqRef.current });
    setTab('build');
    addToast(`Previewing ${asset.name} in your 3D Capital!`);
  }, [addToast]);

  const handleBuyCosmeticItem = useCallback(
    (itemId: string) => {
      if (isGameplayBlocked() || cosmeticBuyBusyRef.current) return;
      const res = applyBuyCosmeticItem(stateRef.current, itemId, true);
      if (!res.ok || !res.item) {
        if (res.reason) addToast(res.reason);
        return;
      }
      cosmeticBuyBusyRef.current = true;
      const preOptimisticState = stateRef.current;
      stateRef.current = res.state;
      saveLocal(res.state);
      syncLocalPubCosmetics(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(20, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyBuyCosmeticItem(prev, itemId, true);
        return recheck.ok ? recheck.state : prev;
      });
      setPreviewLoadout((prev) => {
        const next = { ...prev };
        if (res.item?.category === 'profile_effect') delete next.frame;
        if (res.item?.category === 'name_effect') delete next.nameEffect;
        if (res.item?.category === 'badge') delete next.badge;
        if (res.item?.category === 'animation') delete next.anim;
        if (res.item?.category === 'theme') delete next.themeId;
        if (res.item?.category === 'diamond_asset') delete next.landmarkId;
        if (next.focusItemId === itemId) delete next.focusItemId;
        return next;
      });
      setUnlockModal({
        title: res.item.name,
        subtitle: `${res.item.rarity} exclusive unlocked and applied to your nation identity.`,
        icon: res.item.id,
        rarityLabel: res.item.rarity,
        rewardSummary: `${res.item.previewTag} · ${res.item.desc}`,
        accentColor: res.item.accentColor,
      });
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await purchaseCosmeticOnline({
              itemId,
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.serverNowMs === 'number' && srv.serverNowMs > 0) {
                updateServerOffset(srv.serverNowMs);
              }
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              if (
                typeof srv.nextCash === 'number' ||
                typeof srv.nextGems === 'number' ||
                srv.nextCos ||
                srv.nextCosEq ||
                srv.nextTheme ||
                srv.nextThemeTrial !== undefined
              ) {
                const patched: GameState = {
                  ...stateRef.current,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                  ...(srv.nextCos ? { cos: srv.nextCos } : {}),
                  ...(srv.nextCosEq ? { cosEq: srv.nextCosEq } : {}),
                  ...(srv.nextTheme ? { theme: srv.nextTheme } : {}),
                  ...(srv.nextThemeTrial !== undefined ? { themeTrial: srv.nextThemeTrial } : {}),
                };
                stateRef.current = patched;
                saveLocal(patched, currentUid);
                syncLocalPubCosmetics(patched);
                setState((prev) => ({
                  ...prev,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                  ...(srv.nextCos ? { cos: srv.nextCos } : {}),
                  ...(srv.nextCosEq ? { cosEq: srv.nextCosEq } : {}),
                  ...(srv.nextTheme ? { theme: srv.nextTheme } : {}),
                  ...(srv.nextThemeTrial !== undefined ? { themeTrial: srv.nextThemeTrial } : {}),
                }));
              }
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Cosmetic purchase rejected by server.',
                (restored) => {
                  syncLocalPubCosmetics(restored);
                  setUnlockModal(null);
                },
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Cosmetic purchase could not be verified.',
                (restored) => {
                  syncLocalPubCosmetics(restored);
                  setUnlockModal(null);
                },
              );
            }
          })
          .finally(() => {
            cosmeticBuyBusyRef.current = false;
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => {
          cosmeticBuyBusyRef.current = false;
        });
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      rollbackOptimisticMutation,
      refreshCloudStatus,
      saveLocal,
      scheduleCloudSync,
      syncLocalPubCosmetics,
      updateServerOffset,
    ],
  );

  const handleBuyCosmeticBundle = useCallback(
    (bundleId: string) => {
      if (isGameplayBlocked() || cosmeticBuyBusyRef.current) return;
      const res = applyBuyCosmeticBundle(stateRef.current, bundleId, true);
      if (!res.ok || !res.bundle) {
        if (res.reason) addToast(res.reason);
        return;
      }
      cosmeticBuyBusyRef.current = true;
      const preOptimisticState = stateRef.current;
      stateRef.current = res.state;
      saveLocal(res.state);
      syncLocalPubCosmetics(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(22, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyBuyCosmeticBundle(prev, bundleId, true);
        return recheck.ok ? recheck.state : prev;
      });
      setPreviewLoadout({});
      setUnlockModal({
        title: res.bundle.name,
        subtitle: `${res.unlockedIds.length} exclusive items unlocked & equipped together!`,
        icon: 'bundle',
        rarityLabel: `${res.bundle.rarity} Collection`,
        rewardSummary: `${res.bundle.badgeText} · ${res.bundle.desc}`,
        accentColor: res.bundle.accentColor,
      });
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await purchaseBundleOnline({
              bundleId,
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.serverNowMs === 'number' && srv.serverNowMs > 0) {
                updateServerOffset(srv.serverNowMs);
              }
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              const patched: GameState = {
                ...stateRef.current,
                ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                ...(srv.nextCos ? { cos: srv.nextCos } : {}),
                ...(srv.nextCosEq ? { cosEq: srv.nextCosEq } : {}),
                ...(srv.nextTheme ? { theme: srv.nextTheme } : {}),
                ...(srv.nextThemeTrial !== undefined ? { themeTrial: srv.nextThemeTrial } : {}),
              };
              stateRef.current = patched;
              saveLocal(patched, currentUid);
              syncLocalPubCosmetics(patched);
              setState((prev) => ({
                ...prev,
                ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                ...(srv.nextCos ? { cos: srv.nextCos } : {}),
                ...(srv.nextCosEq ? { cosEq: srv.nextCosEq } : {}),
                ...(srv.nextTheme ? { theme: srv.nextTheme } : {}),
                ...(srv.nextThemeTrial !== undefined ? { themeTrial: srv.nextThemeTrial } : {}),
              }));
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Bundle purchase rejected by server.',
                (restored) => {
                  syncLocalPubCosmetics(restored);
                  setUnlockModal(null);
                },
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Bundle purchase could not be verified.',
                (restored) => {
                  syncLocalPubCosmetics(restored);
                  setUnlockModal(null);
                },
              );
            }
          })
          .finally(() => {
            cosmeticBuyBusyRef.current = false;
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => {
          cosmeticBuyBusyRef.current = false;
        });
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      rollbackOptimisticMutation,
      refreshCloudStatus,
      saveLocal,
      scheduleCloudSync,
      syncLocalPubCosmetics,
      updateServerOffset,
    ],
  );

  const handleEquipCosmetic = useCallback(
    (slot: keyof EquippedCosmetics, itemId: string | null) => {
      if (isGameplayBlocked()) return;
      const res = applyEquipCosmetic(stateRef.current, slot, itemId);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      syncLocalPubCosmetics(res.state);
      playSfx('buy', !!res.state.set.sfx);
      setState((prev) => {
        const recheck = applyEquipCosmetic(prev, slot, itemId);
        return recheck.ok ? recheck.state : prev;
      });
      setPreviewLoadout((prev) => {
        const next = { ...prev };
        delete next[slot];
        return next;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      if (itemId) {
        const def = getCosmeticDef(itemId);
        addToast(`${def?.name || 'Cosmetic'} equipped!`);
      } else {
        addToast('Cosmetic unequipped.');
      }
    },
    [addToast, isGameplayBlocked, saveLocal, scheduleCloudSync, syncLocalPubCosmetics],
  );

  const handleSelectTheme = useCallback(
    (themeId: GameThemeId) => {
      if (isGameplayBlocked()) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applySelectTheme(stateRef.current, themeId, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      setState((prev) => {
        const recheck = applySelectTheme(prev, themeId, Date.now() + serverOffsetMsRef.current);
        return recheck.ok ? recheck.state : prev;
      });
      setPreviewLoadout((prev) => {
        const next = { ...prev };
        delete next.themeId;
        return next;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      const def = getCosmeticDef(`theme_${themeId}`);
      addToast(`${def?.name || 'Theme'} active!`);
    },
    [addToast, isGameplayBlocked, saveLocal, scheduleCloudSync],
  );

  const handleStartThemeTrial = useCallback(
    (themeId: GameThemeId, durationKey: ThemeTrialDurationKey) => {
      if (isGameplayBlocked() || cosmeticBuyBusyRef.current) return;
      const currentUid = uidRef.current;
      if (currentUid && (!cloudReadyRef.current || !isOnlineRef.current)) {
        addToast('Connect to the internet to activate a theme trial.');
        return;
      }
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyStartThemeTrial(stateRef.current, themeId, durationKey, nowSrv);
      if (!res.ok || !res.trial) {
        if (res.reason) addToast(res.reason);
        return;
      }
      cosmeticBuyBusyRef.current = true;
      const preOptimisticState = stateRef.current;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(20, !!res.state.set.vib);
      setState((prev) => {
        const recheck = applyStartThemeTrial(prev, themeId, durationKey, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      setPreviewLoadout((prev) => {
        const next = { ...prev };
        delete next.themeId;
        if (next.focusItemId === `theme_${themeId}`) delete next.focusItemId;
        return next;
      });
      const themeDef = getCosmeticDef(`theme_${themeId}`);
      addToast(
        `${themeDef?.name || themeId} ${durationKey === '2h' ? '2h' : '3 Days'} trial activated!`,
      );

      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        const trialTxId = `trial_${themeId}_${durationKey}_${nowSrv}_${Math.random().toString(36).slice(2, 8)}`;
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await purchaseThemeTrialOnline({
              themeId,
              durationKey,
              sid: sidRef.current,
              txId: trialTxId,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.serverNowMs === 'number' && srv.serverNowMs > 0) {
                updateServerOffset(srv.serverNowMs);
              }
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              const patched: GameState = {
                ...stateRef.current,
                ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                ...(srv.nextTheme ? { theme: srv.nextTheme } : {}),
                ...(srv.nextThemeTrial !== undefined ? { themeTrial: srv.nextThemeTrial } : {}),
              };
              stateRef.current = patched;
              saveLocal(patched, currentUid);
              setState((prev) => ({
                ...prev,
                ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                ...(srv.nextTheme ? { theme: srv.nextTheme } : {}),
                ...(srv.nextThemeTrial !== undefined ? { themeTrial: srv.nextThemeTrial } : {}),
              }));
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Theme trial rejected by server.',
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Theme trial could not be verified.',
              );
            }
          })
          .finally(() => {
            cosmeticBuyBusyRef.current = false;
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => {
          cosmeticBuyBusyRef.current = false;
        });
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      refreshCloudStatus,
      rollbackOptimisticMutation,
      saveLocal,
      scheduleCloudSync,
      updateServerOffset,
    ],
  );

  const handleEquipSticker = useCallback(
    (stickerId: string) => {
      if (isGameplayBlocked()) return;
      const res = applyEquipSticker(stateRef.current, stickerId);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      syncLocalPubCosmetics(res.state);
      playSfx('buy', !!res.state.set.sfx);
      setState((prev) => {
        const recheck = applyEquipSticker(prev, stickerId);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      if (res.equippedId) {
        const def = STICKERS.find((x) => x.id === res.equippedId);
        addToast(`${def?.n || 'Sticker'} equipped!`);
      } else {
        addToast('Sticker unequipped.');
      }
    },
    [addToast, isGameplayBlocked, saveLocal, scheduleCloudSync, syncLocalPubCosmetics],
  );

  const handleClaimMilestone = useCallback(
    (milestoneId: string, e: React.MouseEvent<HTMLButtonElement>) => {
      const lockKey = `ms_${milestoneId}`;
      if (isGameplayBlocked() || rewardClaimBusyRef.current.has(lockKey)) return;
      if (isEconomyEarningRestricted()) {
        addToast(economyRestrictionRef.current?.reason || 'Milestone claims paused during 30m safeguard.');
        return;
      }
      const res = claimMilestone(stateRef.current, milestoneId);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      rewardClaimBusyRef.current.add(lockKey);
      setClaimingRewardId(lockKey);
      const preOptimisticState = stateRef.current;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(`+${res.gemsAdded} Diamonds`, rect.left + rect.width / 2, rect.top, '#5ccbff');
      setState((prev) => {
        const recheck = claimMilestone(prev, milestoneId);
        return recheck.ok ? recheck.state : prev;
      });
      addToast(`Milestone completed! +${res.gemsAdded} Diamonds`);
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await claimRewardOnline({
              kind: 'milestone',
              rewardId: milestoneId,
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              if (typeof srv.nextGems === 'number') {
                const patched: GameState = { ...stateRef.current, gems: capValue(srv.nextGems, 1e9) };
                stateRef.current = patched;
                saveLocal(patched, currentUid);
                setState((prev) => ({ ...prev, gems: capValue(srv.nextGems, 1e9) }));
              }
              mergeClaimRecordAndKeys(
                srv.canonicalRewardKey ? [srv.canonicalRewardKey] : undefined,
                srv.claimRecord,
              );
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              if (srv.code === 'ECONOMY_RESTRICTED' && srv.restriction) {
                applyEconomyRestrictionFromServer(srv.restriction);
              }
              if (srv.code === 'ALREADY_CLAIMED') {
                void refreshPermanentClaimHistory(currentUid, capturedSeq);
              }
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Milestone claim rejected by server.',
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Milestone claim could not be verified.',
              );
            }
          })
          .finally(() => {
            rewardClaimBusyRef.current.delete(lockKey);
            setClaimingRewardId((cur) => (cur === lockKey ? null : cur));
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => {
          rewardClaimBusyRef.current.delete(lockKey);
          setClaimingRewardId((cur) => (cur === lockKey ? null : cur));
        });
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      mergeClaimRecordAndKeys,
      rollbackOptimisticMutation,
      refreshCloudStatus,
      refreshPermanentClaimHistory,
      saveLocal,
      scheduleCloudSync,
      spawnFloat,
    ],
  );

  const handleClaimWeeklyMission = useCallback(
    (missionId: string, e: React.MouseEvent<HTMLButtonElement>) => {
      const lockKey = `wk_${missionId}`;
      if (isGameplayBlocked() || rewardClaimBusyRef.current.has(lockKey)) return;
      if (isEconomyEarningRestricted()) {
        addToast(economyRestrictionRef.current?.reason || 'Weekly mission claims paused during 30m safeguard.');
        return;
      }
      const wk = weekKeyFor(Date.now() + serverOffsetMsRef.current);
      const rankPos = rankPositionRef.current;
      const res = applyClaimWeeklyMission(stateRef.current, missionId, wk, rankPos);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      rewardClaimBusyRef.current.add(lockKey);
      setClaimingRewardId(lockKey);
      const preOptimisticState = stateRef.current;
      const wDef = WEEKLY_MISSIONS.find((m) => m.id === missionId);
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(`+${res.gemsAdded} Diamonds`, rect.left + rect.width / 2, rect.top, '#5ccbff');
      setState((prev) => {
        const recheck = applyClaimWeeklyMission(prev, missionId, wk, rankPos);
        return recheck.ok ? recheck.state : prev;
      });
      addToast(`${wDef?.t || 'Weekly Mission'} claimed! +${res.gemsAdded} Diamonds`);
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await claimRewardOnline({
              kind: 'weekly_mission',
              rewardId: missionId,
              periodKey: wk,
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              if (typeof srv.nextGems === 'number') {
                const patched: GameState = { ...stateRef.current, gems: capValue(srv.nextGems, 1e9) };
                stateRef.current = patched;
                saveLocal(patched, currentUid);
                setState((prev) => ({ ...prev, gems: capValue(srv.nextGems, 1e9) }));
              }
              mergeClaimRecordAndKeys(
                srv.canonicalRewardKey ? [srv.canonicalRewardKey] : undefined,
                srv.claimRecord,
              );
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              if (srv.code === 'ECONOMY_RESTRICTED' && srv.restriction) {
                applyEconomyRestrictionFromServer(srv.restriction);
              }
              if (srv.code === 'ALREADY_CLAIMED') {
                void refreshPermanentClaimHistory(currentUid, capturedSeq);
              }
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Weekly mission claim rejected by server.',
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Weekly mission claim could not be verified.',
              );
            }
          })
          .finally(() => {
            rewardClaimBusyRef.current.delete(lockKey);
            setClaimingRewardId((cur) => (cur === lockKey ? null : cur));
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => {
          rewardClaimBusyRef.current.delete(lockKey);
          setClaimingRewardId((cur) => (cur === lockKey ? null : cur));
        });
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      mergeClaimRecordAndKeys,
      rollbackOptimisticMutation,
      refreshCloudStatus,
      refreshPermanentClaimHistory,
      saveLocal,
      scheduleCloudSync,
      spawnFloat,
    ],
  );

  const handleClaimAchievement = useCallback(
    (achievementId: string, e: React.MouseEvent<HTMLButtonElement>) => {
      const lockKey = `ach_${achievementId}`;
      if (isGameplayBlocked() || rewardClaimBusyRef.current.has(lockKey)) return;
      if (isEconomyEarningRestricted()) {
        addToast(economyRestrictionRef.current?.reason || 'Achievement claims paused during 30m safeguard.');
        return;
      }
      const res = applyClaimAchievement(stateRef.current, achievementId);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      rewardClaimBusyRef.current.add(lockKey);
      setClaimingRewardId(lockKey);
      const preOptimisticState = stateRef.current;
      const aDef = ACHIEVEMENTS.find((a) => a.id === achievementId);
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(20, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(`+${res.gemsAdded} Diamonds`, rect.left + rect.width / 2, rect.top, '#ffc23d');
      setState((prev) => {
        const recheck = applyClaimAchievement(prev, achievementId);
        return recheck.ok ? recheck.state : prev;
      });
      addToast(`${aDef?.n || 'Achievement'} unlocked! +${res.gemsAdded} Diamonds, +₨ ${formatNumber(res.cashAdded)}`);
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await claimRewardOnline({
              kind: 'achievement',
              rewardId: achievementId,
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              if (typeof srv.nextCash === 'number' || typeof srv.nextGems === 'number') {
                const patched: GameState = {
                  ...stateRef.current,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                };
                stateRef.current = patched;
                saveLocal(patched, currentUid);
                setState((prev) => ({
                  ...prev,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                }));
              }
              mergeClaimRecordAndKeys(
                srv.canonicalRewardKey ? [srv.canonicalRewardKey] : undefined,
                srv.claimRecord,
              );
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              if (srv.code === 'ECONOMY_RESTRICTED' && srv.restriction) {
                applyEconomyRestrictionFromServer(srv.restriction);
              }
              if (srv.code === 'ALREADY_CLAIMED') {
                void refreshPermanentClaimHistory(currentUid, capturedSeq);
              }
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Achievement claim rejected by server.',
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Achievement claim could not be verified.',
              );
            }
          })
          .finally(() => {
            rewardClaimBusyRef.current.delete(lockKey);
            setClaimingRewardId((cur) => (cur === lockKey ? null : cur));
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => {
          rewardClaimBusyRef.current.delete(lockKey);
          setClaimingRewardId((cur) => (cur === lockKey ? null : cur));
        });
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      mergeClaimRecordAndKeys,
      rollbackOptimisticMutation,
      refreshCloudStatus,
      refreshPermanentClaimHistory,
      saveLocal,
      scheduleCloudSync,
      spawnFloat,
    ],
  );

  const handleClaimDailyQuest = useCallback(
    (questId: string, e: React.MouseEvent<HTMLButtonElement>) => {
      const lockKey = `dq_${questId}`;
      if (isGameplayBlocked() || rewardClaimBusyRef.current.has(lockKey)) return;
      if (isEconomyEarningRestricted()) {
        addToast(economyRestrictionRef.current?.reason || 'Daily quest claims paused during 30m safeguard.');
        return;
      }
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const activeDay = dayKeyFor(nowSrv);
      const rankPos = rankPositionRef.current;
      const res = applyClaimDailyQuest(stateRef.current, questId, activeDay, rankPos);
      if (!res.ok || !res.quest) {
        if (res.reason) addToast(res.reason);
        return;
      }
      rewardClaimBusyRef.current.add(lockKey);
      setClaimingRewardId(lockKey);
      const preOptimisticState = stateRef.current;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(`+${res.diamondsAdded} Diamonds`, rect.left + rect.width / 2, rect.top, '#3fe0b0');
      setState((prev) => {
        const recheck = applyClaimDailyQuest(prev, questId, activeDay, rankPos);
        return recheck.ok ? recheck.state : prev;
      });
      addToast(`Daily Quest claimed! +₨ ${formatNumber(res.coinsAdded)} & +${res.diamondsAdded} Diamonds`);
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await claimRewardOnline({
              kind: 'daily_quest',
              rewardId: questId,
              periodKey: activeDay,
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              if (typeof srv.nextCash === 'number' || typeof srv.nextGems === 'number') {
                const patched: GameState = {
                  ...stateRef.current,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                };
                stateRef.current = patched;
                saveLocal(patched, currentUid);
                setState((prev) => ({
                  ...prev,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                }));
              }
              mergeClaimRecordAndKeys(
                srv.canonicalRewardKey ? [srv.canonicalRewardKey] : undefined,
                srv.claimRecord,
              );
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              if (srv.code === 'ECONOMY_RESTRICTED' && srv.restriction) {
                applyEconomyRestrictionFromServer(srv.restriction);
              }
              if (srv.code === 'ALREADY_CLAIMED') {
                void refreshPermanentClaimHistory(currentUid, capturedSeq);
              }
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Daily quest claim rejected by server.',
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Daily quest claim could not be verified.',
              );
            }
          })
          .finally(() => {
            rewardClaimBusyRef.current.delete(lockKey);
            setClaimingRewardId((cur) => (cur === lockKey ? null : cur));
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => {
          rewardClaimBusyRef.current.delete(lockKey);
          setClaimingRewardId((cur) => (cur === lockKey ? null : cur));
        });
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      mergeClaimRecordAndKeys,
      rollbackOptimisticMutation,
      refreshCloudStatus,
      refreshPermanentClaimHistory,
      saveLocal,
      scheduleCloudSync,
      spawnFloat,
    ],
  );

  const handleClaimChallenge = useCallback(
    (challengeId: string, e: React.MouseEvent<HTMLButtonElement>) => {
      const lockKey = `chal_${challengeId}`;
      if (isGameplayBlocked() || rewardClaimBusyRef.current.has(lockKey)) return;
      if (isEconomyEarningRestricted()) {
        addToast(economyRestrictionRef.current?.reason || 'Challenge claims paused during 30m safeguard.');
        return;
      }
      const res = claimChallenge(stateRef.current, challengeId);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      rewardClaimBusyRef.current.add(lockKey);
      setClaimingRewardId(lockKey);
      const preOptimisticState = stateRef.current;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(20, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(`+${res.gemsAdded} Diamonds`, rect.left + rect.width / 2, rect.top, '#ffc23d');
      setState((prev) => {
        const recheck = claimChallenge(prev, challengeId);
        return recheck.ok ? recheck.state : prev;
      });
      const chName = CHALLENGES_ALL.find((c) => c.id === challengeId)?.name || 'Challenge';
      addToast(`${chName} claimed! +₨ ${formatNumber(res.coinsAdded)} & +${res.gemsAdded} Diamonds`);
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await claimRewardOnline({
              kind: 'challenge',
              rewardId: challengeId,
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              if (typeof srv.nextCash === 'number' || typeof srv.nextGems === 'number') {
                const patched: GameState = {
                  ...stateRef.current,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                };
                stateRef.current = patched;
                saveLocal(patched, currentUid);
                setState((prev) => ({
                  ...prev,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                }));
              }
              mergeClaimRecordAndKeys(
                srv.canonicalRewardKey ? [srv.canonicalRewardKey] : undefined,
                srv.claimRecord,
              );
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              if (srv.code === 'ECONOMY_RESTRICTED' && srv.restriction) {
                applyEconomyRestrictionFromServer(srv.restriction);
              }
              if (srv.code === 'ALREADY_CLAIMED') {
                void refreshPermanentClaimHistory(currentUid, capturedSeq);
              }
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Challenge claim rejected by server.',
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Challenge claim could not be verified.',
              );
            }
          })
          .finally(() => {
            rewardClaimBusyRef.current.delete(lockKey);
            setClaimingRewardId((cur) => (cur === lockKey ? null : cur));
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => {
          rewardClaimBusyRef.current.delete(lockKey);
          setClaimingRewardId((cur) => (cur === lockKey ? null : cur));
        });
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      mergeClaimRecordAndKeys,
      rollbackOptimisticMutation,
      refreshCloudStatus,
      refreshPermanentClaimHistory,
      saveLocal,
      scheduleCloudSync,
      spawnFloat,
    ],
  );

  const handleEnactDecision = useCallback(
    (decisionId: string, e: React.MouseEvent<HTMLButtonElement>) => {
      if (isGameplayBlocked()) return;
      const def = NATIONAL_DECISIONS.find((d) => d.id === decisionId);
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyEnactNationalDecision(stateRef.current, decisionId, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(18, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(def?.name || 'Enacted', rect.left + rect.width / 2, rect.top, '#3fe0b0');
      setState((prev) => {
        const recheck = applyEnactNationalDecision(prev, decisionId, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
      addToast(res.summary || `${def?.name || decisionId} enacted!`);
    },
    [addToast, isGameplayBlocked, spawnFloat, saveLocal, scheduleCloudSync],
  );

  const handleBuyRank = useCallback(
    (rankId: number, e: React.MouseEvent<HTMLButtonElement>) => {
      if (isGameplayBlocked() || rankBuyBusyRef.current) return;
      if (isEconomyEarningRestricted()) {
        addToast(economyRestrictionRef.current?.reason || 'Rank promotions paused during 30m safeguard.');
        return;
      }
      const res = applyBuyRank(stateRef.current, rankId);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      rankBuyBusyRef.current = true;
      const rk = RANKS[rankId];
      const preOptimisticState = stateRef.current;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('win', !!res.state.set.sfx);
      triggerBuzz(20, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(rk.n, rect.left + rect.width / 2, rect.top, '#ffc23d');
      setState((prev) => {
        const recheck = applyBuyRank(prev, rankId);
        return recheck.ok ? recheck.state : prev;
      });
      const rewardBits: string[] = [];
      if (res.coinsAdded > 0) rewardBits.push(`+₨ ${formatNumber(res.coinsAdded)}`);
      if (res.gemsAdded > 0) rewardBits.push(`+${res.gemsAdded} Diamonds`);
      addToast(`Promoted to ${rk.n}!${rewardBits.length ? ` (${rewardBits.join(' & ')})` : ''}`);
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await promoteRankOnline({ targetRank: rankId, sid: sidRef.current });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              if (typeof srv.nextCash === 'number' || typeof srv.nextGems === 'number') {
                const patched: GameState = {
                  ...stateRef.current,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                };
                stateRef.current = patched;
                saveLocal(patched, currentUid);
                setState((prev) => ({
                  ...prev,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                }));
              }
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              if (srv.code === 'ECONOMY_RESTRICTED' && srv.restriction) {
                applyEconomyRestrictionFromServer(srv.restriction);
              }
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Rank promotion rejected by server.',
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Rank promotion could not be verified.',
              );
            }
          })
          .finally(() => {
            rankBuyBusyRef.current = false;
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => {
          rankBuyBusyRef.current = false;
        });
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      rollbackOptimisticMutation,
      refreshCloudStatus,
      saveLocal,
      scheduleCloudSync,
      spawnFloat,
    ],
  );

  const handleBuySubscription = useCallback(
    (tierId: SubscriptionTierId, e: React.MouseEvent<HTMLButtonElement>) => {
      if (isGameplayBlocked() || subBuyBusyRef.current) return;
      const subDef = SUBSCRIPTIONS.find((x) => x.id === tierId);
      if (!subDef) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const preCheck = canBuySubscription(stateRef.current, subDef, nowSrv);
      if (!preCheck.ok) {
        addToast(preCheck.reason || 'Unable to purchase subscription');
        return;
      }
      const price = getSubscriptionPrice(stateRef.current, subDef, nowSrv);
      const currentBuddyCoins = Number.isFinite(stateRef.current.buddyCoins)
        ? Math.max(0, Math.round((stateRef.current.buddyCoins || 0) * 10) / 10)
        : 0;
      const afterBuddyCoins = Math.max(0, Math.round((currentBuddyCoins - price.finalCost) * 10) / 10);
      const anchorRect = e.currentTarget.getBoundingClientRect();
      const isUpgrade = Boolean(getActiveSubscription(stateRef.current, nowSrv));

      let confirmed = false;
      setDialog({
        title: `${isUpgrade ? 'Upgrade to' : 'Confirm'} ${subDef.n}`,
        body: (
          <div>
            <p>
              Duration: <b>{subDef.durationLabel}</b>
            </p>
            <p style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 16, color: '#2dd4bf' }}>
              <span>Price:</span>
              <BuddyCoinIcon size={16} />
              <b>{formatBuddyCoins(price.finalCost)} Buddy Coins</b>
              {price.promoActive && (
                <span className="dim" style={{ fontSize: 12 }}>
                  (−{price.discountPct}% Weekly Deal)
                </span>
              )}
            </p>
            <p className="dim" style={{ fontSize: 13 }}>
              Balance: {formatBuddyCoins(currentBuddyCoins)} → {formatBuddyCoins(afterBuddyCoins)} Buddy Coins
            </p>
          </div>
        ),
        actions: [
          {
            label: `Confirm (${formatBuddyCoins(price.finalCost)} Buddy Coins)`,
            variant: 'gold',
            onClick: () => {
              if (confirmed || subBuyBusyRef.current) return;
              confirmed = true;
              subBuyBusyRef.current = true;
              setDialog(null);
              const execNow = Date.now() + serverOffsetMsRef.current;
              const res = applyBuySubscription(stateRef.current, subDef, execNow);
              if (!res.ok) {
                if (res.reason) addToast(res.reason);
                subBuyBusyRef.current = false;
                return;
              }
              const preOptimisticState = stateRef.current;
              stateRef.current = res.state;
              saveLocal(res.state);
              playSfx('win', !!res.state.set.sfx);
              triggerBuzz(20, !!res.state.set.vib);
              const paidCost = res.paidCost ?? price.finalCost;
              spawnFloat(
                `−${formatBuddyCoins(paidCost)} Buddy Coins`,
                anchorRect.left + anchorRect.width / 2,
                anchorRect.top,
                '#2dd4bf',
              );
              setState((prev) => {
                const recheck = applyBuySubscription(prev, subDef, execNow);
                return recheck.ok ? recheck.state : prev;
              });
              addToast(
                `${subDef.n} (${subDef.durationLabel}) activated for ${formatBuddyCoins(paidCost)} Buddy Coins!`,
              );
              const currentUid = uidRef.current;
              const capturedSeq = authSeqRef.current;
              if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
                mutationSeqRef.current += 1;
                pendingDirtyRef.current = true;
                refreshCloudStatus();
                void getWriteQueue(currentUid, capturedSeq)
                  .enqueue(async () => {
                    if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                      return 'aborted' as const;
                    }
                    const srv = await purchaseSubscriptionOnline({
                      tierId: subDef.id,
                      sid: sidRef.current,
                    });
                    if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                      return 'aborted' as const;
                    }
                    if (srv.usedServer && !srv.rejected) {
                      if (typeof srv.walletRev === 'number') {
                        walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
                      }
                      const patched: GameState = {
                        ...stateRef.current,
                        ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                        ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                        ...(typeof srv.nextBuddyCoins === 'number'
                          ? { buddyCoins: capBuddyCoins(srv.nextBuddyCoins) }
                          : {}),
                        ...(srv.nextSub ? { sub: srv.nextSub } : {}),
                      };
                      stateRef.current = patched;
                      saveLocal(patched, currentUid);
                      setState((prev) => ({
                        ...prev,
                        ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                        ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                        ...(typeof srv.nextBuddyCoins === 'number'
                          ? { buddyCoins: capBuddyCoins(srv.nextBuddyCoins) }
                          : {}),
                        ...(srv.nextSub ? { sub: srv.nextSub } : {}),
                      }));
                      if (typeof srv.nextBuddyCoins === 'number') {
                        applyAuthoritativeBuddyCoins(srv.nextBuddyCoins);
                      }
                      const nowAfter = Date.now() + serverOffsetMsRef.current;
                      lastSyncedAtRef.current = Date.now();
                      lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
                      lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                        stateRef.current,
                        pubProfileRef.current?.stats,
                        completedTradesRef.current,
                        nowAfter,
                      );
                      pendingDirtyRef.current = false;
                      refreshCloudStatus();
                      return 'server-ok' as const;
                    }
                    if (srv.usedServer && srv.rejected) {
                      rollbackOptimisticMutation(
                        preOptimisticState,
                        currentUid,
                        srv.error || 'Subscription purchase rejected by server.',
                      );
                      return 'rejected' as const;
                    }
                    return 'fallback' as const;
                  })
                  .then((outcome) => {
                    if (
                      outcome === 'fallback' &&
                      isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
                    ) {
                      void performCloudSync(true);
                    }
                  })
                  .catch((err) => {
                    if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                      rollbackOptimisticMutation(
                        preOptimisticState,
                        currentUid,
                        extractErrorMessage(err) || 'Subscription purchase could not be verified.',
                      );
                    }
                  })
                  .finally(() => {
                    subBuyBusyRef.current = false;
                  });
              } else {
                mutationSeqRef.current += 1;
                pendingDirtyRef.current = true;
                scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
                subBuyBusyRef.current = false;
              }
            },
          },
          {
            label: 'Cancel',
            onClick: () => setDialog(null),
          },
        ],
      });
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      rollbackOptimisticMutation,
      performCloudSync,
      refreshCloudStatus,
      saveLocal,
      scheduleCloudSync,
      spawnFloat,
    ],
  );

  const handleBuyQueueSubscription = useCallback(
    (tierId: QueueSubscriptionTierId, e: React.MouseEvent<HTMLButtonElement>) => {
      if (isGameplayBlocked() || queueSubBuyBusyRef.current) return;
      const qDef = QUEUE_SUBSCRIPTIONS.find((x) => x.id === tierId);
      if (!qDef) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const preCheck = canBuyQueueSubscription(stateRef.current, qDef, nowSrv);
      if (!preCheck.ok) {
        addToast(preCheck.reason || 'Unable to unlock Construction Queue Pass');
        return;
      }
      const currentGems = Number.isFinite(stateRef.current.gems)
        ? Math.max(0, Math.floor(stateRef.current.gems))
        : 0;
      const afterGems = Math.max(0, currentGems - qDef.cost);
      const anchorRect = e.currentTarget.getBoundingClientRect();
      const isUpgrade = Boolean(getActiveQueueSubscription(stateRef.current, nowSrv));

      let confirmed = false;
      setDialog({
        title: `${isUpgrade ? 'Upgrade to' : 'Unlock'} ${qDef.n}`,
        body: (
          <div>
            <p>
              Capacity: <b>{5 + qDef.slotsBonus} simultaneous build slots</b> ({qDef.durationLabel})
            </p>
            <p style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 16, color: '#38bdf8' }}>
              <span>Price:</span>
              <GemDiamondIcon size={16} />
              <b>{formatNumber(qDef.cost)} Diamonds</b>
            </p>
            <p className="dim" style={{ fontSize: 13 }}>
              Balance: {formatNumber(currentGems)} → {formatNumber(afterGems)} Diamonds
            </p>
          </div>
        ),
        actions: [
          {
            label: `Unlock (${formatNumber(qDef.cost)} Diamonds)`,
            variant: 'gold',
            onClick: () => {
              if (confirmed || queueSubBuyBusyRef.current) return;
              confirmed = true;
              queueSubBuyBusyRef.current = true;
              setDialog(null);
              const execNow = Date.now() + serverOffsetMsRef.current;
              const res = applyBuyQueueSubscription(stateRef.current, qDef, execNow);
              if (!res.ok) {
                if (res.reason) addToast(res.reason);
                queueSubBuyBusyRef.current = false;
                return;
              }
              const preOptimisticState = stateRef.current;
              stateRef.current = res.state;
              saveLocal(res.state);
              playSfx('win', !!res.state.set.sfx);
              triggerBuzz(20, !!res.state.set.vib);
              spawnFloat(
                `−${formatNumber(qDef.cost)} Diamonds`,
                anchorRect.left + anchorRect.width / 2,
                anchorRect.top,
                '#38bdf8',
              );
              setState((prev) => {
                const recheck = applyBuyQueueSubscription(prev, qDef, execNow);
                return recheck.ok ? recheck.state : prev;
              });
              addToast(
                `${qDef.n} activated! Build queue expanded to ${5 + qDef.slotsBonus} slots.`,
              );
              const currentUid = uidRef.current;
              const capturedSeq = authSeqRef.current;
              if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
                mutationSeqRef.current += 1;
                pendingDirtyRef.current = true;
                refreshCloudStatus();
                void getWriteQueue(currentUid, capturedSeq)
                  .enqueue(async () => {
                    if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                      return 'aborted' as const;
                    }
                    const srv = await purchaseQueueSubscriptionOnline({
                      tierId: qDef.id,
                      sid: sidRef.current,
                    });
                    if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                      return 'aborted' as const;
                    }
                    if (srv.usedServer && !srv.rejected) {
                      if (typeof srv.walletRev === 'number') {
                        walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
                      }
                      const patched: GameState = {
                        ...stateRef.current,
                        ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                        ...(srv.nextQueueSub ? { queueSub: srv.nextQueueSub } : {}),
                      };
                      stateRef.current = patched;
                      saveLocal(patched, currentUid);
                      setState((prev) => ({
                        ...prev,
                        ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                        ...(srv.nextQueueSub ? { queueSub: srv.nextQueueSub } : {}),
                      }));
                      const nowAfter = Date.now() + serverOffsetMsRef.current;
                      lastSyncedAtRef.current = Date.now();
                      lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
                      lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                        stateRef.current,
                        pubProfileRef.current?.stats,
                        completedTradesRef.current,
                        nowAfter,
                      );
                      pendingDirtyRef.current = false;
                      refreshCloudStatus();
                      return 'server-ok' as const;
                    }
                    if (srv.usedServer && srv.rejected) {
                      rollbackOptimisticMutation(
                        preOptimisticState,
                        currentUid,
                        srv.error || 'Queue Pass purchase rejected by server.',
                      );
                      return 'rejected' as const;
                    }
                    return 'fallback' as const;
                  })
                  .then((outcome) => {
                    if (
                      outcome === 'fallback' &&
                      isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
                    ) {
                      void performCloudSync(true);
                    }
                  })
                  .catch((err) => {
                    if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                      rollbackOptimisticMutation(
                        preOptimisticState,
                        currentUid,
                        extractErrorMessage(err) || 'Queue Pass purchase could not be verified.',
                      );
                    }
                  })
                  .finally(() => {
                    queueSubBuyBusyRef.current = false;
                  });
              } else {
                mutationSeqRef.current += 1;
                pendingDirtyRef.current = true;
                scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
                queueSubBuyBusyRef.current = false;
              }
            },
          },
          {
            label: 'Cancel',
            onClick: () => setDialog(null),
          },
        ],
      });
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      rollbackOptimisticMutation,
      performCloudSync,
      refreshCloudStatus,
      saveLocal,
      scheduleCloudSync,
      spawnFloat,
    ],
  );

  const handleClaimSubDaily = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const lockKey = 'sub_daily';
      if (isGameplayBlocked() || rewardClaimBusyRef.current.has(lockKey)) return;
      if (isEconomyEarningRestricted()) {
        addToast(economyRestrictionRef.current?.reason || 'Charter stipend claims paused during 30m safeguard.');
        return;
      }
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const today = dayKeyFor(nowSrv);
      const res = claimSubscriptionDaily(stateRef.current, today, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      rewardClaimBusyRef.current.add(lockKey);
      const preOptimisticState = stateRef.current;
      const activeTierRewardId = stateRef.current.sub?.tier || 'sub_daily';
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('coin', !!res.state.set.sfx);
      triggerBuzz(16, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(
        `+${formatCoinsCompact(res.cashAdded)} Coins${res.gemsAdded > 0 ? ` +${res.gemsAdded} Diamonds` : ''}`,
        rect.left + rect.width / 2,
        rect.top,
        '#3fe0b0',
      );
      setState((prev) => {
        const recheck = claimSubscriptionDaily(prev, today, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      addToast(
        `Charter stipend: +${formatCoinsCompact(res.cashAdded)} Coins${res.gemsAdded > 0 ? ` + ${res.gemsAdded} Diamonds` : ''}`,
      );
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await claimRewardOnline({
              kind: 'sub_daily',
              rewardId: activeTierRewardId,
              periodKey: today,
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              if (typeof srv.nextCash === 'number' || typeof srv.nextGems === 'number') {
                const patched: GameState = {
                  ...stateRef.current,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                };
                stateRef.current = patched;
                saveLocal(patched, currentUid);
                setState((prev) => ({
                  ...prev,
                  ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                  ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                }));
              }
              mergeClaimRecordAndKeys(
                srv.canonicalRewardKey ? [srv.canonicalRewardKey] : undefined,
                srv.claimRecord,
              );
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              if (srv.code === 'ECONOMY_RESTRICTED' && srv.restriction) {
                applyEconomyRestrictionFromServer(srv.restriction);
              }
              if (srv.code === 'ALREADY_CLAIMED') {
                void refreshPermanentClaimHistory(currentUid, capturedSeq);
              }
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Charter stipend rejected by server.',
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Charter stipend could not be verified.',
              );
            }
          })
          .finally(() => {
            rewardClaimBusyRef.current.delete(lockKey);
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => rewardClaimBusyRef.current.delete(lockKey));
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      mergeClaimRecordAndKeys,
      rollbackOptimisticMutation,
      refreshCloudStatus,
      refreshPermanentClaimHistory,
      saveLocal,
      scheduleCloudSync,
      spawnFloat,
    ],
  );

  const handleBuyBooster = useCallback(
    (boosterId: string, e: React.MouseEvent<HTMLButtonElement>) => {
      const lockKey = `boost_${boosterId}`;
      if (isGameplayBlocked() || rewardClaimBusyRef.current.has(lockKey)) return;
      const b = BOOSTERS.find((x) => x.id === boosterId);
      if (!b) return;
      const nowSrv = Date.now() + serverOffsetMsRef.current;
      const res = applyBuyBooster(stateRef.current, b, nowSrv);
      if (!res.ok) {
        if (res.reason) addToast(res.reason);
        return;
      }
      rewardClaimBusyRef.current.add(lockKey);
      const preOptimisticState = stateRef.current;
      stateRef.current = res.state;
      saveLocal(res.state);
      playSfx('buy', !!res.state.set.sfx);
      triggerBuzz(16, !!res.state.set.vib);
      const rect = e.currentTarget.getBoundingClientRect();
      spawnFloat(b.n, rect.left + rect.width / 2, rect.top, '#3fe0b0');
      setState((prev) => {
        const recheck = applyBuyBooster(prev, b, nowSrv);
        return recheck.ok ? recheck.state : prev;
      });
      addToast(`${b.n} activated!`);
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (currentUid && cloudReadyRef.current && isOnlineRef.current) {
        mutationSeqRef.current += 1;
        pendingDirtyRef.current = true;
        refreshCloudStatus();
        void getWriteQueue(currentUid, capturedSeq)
          .enqueue(async () => {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            const srv = await purchaseBoosterOnline({
              boosterId: b.id,
              sid: sidRef.current,
            });
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              return 'aborted' as const;
            }
            if (srv.usedServer && !srv.rejected) {
              if (typeof srv.walletRev === 'number') {
                walletRevRef.current = Math.max(walletRevRef.current, srv.walletRev);
              }
              const patched: GameState = {
                ...stateRef.current,
                ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                ...(srv.nextActiveFx ? { activeFx: srv.nextActiveFx } : {}),
                ...(srv.nextBoosterCd ? { boosterCd: srv.nextBoosterCd } : {}),
              };
              stateRef.current = patched;
              saveLocal(patched, currentUid);
              setState((prev) => ({
                ...prev,
                ...(typeof srv.nextCash === 'number' ? { cash: capValue(srv.nextCash, 1e13) } : {}),
                ...(typeof srv.nextGems === 'number' ? { gems: capValue(srv.nextGems, 1e9) } : {}),
                ...(srv.nextActiveFx ? { activeFx: srv.nextActiveFx } : {}),
                ...(srv.nextBoosterCd ? { boosterCd: srv.nextBoosterCd } : {}),
              }));
              const nowAfter = Date.now() + serverOffsetMsRef.current;
              lastSyncedAtRef.current = Date.now();
              lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(stateRef.current, nowAfter);
              lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
                stateRef.current,
                pubProfileRef.current?.stats,
                completedTradesRef.current,
                nowAfter,
              );
              pendingDirtyRef.current = false;
              refreshCloudStatus();
              return 'server-ok' as const;
            }
            if (srv.usedServer && srv.rejected) {
              if (srv.code === 'ECONOMY_RESTRICTED' && srv.restriction) {
                applyEconomyRestrictionFromServer(srv.restriction);
              }
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                srv.error || 'Booster purchase rejected by server.',
              );
              return 'rejected' as const;
            }
            return 'fallback' as const;
          })
          .then((outcome) => {
            if (
              outcome === 'fallback' &&
              isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)
            ) {
              scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
            }
          })
          .catch((err) => {
            if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
              rollbackOptimisticMutation(
                preOptimisticState,
                currentUid,
                extractErrorMessage(err) || 'Booster purchase could not be verified.',
              );
            }
          })
          .finally(() => {
            rewardClaimBusyRef.current.delete(lockKey);
          });
      } else {
        scheduleCloudSync(SYNC_IMMEDIATE_DELAY_MS);
        queueMicrotask(() => rewardClaimBusyRef.current.delete(lockKey));
      }
    },
    [
      addToast,
      getWriteQueue,
      isGameplayBlocked,
      rollbackOptimisticMutation,
      refreshCloudStatus,
      saveLocal,
      scheduleCloudSync,
      spawnFloat,
    ],
  );

  // Auth handlers (guarded against double submission)
  const handleGoogleLogin = useCallback(async () => {
    if (!isFirebaseConfigured || !auth) {
      setAuthMsg('Cloud sign-in is not configured. Play offline or configure Firebase env vars.');
      return;
    }
    if (authBusyRef.current) return;
    authBusyRef.current = true;
    setInactivityNotice(null);
    setAuthMsg('Signing in with Google…');
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, new GoogleAuthProvider());
        } catch (redirectErr) {
          recordAppError({
            source: 'auth',
            code: extractErrorCode(redirectErr) || undefined,
            message: extractErrorMessage(redirectErr),
          });
          setAuthMsg(formatFirebaseError(redirectErr));
        }
      } else {
        if (!/popup-closed-by-user|cancelled-popup-request/i.test(code)) {
          recordAppError({
            source: 'auth',
            code: code || undefined,
            message: extractErrorMessage(err),
          });
        }
        setAuthMsg(formatFirebaseError(err));
      }
    } finally {
      authBusyRef.current = false;
    }
  }, []);

  const handleEmailAuth = useCallback(async (email: string, password: string, register: boolean) => {
    if (!isFirebaseConfigured || !auth) {
      setAuthMsg('Cloud sign-in is not configured. Play offline or configure Firebase env vars.');
      return;
    }
    if (authBusyRef.current) return;
    if (!email.trim() || password.length < 6) {
      setAuthMsg('Enter a valid email and password (min 6 chars).');
      return;
    }
    authBusyRef.current = true;
    setInactivityNotice(null);
    setAuthMsg(register ? 'Creating account…' : 'Signing in…');
    try {
      if (register) {
        await createUserWithEmailAndPassword(auth, email.trim(), password);
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (err) {
      recordAppError({
        source: 'auth',
        code: extractErrorCode(err) || undefined,
        message: extractErrorMessage(err),
      });
      setAuthMsg(formatFirebaseError(err));
    } finally {
      authBusyRef.current = false;
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    if (authBusyRef.current || signingOutRef.current) return;
    authBusyRef.current = true;
    signingOutRef.current = true;
    setIsSigningOut(true);
    const previousUid = uidRef.current;
    try {
      if (
        previousUid &&
        cloudReadyRef.current &&
        pendingDirtyRef.current &&
        !kickedRef.current &&
        !needsOnboardingRef.current &&
        navigator.onLine !== false
      ) {
        await Promise.race([
          performCloudSync(true).catch(() => null),
          new Promise<void>((resolve) => window.setTimeout(resolve, 2500)),
        ]);
      }

      // Unsubscribe all active Firestore listeners before auth drops so zero permission-denied noise fires
      teardownActiveListeners();
      markExplicitLogout(true);

      if (auth) {
        await signOut(auth);
      }

      if (prevAuthUidRef.current !== null || uidRef.current !== null || !gateOpenRef.current) {
        authSeqRef.current += 1;
        prevAuthUidRef.current = null;
        uidRef.current = null;
        userRef.current = null;
        entryCheckedKeyRef.current = 'signed-out';
        resetSessionStateForAccountSwitch(null);
        resetAdsSyncCache();
        setUser(null);
        setUid(null);
        setInactivityNotice(null);
        authResolvedRef.current = true;
        setAuthResolved(true);
        setGateOpen(true);
      }
      addToast('Signed out.');
    } catch (err) {
      if (auth?.currentUser) {
        markExplicitLogout(false);
        signingOutRef.current = false;
        setListenerEpoch((e) => e + 1);
      }
      recordAppError({
        source: 'auth',
        code: extractErrorCode(err) || undefined,
        message: extractErrorMessage(err),
      });
      addToast(formatFirebaseError(err));
    } finally {
      signingOutRef.current = false;
      setIsSigningOut(false);
      authBusyRef.current = false;
    }
  }, [addToast, performCloudSync, resetSessionStateForAccountSwitch, teardownActiveListeners]);

  const handleResetGame = useCallback(() => {
    setDialog({
      title: 'Start New Game?',
      body: <p>This will reset your local offline nation progress back to ₨ 260. This cannot be undone.</p>,
      actions: [
        {
          label: 'Yes, Reset',
          variant: 'red',
          onClick: () => {
            const fresh = freshState();
            stateRef.current = fresh;
            setState(fresh);
            saveLocal(fresh);
            setDialog(null);
            setSettingsOpen(false);
            addToast('Started a fresh nation!');
          },
        },
        { label: 'Cancel', onClick: () => setDialog(null) },
      ],
    });
  }, [addToast, saveLocal]);

  const rankPosition = useMemo(() => {
    if (uid && lbLoaded && leaderboard.length > 0) {
      return calculateOnlineRank(state, uid, leaderboard);
    }
    return calculateOfflineRank(state);
  }, [uid, lbLoaded, leaderboard, state]);
  rankPositionRef.current = rankPosition;

  const currentSecond = Math.floor(state.t / 1000);
  const hasPendingGifts = useMemo(
    () => Boolean(uid && trades.some((t) => t.status === 'pending')),
    [uid, trades],
  );
  const activeGiftsSecond = hasPendingGifts ? currentSecond : 0;
  const giftsNowSrvMs = useMemo(
    () => (activeGiftsSecond > 0 ? activeGiftsSecond * 1000 : Date.now() + serverOffsetMs),
    [activeGiftsSecond, serverOffsetMs],
  );

  const hasPendingIncomingGifts = useMemo(
    () => Boolean(uid && trades.some((t) => t.to === uid && t.status === 'pending')),
    [uid, trades],
  );
  const activeIncomingSecond = hasPendingIncomingGifts ? currentSecond : 0;
  const pendingIncomingGifts = useMemo(() => {
    if (!uid || !hasPendingIncomingGifts) return 0;
    const nowSrv = activeIncomingSecond * 1000;
    return trades.filter((t) => t.to === uid && t.status === 'pending' && t.expMs > nowSrv).length;
  }, [uid, hasPendingIncomingGifts, trades, activeIncomingSecond]);

  const unreadNotifs = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const openOwnProfile = useCallback(() => {
    const cur = stateRef.current;
    const nowSrv = Date.now() + serverOffsetMsRef.current;
    const activeSub = getActiveSubscription(cur, nowSrv);
    const liveSubTier = activeSub ? activeSub.def.id : '';
    const liveSubExp = activeSub ? activeSub.exp : 0;

    const boundedLevel = getPlayerLevelInfo(cur).level;
    if (uidRef.current && pubProfileRef.current) {
      const liveBuildings = Object.values(cur.b || {}).reduce((a, b) => a + b, 0);
      setProfileView({
        ...pubProfileRef.current,
        countryCode: cur.country?.[0] || pubProfileRef.current.countryCode,
        countryName: cur.country?.[1] || pubProfileRef.current.countryName,
        gdp: calculateGdp(cur),
        cash: cur.cash,
        gems: cur.gems,
        buddyCoins:
          typeof pubProfileRef.current.buddyCoins === 'number'
            ? capBuddyCoins(pubProfileRef.current.buddyCoins)
            : serverBuddyCoinsRef.current,
        rank: cur.rank,
        level: boundedLevel,
        eqStk: cur.eqStk || '',
        cosFrame: cur.cosEq?.frame || '',
        cosNameFx: cur.cosEq?.nameEffect || '',
        cosBadge: cur.cosEq?.badge || '',
        cosAnim: cur.cosEq?.anim || '',
        avatarUrl:
          ownAvatarUrlRef.current !== undefined
            ? (ownAvatarUrlRef.current ?? '')
            : (pubProfileRef.current.avatarUrl ?? ''),
        subTier: liveSubTier,
        subExp: liveSubExp,
        stats: {
          ...(pubProfileRef.current.stats || {
            buildings: 0,
            completedTrades: 0,
            tradesSent: 0,
            tradesReceived: 0,
            cashTraded: 0,
            gemsTraded: 0,
          }),
          buildings: liveBuildings,
        },
      });
    } else {
      setProfileView({
        id: 'offline',
        username: 'Offline Leader',
        usernameLower: 'offline',
        countryCode: cur.country[0],
        countryName: cur.country[1],
        gdp: calculateGdp(cur),
        cash: cur.cash,
        gems: cur.gems,
        buddyCoins: capBuddyCoins(cur.buddyCoins),
        level: boundedLevel,
        rank: cur.rank,
        eqStk: cur.eqStk || '',
        subTier: liveSubTier,
        subExp: liveSubExp,
        stats: {
          buildings: Object.values(cur.b).reduce((a, b) => a + b, 0),
          completedTrades: 0,
          tradesSent: 0,
          tradesReceived: 0,
          cashTraded: 0,
          gemsTraded: 0,
        },
      });
    }
  }, []);

  const leaderboardRef = useRef<PlayerProfile[]>([]);
  leaderboardRef.current = leaderboard;

  const openPlayerProfile = useCallback(
    async (targetUid: string) => {
      const capturedUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      const cached =
        peerProfilesRef.current[targetUid] ||
        leaderboardRef.current.find((p) => p.id === targetUid);
      if (cached) {
        setProfileView(cached);
        if (db && targetUid && targetUid !== 'offline') {
          void fetchPlayerProfile(targetUid)
            .then((fresh) => {
              if (!fresh || !isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
              const nextAvatar = typeof fresh.avatarUrl === 'string' ? fresh.avatarUrl.trim() : '';
              const nextVer =
                typeof fresh.avatarVer === 'number' && Number.isFinite(fresh.avatarVer)
                  ? fresh.avatarVer
                  : 0;
              syncPlayerAvatarMeta(targetUid, nextAvatar, nextVer);
              if (targetUid !== capturedUid) {
                void loadPlayerAvatar(targetUid, nextAvatar, {
                  authoritative: true,
                  avatarVer: nextVer,
                });
                setPeerProfiles((prev) => ({ ...prev, [targetUid]: fresh }));
              }
              setProfileView((cur) => (cur && cur.id === targetUid ? fresh : cur));
            })
            .catch(() => {});
        }
        return;
      }
      try {
        const p = await fetchPlayerProfile(targetUid);
        if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
        if (p) {
          const nextAvatar = typeof p.avatarUrl === 'string' ? p.avatarUrl.trim() : '';
          const nextVer =
            typeof p.avatarVer === 'number' && Number.isFinite(p.avatarVer) ? p.avatarVer : 0;
          syncPlayerAvatarMeta(targetUid, nextAvatar, nextVer);
          if (targetUid !== capturedUid) {
            void loadPlayerAvatar(targetUid, nextAvatar, {
              authoritative: true,
              avatarVer: nextVer,
            });
            setPeerProfiles((prev) => ({ ...prev, [targetUid]: p }));
          }
          setProfileView(p);
        } else {
          addToast('Player profile not found.');
        }
      } catch (err) {
        if (isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) {
          addToast(formatFirebaseError(err));
        }
      }
    },
    [addToast],
  );

  const openGiftComposer = useCallback(
    async (targetUid: string) => {
      const capturedUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      let target: PlayerProfile | null =
        peerProfilesRef.current[targetUid] ||
        leaderboardRef.current.find((p) => p.id === targetUid) ||
        null;
      if (!target) {
        target = await fetchPlayerProfile(targetUid).catch((err) => {
          recordFirestoreError(err, OperationType.GET, `players/${targetUid}`);
          return null;
        });
      }
      if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
      if (!target) {
        addToast('Could not load recipient.');
        return;
      }
      setGiftModal({ mode: 'compose', target, trade: null });
    },
    [addToast],
  );

  const handleSelectCountry = useCallback(
    (c: CountryTuple) => {
      if (uidRef.current === null && gateOpenRef.current && !hasOfflineSave()) {
        if (otherTabLockedRef.current || kickedRef.current) return;
        const next = { ...stateRef.current, country: c };
        stateRef.current = next;
        setState((prev) => ({ ...prev, country: c }));
        return;
      }
      updateState((prev) => ({ ...prev, country: c }), 0);
    },
    [updateState],
  );
  const handlePlayOffline = useCallback(() => {
    markExplicitLogout(false);
    setAuthMsg('');
    setGateOpen(false);
    if (uidRef.current === null) {
      saveLocal(stateRef.current, null);
    }
  }, [saveLocal]);
  const handleOpenLoginGate = useCallback(() => setGateOpen(true), []);
  const handleNavigateHome = useCallback(() => setTab('home'), []);
  const handleOpenDiamondStore = useCallback(() => {
    setShopSubTab('diamond');
    setTab('shop');
  }, []);
  const handleOpenQueueStore = useCallback(() => {
    setShopSubTab('sub');
    setTab('shop');
    window.setTimeout(() => {
      document.getElementById('queue-passes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }, []);
  const handleOpenWhatsNew = useCallback(() => {
    setSettingsOpen(false);
    setTab('whatsnew');
  }, []);
  const handleOpenAvatarEditor = useCallback(() => setAvatarModalOpen(true), []);
  const handleCloseAvatarEditor = useCallback(() => setAvatarModalOpen(false), []);
  const handleMarkChangelogViewed = useCallback(
    (version: string) => {
      const curUid = uidRef.current;
      writeLocalViewedChangelogVersion(curUid, version);
      setLocalViewedChangelogVer(version);
    },
    [],
  );

  const refreshAdsProgress = useCallback(
    async (options?: { force?: boolean }) => {
      adsProgressAbortRef.current?.abort();
      const controller = new AbortController();
      adsProgressAbortRef.current = controller;
      const seq = ++adsFetchSeqRef.current;
      const capturedUid = uidRef.current;

      setAdsLoading(true);
      setAdsError(null);
      try {
        if (capturedUid) {
          const res = await fetchAdsProgressOnline({
            signal: controller.signal,
            force: options?.force,
          });
          if (res.aborted || controller.signal.aborted || seq !== adsFetchSeqRef.current) {
            return;
          }
          if (res.ok && res.data) {
            setAdsProgress(res.data);
            if (res.data.status) {
              setAdsServerStatus(res.data.status);
            }
            if (res.data.serverNowMs > 0) {
              updateServerOffset(res.data.serverNowMs);
            }
            return;
          }
          if (res.error) {
            setAdsError(res.error);
          }
        } else {
          setAdsProgress(null);
        }

        if (!adsServerStatusRef.current || options?.force) {
          const statusOnly = await fetchAdsStatusOnline({
            signal: controller.signal,
            force: options?.force,
          });
          if (controller.signal.aborted || seq !== adsFetchSeqRef.current) {
            return;
          }
          if (statusOnly) {
            setAdsServerStatus(statusOnly);
            if (statusOnly.serverNowMs > 0) {
              updateServerOffset(statusOnly.serverNowMs);
            }
          }
        }
      } finally {
        if (seq === adsFetchSeqRef.current) {
          setAdsLoading(false);
        }
      }
    },
    [updateServerOffset],
  );

  const handleAiRestrictionTriggered = useCallback((info: AiAdRestrictionInfo) => {
    if (info.restricted) setAiRestriction(info);
  }, []);

  const handleClaimAdMilestone = useCallback(
    async (
      milestoneId: AdMilestoneId,
      choice?: AdWeeklySubscriptionChoice,
    ): Promise<{ ok: boolean; message: string }> => {
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (!currentUid || !cloudReadyRef.current || !isOnlineRef.current) {
        return { ok: false, message: 'Sign in online with your cloud account to claim ad milestones.' };
      }
      if (isEconomyEarningRestricted()) {
        const msg = economyRestrictionRef.current?.reason || 'Reward claims paused during 30m safeguard.';
        addToast(msg);
        return { ok: false, message: msg };
      }
      if (adClaimBusyRef.current.has(milestoneId)) {
        return { ok: false, message: 'Ad milestone claim already in progress.' };
      }
      adClaimBusyRef.current.add(milestoneId);
      try {
        return await getWriteQueue(currentUid, capturedSeq).enqueue(async () => {
          if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
            return { ok: false, message: 'Session changed while claiming.' };
          }
          const res = await claimAdMilestoneOnline({
            milestoneId,
            choice,
            sid: sidRef.current,
          });
          if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
            return { ok: false, message: 'Session changed while claiming.' };
          }
          if (!res.ok) {
            if ('code' in res && res.code === 'ECONOMY_RESTRICTED' && 'restriction' in res && res.restriction) {
              applyEconomyRestrictionFromServer(res.restriction as EconomyRestrictionInfo);
            }
            const msg = res.error || 'Ad milestone claim rejected.';
            addToast(msg);
            return { ok: false, message: msg };
          }

          if (typeof res.walletRev === 'number') {
            walletRevRef.current = Math.max(walletRevRef.current, res.walletRev);
          }
          const patched: GameState = {
            ...stateRef.current,
            ...(typeof res.nextCash === 'number' ? { cash: capValue(res.nextCash, 1e13) } : {}),
            ...(typeof res.nextGems === 'number' ? { gems: capValue(res.nextGems, 1e9) } : {}),
            ...(typeof res.nextBuddyCoins === 'number'
              ? { buddyCoins: capBuddyCoins(res.nextBuddyCoins) }
              : {}),
            ...(res.nextSub ? { sub: res.nextSub } : {}),
            ...(res.nextQueueSub ? { queueSub: res.nextQueueSub } : {}),
          };
          stateRef.current = patched;
          saveLocal(patched, currentUid);
          setState((prev) => ({
            ...prev,
            ...(typeof res.nextCash === 'number' ? { cash: capValue(res.nextCash, 1e13) } : {}),
            ...(typeof res.nextGems === 'number' ? { gems: capValue(res.nextGems, 1e9) } : {}),
            ...(typeof res.nextBuddyCoins === 'number'
              ? { buddyCoins: capBuddyCoins(res.nextBuddyCoins) }
              : {}),
            ...(res.nextSub ? { sub: res.nextSub } : {}),
            ...(res.nextQueueSub ? { queueSub: res.nextQueueSub } : {}),
          }));
          if (typeof res.nextBuddyCoins === 'number') {
            applyAuthoritativeBuddyCoins(res.nextBuddyCoins);
          }
          const nowAfter = Date.now() + serverOffsetMsRef.current;
          lastSyncedAtRef.current = Date.now();
          lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(patched, nowAfter);
          lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
            patched,
            pubProfileRef.current?.stats,
            completedTradesRef.current,
            nowAfter,
          );
          pendingDirtyRef.current = false;
          refreshCloudStatus();
          playSfx('win', !!patched.set.sfx);
          triggerBuzz(20, !!patched.set.vib);

          const rewardLabel =
            res.buddyCoinsAdded && res.buddyCoinsAdded > 0
              ? `+${res.buddyCoinsAdded} Buddy Coins`
              : res.diamondsAdded && res.diamondsAdded > 0
                ? `+${res.diamondsAdded} Diamonds`
                : res.subscriptionGranted
                  ? `${res.subscriptionGranted.label} (7 Days Free)`
                  : 'Milestone claimed';
          const successMsg = `Ad milestone unlocked: ${rewardLabel}!`;
          addToast(successMsg);
          void refreshAdsProgress({ force: true });
          void refreshPermanentClaimHistory(currentUid, capturedSeq);
          return { ok: true, message: successMsg };
        });
      } finally {
        adClaimBusyRef.current.delete(milestoneId);
      }
    },
    [addToast, getWriteQueue, refreshAdsProgress, refreshCloudStatus, refreshPermanentClaimHistory, saveLocal],
  );

  const handleReconcileAds = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
    pendingSubscriptionChoice?: boolean;
  }> => {
    const currentUid = uidRef.current;
    const capturedSeq = authSeqRef.current;
    if (!currentUid || !cloudReadyRef.current || !isOnlineRef.current) {
      return { ok: false, message: 'Sign in online to sync and reconcile ad rewards.' };
    }
    if (adClaimBusyRef.current.has('reconcile')) {
      return { ok: false, message: 'Ad reward sync is already running.' };
    }
    adClaimBusyRef.current.add('reconcile');
    try {
      return await getWriteQueue(currentUid, capturedSeq).enqueue(async () => {
        if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
          return { ok: false, message: 'Session changed while syncing ad rewards.' };
        }
        const res = await reconcileAdRewardsOnline({ sid: sidRef.current, claimMissing: true });
        if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
          return { ok: false, message: 'Session changed while syncing ad rewards.' };
        }
        if (!res.ok) {
          const msg = res.error || 'Unable to reconcile ad progress right now.';
          setAdsError(msg);
          addToast(msg);
          return { ok: false, message: msg };
        }

        if (typeof res.walletRev === 'number') {
          walletRevRef.current = Math.max(walletRevRef.current, res.walletRev);
        }
        const patched: GameState = {
          ...stateRef.current,
          ...(typeof res.nextCash === 'number' && res.nextCash > 0 ? { cash: capValue(res.nextCash, 1e13) } : {}),
          ...(typeof res.nextGems === 'number' && (res.grantedMilestones?.length || 0) > 0
            ? { gems: capValue(res.nextGems, 1e9) }
            : {}),
          ...(typeof res.nextBuddyCoins === 'number' && (res.grantedMilestones?.length || 0) > 0
            ? { buddyCoins: capBuddyCoins(res.nextBuddyCoins) }
            : {}),
        };
        if ((res.grantedMilestones?.length || 0) > 0) {
          stateRef.current = patched;
          saveLocal(patched, currentUid);
          setState((prev) => ({
            ...prev,
            ...(typeof res.nextGems === 'number' ? { gems: capValue(res.nextGems, 1e9) } : {}),
            ...(typeof res.nextBuddyCoins === 'number'
              ? { buddyCoins: capBuddyCoins(res.nextBuddyCoins) }
              : {}),
          }));
          if (typeof res.nextBuddyCoins === 'number') {
            applyAuthoritativeBuddyCoins(res.nextBuddyCoins);
          }
          const nowAfter = Date.now() + serverOffsetMsRef.current;
          lastSyncedAtRef.current = Date.now();
          lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(patched, nowAfter);
          pendingDirtyRef.current = false;
          refreshCloudStatus();
          playSfx('win', !!patched.set.sfx);
          void refreshPermanentClaimHistory(currentUid, capturedSeq);
        }
        setAdsError(null);
        void refreshAdsProgress({ force: true });

        const grantedCount = res.grantedMilestones?.length || 0;
        const msg =
          grantedCount > 0
            ? `Synced ${res.cumulativeVerifiedAds ?? 0} verified ads and credited ${
                res.diamondsAdded ? `+${res.diamondsAdded} Diamonds ` : ''
              }${res.buddyCoinsAdded ? `+${res.buddyCoinsAdded} Buddy Coins` : ''}.`.trim()
            : res.pendingSubscriptionChoice
              ? `Synced ${res.cumulativeVerifiedAds ?? 0} verified ads — choose your 7-day subscription below!`
              : `Ad progress verified (${res.cumulativeVerifiedAds ?? 0} cumulative verified ads).`;
        addToast(msg);
        return {
          ok: true,
          message: msg,
          pendingSubscriptionChoice: Boolean(res.pendingSubscriptionChoice),
        };
      });
    } finally {
      adClaimBusyRef.current.delete('reconcile');
    }
  }, [addToast, getWriteQueue, refreshAdsProgress, refreshCloudStatus, refreshPermanentClaimHistory, saveLocal]);

  const handleEventServerSynced = useCallback(
    (
      res: EventMutationResponse,
      toastMsg: string,
      celebration?: UnlockCelebrationInfo,
    ) => {
      if (typeof res.serverNowMs === 'number' && res.serverNowMs > 0) {
        updateServerOffset(res.serverNowMs);
      }
      if (res.restriction?.restricted) {
        applyEconomyRestrictionFromServer(res.restriction);
      }
      if (typeof res.walletRev === 'number') {
        walletRevRef.current = Math.max(walletRevRef.current, res.walletRev);
      }
      const srvNow = res.serverNowMs || Date.now() + serverOffsetMsRef.current;
      const base = res.save ? migrateState(res.save as Partial<GameState>, srvNow) : stateRef.current;
      const patched: GameState = {
        ...base,
        ...(res.participant?.crates && !res.save ? { eventCrates: { ...res.participant.crates } } : {}),
        ...(res.participant?.inventory && !res.save
          ? { eventInventory: { ...res.participant.inventory } }
          : {}),
        ...(typeof res.nextCash === 'number' ? { cash: capValue(res.nextCash, 1e13) } : {}),
        ...(typeof res.nextGems === 'number' ? { gems: capValue(res.nextGems, 1e9) } : {}),
        ...(typeof res.nextBuddyCoins === 'number'
          ? { buddyCoins: capBuddyCoins(res.nextBuddyCoins) }
          : {}),
      };
      stateRef.current = patched;
      saveLocal(patched, uidRef.current || undefined);
      setState(patched);
      if (typeof res.nextBuddyCoins === 'number') {
        applyAuthoritativeBuddyCoins(res.nextBuddyCoins);
      }
      lastSyncedAtRef.current = Date.now();
      lastSavedSaveHashRef.current = buildMeaningfulSaveFingerprint(patched, srvNow);
      lastPubMetricsHashRef.current = buildPublicMetricsFingerprint(
        patched,
        pubProfileRef.current?.stats,
        completedTradesRef.current,
        srvNow,
      );
      pendingDirtyRef.current = false;
      refreshCloudStatus();
      mergeClaimRecordAndKeys(res.claimedCanonicalKeys, res.claimRecord);
      playSfx('win', !!patched.set.sfx);
      triggerBuzz(18, !!patched.set.vib);
      if (celebration) {
        setUnlockModal(celebration);
      }
      addToast(toastMsg);
    },
    [addToast, mergeClaimRecordAndKeys, refreshCloudStatus, saveLocal, updateServerOffset],
  );

  const handleCheckRestrictionUnlock = useCallback(
    async (options?: { force?: boolean }) => {
      const res = await fetchAiAdsStateOnline({ force: options?.force });
      if (res.ok && res.data) {
        if (res.data.serverNowMs > 0) {
          updateServerOffset(res.data.serverNowMs);
        }
        if (res.data.restriction?.restricted) {
          setAiRestriction(res.data.restriction);
          return;
        }
        setAiRestriction(null);
        return;
      }
      const curNow = Date.now() + serverOffsetMsRef.current;
      setAiRestriction((prev) => (prev && prev.restrictedUntilMs > curNow ? prev : null));
    },
    [updateServerOffset],
  );

  const avatarSaveInFlightRef = useRef(false);
  const handleSaveAvatar = useCallback(
    async (
      dataUrl: string,
      options?: {
        payload?: CroppedAvatarPayload;
        onProgress?: (pct: number) => void;
        onStageChange?: (stage: 'uploading' | 'saving') => void;
        onAttempt?: (attempt: number, maxAttempts: number) => void;
        signal?: AbortSignal;
      },
    ): Promise<{ ok: boolean; error?: string; cancelled?: boolean }> => {
      if (avatarSaveInFlightRef.current) {
        return { ok: false, error: 'Profile photo update is already in progress.' };
      }
      avatarSaveInFlightRef.current = true;
      setAvatarUploadBusy(true);
      try {
        const curUid = uidRef.current;
        const prevAvatarUrl = ownAvatarUrl || getCachedPlayerAvatar(curUid) || pubProfileRef.current?.avatarUrl || '';
        const prevAvatarVer = pubProfileRef.current?.avatarVer ?? getKnownPlayerAvatarMeta(curUid)?.ver ?? 0;
        const onProgress = options?.onProgress;
        const onStageChange = options?.onStageChange;
        const signal = options?.signal;

        if (signal?.aborted) {
          return { ok: false, cancelled: true };
        }

        if (curUid && !curUid.startsWith('offline')) {
          if (!db) {
            const msg = 'Cloud database is not configured for this project.';
            recordAppError({
              source: 'sync',
              code: 'firestore/unconfigured',
              path: `players/${curUid}`,
              message: msg,
            });
            addToast(msg);
            return { ok: false, error: msg };
          }

          if (dataUrl === prevAvatarUrl && prevAvatarVer > 0) {
            return { ok: true };
          }

          onStageChange?.('saving');
          onProgress?.(65);
          try {
            const nextVer = Math.max(Date.now(), prevAvatarVer + 1);
            const saved = await saveOwnFirestoreAvatar(curUid, dataUrl, nextVer);
            if (signal?.aborted) {
              return { ok: false, cancelled: true };
            }
            onProgress?.(100);
            await savePlayerAvatar(curUid, dataUrl, null, saved.ver);
            syncPlayerAvatarMeta(curUid, '', saved.ver);
            emitAvatarChange(curUid, dataUrl, saved.ver);
            setPubProfile((prev) => (prev ? { ...prev, avatarUrl: '', avatarVer: saved.ver } : prev));
            setLeaderboard((prev) =>
              prev.map((p) => (p.id === curUid ? { ...p, avatarUrl: '', avatarVer: saved.ver } : p)),
            );
            setPeerProfiles((prev) =>
              prev[curUid]
                ? { ...prev, [curUid]: { ...prev[curUid], avatarUrl: '', avatarVer: saved.ver } }
                : prev,
            );
            setOwnAvatarUrl(dataUrl);
            addToast('Profile photo updated!');
            return { ok: true };
          } catch (err) {
            // Preserve previous avatar on Firestore save error without altering game/economy data
            if (prevAvatarUrl) {
              syncPlayerAvatarMeta(curUid, prevAvatarUrl.startsWith('https://') ? prevAvatarUrl : '', prevAvatarVer);
              emitAvatarChange(curUid, prevAvatarUrl, prevAvatarVer);
            }
            recordFirestoreError(err, OperationType.WRITE, `avatars/${curUid} & players/${curUid}`);
            const msg = formatFirebaseError(err);
            addToast(msg);
            return { ok: false, error: msg };
          }
        }

        onStageChange?.('saving');
        const localRes = await savePlayerAvatar(null, dataUrl);
        if (!localRes.ok) {
          const msg = localRes.reason || 'Could not update profile photo.';
          addToast(msg);
          return { ok: false, error: msg };
        }
        setOwnAvatarUrl(dataUrl);
        addToast('Profile photo updated!');
        return { ok: true };
      } finally {
        avatarSaveInFlightRef.current = false;
        setAvatarUploadBusy(false);
      }
    },
    [addToast, ownAvatarUrl],
  );
  const handleRemoveAvatar = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    const curUid = uidRef.current;
    setAvatarUploadBusy(true);
    try {
      if (curUid && db && !curUid.startsWith('offline')) {
        try {
          await removeOwnFirestoreAvatar(curUid);
          setPubProfile((prev) => (prev ? { ...prev, avatarUrl: '', avatarVer: 0 } : prev));
          setLeaderboard((prev) =>
            prev.map((p) => (p.id === curUid ? { ...p, avatarUrl: '', avatarVer: 0 } : p)),
          );
          setPeerProfiles((prev) =>
            prev[curUid]
              ? { ...prev, [curUid]: { ...prev[curUid], avatarUrl: '', avatarVer: 0 } }
              : prev,
          );
        } catch (err) {
          recordFirestoreError(err, OperationType.WRITE, `avatars/${curUid} & players/${curUid}`);
          const msg = formatFirebaseError(err);
          addToast(msg);
          return { ok: false, error: msg };
        }
      }
      await removePlayerAvatar(curUid, null);
      invalidatePlayerAvatar(curUid, true);
      emitAvatarChange(curUid || 'offline', null, 0);
      setOwnAvatarUrl(null);
      addToast('Profile photo removed.');
      return { ok: true };
    } finally {
      setAvatarUploadBusy(false);
    }
  }, [addToast]);
  const handleOpenSettings = useCallback(() => {
    setPerfStats(perfStatsRef.current);
    setSettingsOpen(true);
  }, []);
  const handleCloseSettings = useCallback(() => setSettingsOpen(false), []);
  const handleCloseNotifs = useCallback(() => setNotifsOpen(false), []);
  const handleCloseProfile = useCallback(() => setProfileView(null), []);
  const handleCloseGiftModal = useCallback(() => setGiftModal(null), []);
  const handleCloseDialog = useCallback(() => setDialog(null), []);
  const handleOpenAuth = useCallback(() => {
    if (uidRef.current) {
      openOwnProfile();
    } else {
      setGateOpen(true);
    }
  }, [openOwnProfile]);
  const handleOpenNotifications = useCallback(() => {
    setNotifsOpen(true);
    const currentUid = uidRef.current;
    if (currentUid) {
      const unreadIds = notificationsRef.current
        .filter((n) => !n.read && !markingNotifIdsRef.current.has(n.id))
        .map((n) => n.id);
      if (unreadIds.length) {
        for (const id of unreadIds) markingNotifIdsRef.current.add(id);
        void markNotificationsRead(currentUid, unreadIds)
          .catch((err) => {
            recordFirestoreError(err, OperationType.UPDATE, `players/${currentUid}/notifications`);
          })
          .finally(() => {
            for (const id of unreadIds) markingNotifIdsRef.current.delete(id);
          });
      }
    }
  }, []);
  const handleSaveCloudNow = useCallback(() => void performCloudSync(true), [performCloudSync]);
  const handleStartProjectCb = useCallback(
    (type: ProjectType) => void handleStartProject(type),
    [handleStartProject],
  );
  const handlePayProjectStageCb = useCallback(
    (pid: string) => void handlePayProjectStage(pid),
    [handlePayProjectStage],
  );
  const handleOpenPlayerProfileCb = useCallback(
    (targetUid: string) => void openPlayerProfile(targetUid),
    [openPlayerProfile],
  );
  const handleStartGiftCb = useCallback(
    (targetUid: string) => void openGiftComposer(targetUid),
    [openGiftComposer],
  );
  const handleOpenDm = useCallback(
    (targetUid: string, name: string, cc: string, avatarUrl?: string) => {
      const rec: DmRecipient = { uid: targetUid, name, cc, avatarUrl };
      setDmRecipient(rec);
      setTab('rivals');
      setPlayersSubTab('dm');
    },
    [],
  );
  const handleBackDm = useCallback(() => setDmRecipient(null), []);
  const handleMarkDmRead = useCallback((targetUid: string, unreadIds?: string[]) => {
    const currentUid = uidRef.current;
    if (!currentUid || !targetUid) return;
    if (!markDmInflightRef.current.has(targetUid)) {
      const unreadMsgs =
        unreadIds && unreadIds.length > 0
          ? dmMessagesRef.current.filter((m) => unreadIds.includes(m.id))
          : dmMessagesRef.current.filter(
              (m) => m.from === targetUid && !m.readBy?.[currentUid] && m.status !== 'read',
            );
      markDmInflightRef.current.add(targetUid);
      void markDmThreadReadOnline(targetUid, unreadMsgs)
        .catch(() => null)
        .finally(() => {
          markDmInflightRef.current.delete(targetUid);
        });
    }
    const matchingDmNotifIds = notificationsRef.current
      .filter(
        (n) =>
          !n.read &&
          n.type === 'dm' &&
          n.from === targetUid &&
          !markingNotifIdsRef.current.has(n.id),
      )
      .map((n) => n.id);
    if (matchingDmNotifIds.length > 0) {
      for (const id of matchingDmNotifIds) markingNotifIdsRef.current.add(id);
      void markNotificationsRead(currentUid, matchingDmNotifIds)
        .catch(() => null)
        .finally(() => {
          for (const id of matchingDmNotifIds) markingNotifIdsRef.current.delete(id);
        });
    }
  }, []);
  const handleSendFriendRequest = useCallback(
    async (targetUid: string): Promise<boolean> => {
      if (!uidRef.current) return false;
      const res = await sendFriendRequestActionOnline({ action: 'send', targetUid });
      if (res.usedServer && !res.rejected) {
        if (res.autoAccepted) {
          addToast('Friend request accepted! You are now friends.');
        } else if (res.status === 'already_friends') {
          addToast('You are already friends.');
        } else {
          addToast('Friend request sent!');
        }
        return true;
      }
      addToast((res.usedServer && res.rejected && res.error) || 'Could not send friend request.');
      return false;
    },
    [addToast],
  );
  const handleRespondFriendRequest = useCallback(
    async (requestId: string, action: 'accept' | 'reject' | 'cancel'): Promise<boolean> => {
      if (!uidRef.current) return false;
      const res = await sendFriendRequestActionOnline({ action, requestId });
      if (res.usedServer && !res.rejected) {
        addToast(
          action === 'accept'
            ? 'Friend request accepted!'
            : action === 'reject'
              ? 'Friend request declined.'
              : 'Friend request cancelled.',
        );
        return true;
      }
      addToast((res.usedServer && res.rejected && res.error) || 'Could not update friend request.');
      return false;
    },
    [addToast],
  );
  const handleRemoveFriend = useCallback(
    async (targetUid: string): Promise<boolean> => {
      if (!uidRef.current) return false;
      const res = await removeFriendOnline(targetUid);
      if (res.usedServer && !res.rejected) {
        if (dmRecipientRef.current?.uid === targetUid) {
          setDmRecipient(null);
        }
        addToast('Friend removed.');
        return true;
      }
      addToast((res.usedServer && res.rejected && res.error) || 'Could not remove friend.');
      return false;
    },
    [addToast],
  );
  const handleBlockPlayer = useCallback(
    async (targetUid: string, action: 'block' | 'unblock'): Promise<boolean> => {
      if (!uidRef.current) return false;
      const res = await blockPlayerOnline(targetUid, action);
      if (res.usedServer && !res.rejected) {
        if (action === 'block' && dmRecipientRef.current?.uid === targetUid) {
          setDmRecipient(null);
        }
        addToast(action === 'block' ? 'Player blocked.' : 'Player unblocked.');
        return true;
      }
      addToast((res.usedServer && res.rejected && res.error) || 'Could not update block status.');
      return false;
    },
    [addToast],
  );
  const handleReportPlayer = useCallback(
    async (targetUid: string, reason: string, details?: string): Promise<boolean> => {
      if (!uidRef.current) return false;
      const res = await reportPlayerOnline({ targetUid, reason, details });
      if (res.usedServer && !res.rejected) {
        addToast('Report submitted. Thank you for keeping the community safe.');
        return true;
      }
      addToast((res.usedServer && res.rejected && res.error) || 'Could not submit report.');
      return false;
    },
    [addToast],
  );
  const handleSendDm = useCallback(
    async (text: string) => {
      const currentUid = uidRef.current;
      const curRec = dmRecipientRef.current;
      if (!currentUid || !curRec) return false;
      const clientMsgId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await sendDirectMessageOnline({
        toUid: curRec.uid,
        text,
        clientMsgId,
        serverOffsetMs: serverOffsetMsRef.current,
      });
      if (res.usedServer && !res.rejected) {
        if (typeof res.walletRev === 'number' && Number.isFinite(res.walletRev)) {
          walletRevRef.current = Math.max(walletRevRef.current, Math.floor(res.walletRev));
        }
        if (typeof res.nextBuddyCoins === 'number') {
          const nextBc = capBuddyCoins(res.nextBuddyCoins);
          applyAuthoritativeBuddyCoins(nextBc);
          const patched = { ...stateRef.current, buddyCoins: nextBc };
          stateRef.current = patched;
          saveLocal(patched, currentUid);
          setState((prev) => ({ ...prev, buddyCoins: nextBc }));
        }
        if (res.buddyCoinAwardedToSender) {
          addToast('Mutual Buddy Streak! +1 Buddy Coin awarded.');
        } else if (res.streakMaintainedNow && res.streak) {
          addToast(`${res.streak.streakCount}-day Buddy Streak maintained!`);
        }
        return true;
      }
      addToast((res.usedServer && res.rejected && res.error) || 'Message could not be sent.');
      return false;
    },
    [addToast, saveLocal],
  );
  const handleOpenGiftCompose = useCallback(
    (target: PlayerProfile) => setGiftModal({ mode: 'compose', target, trade: null }),
    [],
  );
  const handleOpenGiftReview = useCallback(
    (tr: TradeOffer) => setGiftModal({ mode: 'review', target: null, trade: tr }),
    [],
  );
  const handleAcceptTrade = useCallback(
    async (id: string): Promise<boolean> => {
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (!currentUid) return false;
      try {
        const res = await getWriteQueue(currentUid, capturedSeq).enqueue(() =>
          acceptGiftOffer(id, sidRef.current, handleKicked, serverOffsetMsRef.current),
        );
        if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return false;
        if (res.status === 'accepted') {
          addToast('Gift accepted!');
        } else if (res.status === 'expired') {
          addToast('This gift has already expired.');
        } else {
          addToast(`Gift is already ${res.status}.`);
        }
        return true;
      } catch (err) {
        if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
          recordFirestoreError(err, OperationType.UPDATE, `trades/${id}`);
          addToast(formatFirebaseError(err));
        }
        return false;
      }
    },
    [addToast, getWriteQueue, handleKicked],
  );
  const handleRejectTrade = useCallback(
    async (id: string): Promise<boolean> => {
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (!currentUid) return false;
      try {
        const res = await getWriteQueue(currentUid, capturedSeq).enqueue(() =>
          rejectGiftOffer(id, sidRef.current, handleKicked, serverOffsetMsRef.current),
        );
        if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return false;
        if (res.status === 'rejected') {
          addToast('Gift declined');
        } else if (res.status === 'expired') {
          addToast('This gift has already expired.');
        } else {
          addToast(`Gift is already ${res.status}.`);
        }
        return true;
      } catch (err) {
        if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
          recordFirestoreError(err, OperationType.UPDATE, `trades/${id}`);
          addToast(formatFirebaseError(err));
        }
        return false;
      }
    },
    [addToast, getWriteQueue, handleKicked],
  );
  const handleCancelTrade = useCallback(
    async (id: string): Promise<boolean> => {
      const currentUid = uidRef.current;
      const capturedSeq = authSeqRef.current;
      if (!currentUid) return false;
      try {
        const status = await getWriteQueue(currentUid, capturedSeq).enqueue(() =>
          endSenderOffer(id, 'cancelled', sidRef.current, handleKicked, serverOffsetMsRef.current),
        );
        if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return false;
        if (status === 'cancelled') {
          addToast('Gift cancelled & refunded');
        } else if (status === 'expired') {
          addToast('Gift expired & refunded');
        } else {
          addToast(`Gift is already ${status}.`);
        }
        return true;
      } catch (err) {
        if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
          recordFirestoreError(err, OperationType.UPDATE, `trades/${id}`);
          addToast(formatFirebaseError(err));
        }
        return false;
      }
    },
    [addToast, getWriteQueue, handleKicked],
  );
  const handleSearchPlayers = useCallback(async (q: string) => {
    const currentUid = uidRef.current;
    if (!currentUid) return [];
    try {
      return await searchPlayersByUsername(q, currentUid);
    } catch (err) {
      recordFirestoreError(err, OperationType.LIST, 'players');
      return [];
    }
  }, []);

  const handleToggleSetting = useCallback(
    (key: 'sfx' | 'vib' | 'anim') => {
      updateState(
        (prev) => ({
          ...prev,
          set: { ...prev.set, [key]: prev.set[key] ? 0 : 1 },
        }),
        1500,
      );
    },
    [updateState],
  );
  const handleApplyGraphics = useCallback(
    (next: GraphicsSettings) => {
      const normalized = normalizeGraphicsSettings(next);
      writeGraphicsSettings(uidRef.current, normalized);
      setGraphicsSettings(normalized);
      addToast(`Graphics preset updated (${normalized.preset.toUpperCase()})`);
    },
    [addToast],
  );
  const handleOpenErrorLog = useCallback(() => setErrorLogOpen(true), []);
  const handleCloseErrorLog = useCallback(() => setErrorLogOpen(false), []);
  const handleCloseUnlockModal = useCallback(() => setUnlockModal(null), []);
  const handleOpenAuthFromSettings = useCallback(() => {
    setSettingsOpen(false);
    if (uidRef.current) openOwnProfile();
    else setGateOpen(true);
  }, [openOwnProfile]);
  const handleOpenErrorLogFromSettings = useCallback(() => {
    setSettingsOpen(false);
    setErrorLogOpen(true);
  }, []);
  const handleRetrySyncFromErrorLog = useCallback(() => {
    setErrorLogOpen(false);
    handleSaveCloudNow();
  }, [handleSaveCloudNow]);
  const handleClearErrorLog = useCallback(() => {
    clearErrorLog();
    setDismissedErrorId(null);
    addToast('Error log cleared');
  }, [addToast]);
  const handleCopiedToast = useCallback(() => addToast('Error details copied!'), [addToast]);
  const handleSelectNotification = useCallback((n: NotificationItem) => {
    setNotifsOpen(false);
    const currentUid = uidRef.current;
    if (currentUid && !n.read && !markingNotifIdsRef.current.has(n.id)) {
      markingNotifIdsRef.current.add(n.id);
      void markNotificationsRead(currentUid, [n.id])
        .catch(() => null)
        .finally(() => markingNotifIdsRef.current.delete(n.id));
    }
    if (n.type === 'dm' && n.from) {
      const livePeer =
        peerProfilesRef.current[n.from] || leaderboardRef.current.find((p) => p.id === n.from);
      setDmRecipient({
        uid: n.from,
        name: livePeer?.username || n.fromName || 'Player',
        cc: livePeer?.countryCode || n.fromCc || '',
        avatarUrl: livePeer
          ? typeof livePeer.avatarUrl === 'string'
            ? livePeer.avatarUrl
            : ''
          : n.fromAvatarUrl,
      });
      setTab('rivals');
      setPlayersSubTab('dm');
    } else if (
      n.type === 'friend_request' ||
      n.type === 'friend_accepted' ||
      n.type === 'streak_maintained' ||
      n.type === 'streak_at_risk' ||
      n.type === 'buddy_coin_reward'
    ) {
      setTab('rivals');
      setPlayersSubTab(n.linkSubTab || 'friends');
    } else {
      setTab('trade');
      setGiftsSubTab(n.type === 'new_offer' ? 'in' : 'hist');
    }
  }, []);
  const handleDismissSocialToast = useCallback((id: string) => {
    const directTimer = socialToastTimersRef.current.get(id);
    if (directTimer) {
      window.clearTimeout(directTimer);
      socialToastTimersRef.current.delete(id);
    }
    setSocialToasts((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.type === 'dm' && target.fromUid) {
        const groupedKey = `dm:${target.fromUid}`;
        const groupedTimer = socialToastTimersRef.current.get(groupedKey);
        if (groupedTimer) {
          window.clearTimeout(groupedTimer);
          socialToastTimersRef.current.delete(groupedKey);
        }
      }
      return prev.filter((item) => item.id !== id);
    });
  }, []);
  const handleSelectSocialToast = useCallback(
    (toast: SocialToastNotification) => {
      handleDismissSocialToast(toast.id);
      const currentUid = uidRef.current;
      if (currentUid && !markingNotifIdsRef.current.has(toast.id)) {
        markingNotifIdsRef.current.add(toast.id);
        void markNotificationsRead(currentUid, [toast.id])
          .catch(() => null)
          .finally(() => markingNotifIdsRef.current.delete(toast.id));
      }
      if (toast.type === 'dm' && toast.fromUid) {
        setDmRecipient({
          uid: toast.fromUid,
          name: toast.fromName || 'Player',
          cc: toast.fromCc || '',
          avatarUrl: toast.fromAvatarUrl,
        });
        setTab('rivals');
        setPlayersSubTab('dm');
      } else if (
        toast.type === 'friend_request' ||
        toast.type === 'friend_accepted' ||
        toast.type === 'streak_maintained' ||
        toast.type === 'streak_at_risk' ||
        toast.type === 'buddy_coin_reward'
      ) {
        setTab('rivals');
        setPlayersSubTab(toast.linkSubTab || 'friends');
      } else {
        setTab('trade');
        setGiftsSubTab(toast.type === 'new_offer' ? 'in' : 'hist');
      }
    },
    [handleDismissSocialToast],
  );
  const handleGiftFromProfile = useCallback((p: PlayerProfile) => {
    setProfileView(null);
    setGiftModal({ mode: 'compose', target: p, trade: null });
  }, []);
  const handleMessageFromProfile = useCallback((p: PlayerProfile) => {
    setProfileView(null);
    const rec: DmRecipient = { uid: p.id, name: p.username, cc: p.countryCode, avatarUrl: p.avatarUrl };
    setDmRecipient(rec);
    setTab('rivals');
    setPlayersSubTab('dm');
  }, []);
  const handleSignOutCb = useCallback(() => void handleSignOut(), [handleSignOut]);
  const handleClaimTabHere = useCallback(() => {
    if (kickedRef.current) {
      window.location.reload();
      return;
    }
    try {
      localStorage.setItem(TAB_LOCK_KEY, JSON.stringify({ id: sidRef.current, t: Date.now() }));
    } catch {
      // ignore storage errors
    }
    otherTabLockedRef.current = false;
    setOtherTabLocked(false);
  }, []);

  const handleCopyBannerError = useCallback(async () => {
    const header = [
      `Project: ${FIREBASE_CONFIG.projectId || 'unset'}`,
      'Database: (default)',
      `Auth UID: ${uid || 'signed-out'}${user?.email ? ` (${user.email})` : ''}`,
    ].join(' | ');
    const report = `${header}\n\n${formatErrorLogReport(appErrors)}`;
    try {
      await navigator.clipboard.writeText(report);
      addToast('Error details copied!');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = report;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      addToast('Error details copied!');
    }
  }, [uid, user?.email, appErrors, addToast]);

  const latestBannerError = appErrors.length > 0 && appErrors[0].id !== dismissedErrorId ? appErrors[0] : null;

  const currentTabMeta = TAB_META[tab];

  const localDerivedClaims = useMemo(
    () => collectHistoricalCanonicalClaims({ uid: uid || 'local', saveState: state }),
    [uid, state],
  );
  const mergedClaimedCanonicalKeys = useMemo(() => {
    if (claimedCanonicalKeys.length === 0) return localDerivedClaims.claimedCanonicalKeys;
    const next = new Set(localDerivedClaims.claimedCanonicalKeys);
    for (const k of claimedCanonicalKeys) next.add(k);
    return Array.from(next);
  }, [claimedCanonicalKeys, localDerivedClaims.claimedCanonicalKeys]);
  const mergedPermanentClaimHistory = useMemo(() => {
    if (permanentClaimHistory.length === 0) return localDerivedClaims.claims;
    const map = new Map<string, PermanentRewardClaimRecord>();
    for (const r of localDerivedClaims.claims) {
      const dk = r.repeatable ? `${r.canonicalRewardKey}__${r.txId}` : r.canonicalRewardKey;
      map.set(dk, r);
    }
    for (const r of permanentClaimHistory) {
      const dk = r.repeatable ? `${r.canonicalRewardKey}__${r.txId}` : r.canonicalRewardKey;
      const existing = map.get(dk);
      if (!existing || (existing.reconciledFromLegacy && !r.reconciledFromLegacy)) {
        map.set(dk, r);
      }
    }
    return Array.from(map.values()).sort((a, b) => (b.claimedAtMs || 0) - (a.claimedAtMs || 0));
  }, [permanentClaimHistory, localDerivedClaims.claims]);

  const unclaimedSummary = useMemo(
    () => getUnclaimedRewardsSummary(state, srvMinute * 60_000, rankPosition, mergedClaimedCanonicalKeys),
    [state, srvMinute, rankPosition, mergedClaimedCanonicalKeys],
  );

  const equippedCosmetics = useMemo(() => getEquippedCosmetics(state), [state.cos, state.cosEq]);
  const effectiveCosmetics = useMemo(
    () => resolveEffectiveCosmeticPreview(state, previewLoadout),
    [state, previewLoadout],
  );
  const previewFrameId = previewLoadout.frame;
  const previewNameEffectId = previewLoadout.nameEffect;
  const previewAnimId = previewLoadout.anim;
  const previewLandmarkId = effectiveCosmetics.landmarkId || null;

  const friendUids = useMemo(() => friendships.map((f) => f.friendUid), [friendships]);
  const activeSocialPeerKey = useMemo(() => {
    const ordered: string[] = [];
    const seen = new Set<string>();
    const pushPeer = (candidate: string | undefined | null) => {
      if (!candidate || candidate === uid || candidate === 'offline' || seen.has(candidate)) return;
      seen.add(candidate);
      ordered.push(candidate);
    };
    for (const th of dmThreads) pushPeer(th.otherUid);
    for (const r of friendRequests) {
      if (r.status === 'pending') {
        pushPeer(r.fromUid);
        pushPeer(r.toUid);
      }
    }
    for (const f of friendships) pushPeer(f.friendUid);
    for (const b of blockedUids) pushPeer(b);
    return ordered.slice(0, 60).sort().join('|');
  }, [uid, friendships, friendRequests, dmThreads, blockedUids]);

  const focusedSocialPeerKey = useMemo(() => {
    const pool = new Set(activeSocialPeerKey ? activeSocialPeerKey.split('|') : []);
    const extra: string[] = [];
    for (const candidate of [profileView?.id, dmRecipient?.uid]) {
      if (
        candidate &&
        candidate !== uid &&
        candidate !== 'offline' &&
        !pool.has(candidate) &&
        !extra.includes(candidate)
      ) {
        extra.push(candidate);
      }
    }
    return extra.sort().join('|');
  }, [uid, activeSocialPeerKey, profileView?.id, dmRecipient?.uid]);

  const handlePeerProfileUpdates = useCallback(
    (nextMap: Record<string, PlayerProfile>) => {
      if (signingOutRef.current || !uidRef.current) return;
      setPeerProfiles((prev) => {
        const merged = { ...prev, ...nextMap };
        for (const [peerId, prof] of Object.entries(nextMap)) {
          const prevUrl = prev[peerId]?.avatarUrl ?? '';
          const prevVer = prev[peerId]?.avatarVer ?? 0;
          const nextUrl = typeof prof.avatarUrl === 'string' ? prof.avatarUrl : '';
          const nextVer =
            typeof prof.avatarVer === 'number' && Number.isFinite(prof.avatarVer)
              ? prof.avatarVer
              : 0;
          syncPlayerAvatarMeta(peerId, nextUrl, nextVer);
          if (prevUrl !== nextUrl || prevVer !== nextVer) {
            void loadPlayerAvatar(peerId, nextVer > 0 ? undefined : nextUrl, {
              authoritative: true,
              avatarVer: nextVer,
            });
          }
        }
        return merged;
      });
      setDmRecipient((cur) => {
        if (!cur) return cur;
        const p = nextMap[cur.uid];
        if (!p) return cur;
        const nextAv = typeof p.avatarUrl === 'string' ? p.avatarUrl : '';
        if (cur.name === p.username && cur.cc === p.countryCode && cur.avatarUrl === nextAv) {
          return cur;
        }
        return { ...cur, name: p.username, cc: p.countryCode, avatarUrl: nextAv };
      });
      setProfileView((cur) => {
        if (!cur || cur.id === uidRef.current || cur.id === 'offline') return cur;
        const p = nextMap[cur.id];
        if (!p) return cur;
        return p;
      });
    },
    [],
  );

  // Real-time listeners for active social peers so avatars, names, and lastSeen stay live across accounts
  useEffect(() => {
    void listenerEpoch;
    if (!uid || !cloudReady || !db || !activeSocialPeerKey || signingOutRef.current) return;
    const peerIds = activeSocialPeerKey.split('|').filter(Boolean);
    if (peerIds.length === 0) return;
    return registerRealtimeUnsub(subscribeActivePeerProfiles(peerIds, handlePeerProfileUpdates));
  }, [uid, cloudReady, activeSocialPeerKey, listenerEpoch, handlePeerProfileUpdates, registerRealtimeUnsub]);

  // Separate focused peer listener so opening a modal or DM thread never restarts the 60-peer pool
  useEffect(() => {
    void listenerEpoch;
    if (!uid || !cloudReady || !db || !focusedSocialPeerKey || signingOutRef.current) return;
    const peerIds = focusedSocialPeerKey.split('|').filter(Boolean);
    if (peerIds.length === 0) return;
    return registerRealtimeUnsub(subscribeActivePeerProfiles(peerIds, handlePeerProfileUpdates));
  }, [uid, cloudReady, focusedSocialPeerKey, listenerEpoch, handlePeerProfileUpdates, registerRealtimeUnsub]);

  // Live avatar URL lookup across active leaderboard, real-time peers, and own session
  const liveAvatarByUid = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of leaderboard) {
      if (p.avatarUrl) map[p.id] = p.avatarUrl;
      else if ((p.avatarVer ?? 0) > 0) map[p.id] = getCachedPlayerAvatar(p.id) || '';
      else if (typeof p.avatarUrl === 'string') map[p.id] = p.avatarUrl;
    }
    for (const [peerId, p] of Object.entries(peerProfiles)) {
      if (p.avatarUrl) map[peerId] = p.avatarUrl;
      else if ((p.avatarVer ?? 0) > 0) map[peerId] = getCachedPlayerAvatar(peerId) || '';
      else map[peerId] = typeof p.avatarUrl === 'string' ? p.avatarUrl : '';
    }
    if (uid) {
      map[uid] = ownAvatarUrl !== undefined
        ? (ownAvatarUrl ?? '')
        : (typeof pubProfile?.avatarUrl === 'string' ? pubProfile.avatarUrl : '');
    }
    return map;
  }, [peerProfiles, leaderboard, uid, ownAvatarUrl, pubProfile?.avatarUrl]);

  const effectiveBlockedProfiles = useMemo(() => {
    const out: Record<string, PlayerProfile> = { ...blockedProfiles };
    for (const bUid of blockedUids) {
      if (peerProfiles[bUid]) {
        out[bUid] = peerProfiles[bUid];
      }
    }
    return out;
  }, [blockedProfiles, blockedUids, peerProfiles]);

  const enrichedDmThreads = useMemo(() => {
    if (dmThreads.length === 0) return dmThreads;
    const friendMap = new Map(friendships.map((f) => [f.friendUid, f]));
    const lbMap = new Map(leaderboard.map((p) => [p.id, p]));
    return dmThreads.map((th) => {
      const f = friendMap.get(th.otherUid);
      const lb = lbMap.get(th.otherUid);
      const peer = peerProfiles[th.otherUid];
      const liveProfile = peer || lb;
      return {
        ...th,
        otherName:
          liveProfile?.username ||
          f?.friendName ||
          (th.otherName && th.otherName !== 'Friend' ? th.otherName : 'Leader'),
        otherCc: liveProfile?.countryCode || f?.friendCc || th.otherCc || 'PK',
        otherAvatarUrl: liveProfile
          ? typeof liveProfile.avatarUrl === 'string'
            ? liveProfile.avatarUrl
            : ''
          : f?.friendAvatarUrl || th.otherAvatarUrl || undefined,
        otherAvatarVer: liveProfile?.avatarVer,
      };
    });
  }, [dmThreads, friendships, leaderboard, peerProfiles]);

  const homeHeroSlot = useMemo(() => <HeroSlot stageEl={heroStageEl} />, [heroStageEl]);

  const flushBeforePwaReload = useCallback(async () => {
    sessionSyncCtrlRef.current.resetPendingDeltaOnTransition(Date.now(), true);
    if (
      uidRef.current &&
      cloudReadyRef.current &&
      pendingDirtyRef.current &&
      !kickedRef.current &&
      !needsOnboardingRef.current &&
      navigator.onLine !== false
    ) {
      await performCloudSync(true);
    } else if (authResolvedRef.current && !cloudLoadingRef.current && !needsOnboardingRef.current) {
      saveLocal(stateRef.current, uidRef.current);
    }
  }, [performCloudSync, saveLocal]);

  const handleOpenWhatsNewFromNotification = useCallback(() => {
    markUpdateActivationPendingWhatsNew(CURRENT_APP_VERSION);
    setSettingsOpen(false);
    setTab('whatsnew');
  }, []);

  const pwa = usePwaController({
    uid,
    isCloudSyncBusy: cloudSyncBusy || activeQueueOps > 0,
    isUploadingAvatar: avatarUploadBusy,
    flushBeforeReload: flushBeforePwaReload,
    onInstallOutcomeMessage: addToast,
    onOpenWhatsNewFromNotification: handleOpenWhatsNewFromNotification,
  });
  beginCriticalOpRef.current = pwa.beginCriticalOp;
  pwaVerifyVersionRef.current = pwa.verifyVersionNow;
  pwaMandatoryRef.current = pwa.mandatoryUpdateRequired;
  pwaApplyUpdateRef.current = pwa.applyUpdateNow;

  useEffect(() => {
    setMandatoryUpdateLocked(pwa.mandatoryUpdateRequired);
    if (typeof document === 'undefined') return;
    document.body.classList.toggle('update-locked', pwa.mandatoryUpdateRequired);
    return () => {
      document.body.classList.remove('update-locked');
    };
  }, [pwa.mandatoryUpdateRequired]);

  // Auto-open What's New once after activating a new version (stored strictly in localStorage)
  useEffect(() => {
    if (whatsNewAutoCheckedRef.current) return;
    if (HAS_FIREBASE_AUTH && !authResolved) return;
    if (gateOpen || needsOnboarding || otherTabLocked || kicked) return;
    if (uid && !cloudReady) return;
    whatsNewAutoCheckedRef.current = true;
    if (consumeAutoOpenWhatsNewVersion(CURRENT_APP_VERSION)) {
      setTab('whatsnew');
    }
  }, [authResolved, cloudReady, gateOpen, kicked, needsOnboarding, otherTabLocked, uid]);

  // Daily gift limit listener (automatically rotates at midnight Asia/Karachi time)
  useEffect(() => {
    void listenerEpoch;
    if (!uid || !cloudReady || needsOnboarding || kicked || !db || signingOutRef.current) return;
    const capturedUid = uid;
    const capturedSeq = authSeqRef.current;
    const dlKey = `${uid}_${dayKey}`;
    const unsub = registerRealtimeUnsub(
      onSnapshot(
        doc(db, 'dailyLimits', dlKey),
        (snap) => {
          if (!isSessionStillValid(uidRef.current, capturedUid, authSeqRef.current, capturedSeq)) return;
          setSentToday(snap.exists() ? Number(snap.data()?.count || 0) : 0);
        },
        (err) => handleSnapshotError(`dailyLimits/${dlKey}`, err),
      ),
    );
    return () => unsub();
  }, [uid, cloudReady, needsOnboarding, kicked, dayKey, listenerEpoch, handleSnapshotError, registerRealtimeUnsub]);

  useEffect(() => {
    resetAdsSyncCache();
    setAdsProgress((prev) => (prev && prev.uid === (uid || '') ? prev : null));
    setAdsError(null);
  }, [uid]);

  useEffect(() => {
    if (tab !== 'ads') {
      adsProgressAbortRef.current?.abort();
      adsProgressAbortRef.current = null;
      return;
    }
    void refreshAdsProgress();
    return () => {
      adsProgressAbortRef.current?.abort();
      adsProgressAbortRef.current = null;
    };
  }, [tab, uid, refreshAdsProgress]);

  if (standaloneLegalDoc) {
    return (
      <ThemeSystemProvider themeId={activeThemeId}>
        <LegalPageView
          standalone
          docId={standaloneLegalDoc}
          onSelectDoc={(nextDoc) => {
            setStandaloneLegalDoc(nextDoc);
            if (typeof window !== 'undefined') {
              window.history.pushState({}, '', pathForLegalDoc(nextDoc));
            }
          }}
          onBack={() => {
            setStandaloneLegalDoc(null);
            if (typeof window !== 'undefined') {
              window.history.pushState({}, '', '/');
            }
          }}
        />
      </ThemeSystemProvider>
    );
  }

  if (pwa.mandatoryUpdateRequired) {
    return (
      <ThemeSystemProvider themeId={activeThemeId}>
        <MandatoryUpdateScreen
          visible
          isOnline={pwa.isOnline}
          updateInfo={pwa.updateInfo}
          updatePhase={pwa.updatePhase}
          updateStatusText={pwa.updateStatusText}
          updateError={pwa.updateError}
          hasCriticalOpsActive={pwa.hasCriticalOpsActive}
          onUpdateNow={() => void pwa.applyUpdateNow()}
          onRecheckVersion={() => void pwa.verifyVersionNow(true)}
        />
      </ThemeSystemProvider>
    );
  }

  const showLoadingScreen =
    (HAS_FIREBASE_AUTH && !authResolved) ||
    cloudLoading ||
    (Boolean(uid) &&
      !gateOpen &&
      !needsOnboarding &&
      !cloudReady &&
      (playerLoadingState.phase === 'loading' ||
        playerLoadingState.phase === 'error' ||
        playerLoadingState.phase === 'update_required'));

  if (showLoadingScreen) {
    return (
      <ThemeSystemProvider themeId={activeThemeId}>
        <LoadingScreen
          loadingState={playerLoadingState}
          playerEmail={user?.email || null}
          onRetryFailedStep={() => void handleRetryLoadingStep()}
          onReturnToLogin={() => void handleSignOut()}
          onTriggerUpdateNow={() => void pwa.applyUpdateNow()}
        />
      </ThemeSystemProvider>
    );
  }

  if (otherTabLocked || kicked) {
    return (
      <ThemeSystemProvider themeId={activeThemeId}>
        <div className="modal" role="alertdialog" aria-modal="true">
          <div className="card">
            <h2>{kicked ? 'Signed in elsewhere' : 'Game already open'}</h2>
            <p>
              {kicked
                ? 'Another browser session took over this account to prevent duplicate cloud saves.'
                : 'Country Economy Tycoon is active in another tab.'}
            </p>
            <div className="acts">
              <button type="button" className="btn gold" onClick={handleClaimTabHere}>
                Use Here Instead
              </button>
            </div>
          </div>
        </div>
      </ThemeSystemProvider>
    );
  }

  return (
    <ThemeSystemProvider themeId={activeThemeId}>
      <OfflineStatusPill isOnline={pwa.isOnline} />
      {latestBannerError && (
        <div id="errBanner" role="alert" aria-live="assertive">
          <div className="err-banner-top">
            <span className={`err-badge err-badge--${latestBannerError.source}`}>
              {latestBannerError.source.toUpperCase()}
            </span>
            {latestBannerError.code && <code className="err-code">{latestBannerError.code}</code>}
            {latestBannerError.path && <span className="err-path">{latestBannerError.path}</span>}
            {appErrors.length > 1 && (
              <small className="dim" style={{ marginLeft: 'auto' }}>
                +{appErrors.length - 1} more
              </small>
            )}
          </div>
          <div className="err-banner-msg">{latestBannerError.message}</div>
          <div className="err-banner-acts">
            <button type="button" className="primary" onClick={handleOpenErrorLog}>
              Details / Fix
            </button>
            <button type="button" className="copy" onClick={() => void handleCopyBannerError()}>
              Copy
            </button>
            <button type="button" onClick={() => setDismissedErrorId(latestBannerError.id)}>
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div id="toast" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id}>{t.text}</div>
        ))}
      </div>

      {floats.map((f) => (
        <div
          key={f.id}
          className="fl"
          style={{ left: f.x, top: f.y, color: f.color }}
        >
          {f.text}
        </div>
      ))}

      {gateOpen ? (
        <LoginGate
          selectedCountry={state.country}
          onSelectCountry={handleSelectCountry}
          onGoogleLogin={handleGoogleLogin}
          onEmailAuth={handleEmailAuth}
          onPlayOffline={handlePlayOffline}
          onOpenLegalDoc={handleOpenLegalDoc}
          authMsg={authMsg}
          inactivityNotice={inactivityNotice}
        />
      ) : uid && aiRestriction?.restricted && aiRestriction.restrictedUntilMs > Date.now() + serverOffsetMs ? (
        <TemporaryRestrictionScreen
          restriction={aiRestriction}
          serverOffsetMs={serverOffsetMs}
          email={user?.email}
          onUnlocked={handleCheckRestrictionUnlock}
          onRestrictionUpdated={setAiRestriction}
          onSignOut={() => void handleSignOut()}
        />
      ) : (
        <>
      <aside className="brand" aria-hidden="true">
        <div className="bm">
          <Landmark size={22} strokeWidth={2.2} />
        </div>
        <div>
          <b>Country Economy</b>
          <small>Tycoon</small>
        </div>
      </aside>

      <div id="app">
        <TopBar
          state={state}
          serverOffsetMs={serverOffsetMs}
          uid={uid}
          pubProfile={pubProfile}
          ownAvatarUrl={ownAvatarUrl}
          rankPosition={rankPosition}
          unreadNotifs={unreadNotifs}
          hasPendingUpdate={pwa.hasDismissedUpdatePending}
          previewFrameId={previewFrameId}
          previewNameEffectId={previewNameEffectId}
          onNavigateHome={handleNavigateHome}
          onOpenProfile={openOwnProfile}
          onOpenSettings={handleOpenSettings}
          onOpenNotifications={handleOpenNotifications}
          onOpenAuth={handleOpenAuth}
          onOpenDiamondStore={handleOpenDiamondStore}
        />

        {inactivityState.phase === 'saving' && (
          <div role="status" aria-live="polite" className="app-status-banner app-status-banner--info">
            <span className="app-status-main">
              <Clock size={15} className="app-status-icon" />
              <span>Two minutes of inactivity detected — saving your progress and pausing the game…</span>
            </span>
          </div>
        )}

        {inactivityState.phase === 'challenge_required' && (
          <div
            className="inactivity-challenge-shield"
            role="dialog"
            aria-modal="true"
            aria-labelledby="inactivity-challenge-title"
            aria-describedby="inactivity-challenge-description"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                return;
              }
              if (event.key === 'Tab') {
                const focusable = Array.from(
                  event.currentTarget.querySelectorAll<HTMLElement>('input:not([disabled]), button:not([disabled])'),
                );
                if (focusable.length <= 1) {
                  event.preventDefault();
                  focusable[0]?.focus();
                  return;
                }
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                  event.preventDefault();
                  last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                  event.preventDefault();
                  first.focus();
                }
              }
            }}
          >
            <section className="inactivity-challenge-card">
              <div className="inactivity-challenge-icon" aria-hidden="true">⏸</div>
              <p className="inactivity-challenge-eyebrow">GAME PAUSED</p>
              <h2 id="inactivity-challenge-title">Still there?</h2>
              <p id="inactivity-challenge-description">
                Your game was paused after 2 minutes without activity. Enter the code below to continue.
              </p>
              <div className="inactivity-challenge-code" aria-label={`Verification code ${inactivityChallengeCode}`}>
                {inactivityChallengeCode.split('').map((character, index) => (
                  <span key={`${character}-${index}`}>{character}</span>
                ))}
              </div>
              <form
                className="inactivity-challenge-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (
                    inactivityChallengeCode &&
                    inactivityChallengeInput.trim().toUpperCase() === inactivityChallengeCode
                  ) {
                    const resumedAt = Date.now();
                    lastActivityRef.current = resumedAt;
                    inactivityCtrlRef.current?.resumeAfterChallenge(resumedAt);
                    return;
                  }
                  setInactivityChallengeCode(generateInactivityVerificationCode());
                  setInactivityChallengeInput('');
                  setInactivityChallengeMessage('That code did not match. A new code has been generated. Try again.');
                }}
              >
                <label htmlFor="inactivity-challenge-input">Enter the code shown above</label>
                <input
                  id="inactivity-challenge-input"
                  type="text"
                  value={inactivityChallengeInput}
                  onChange={(event) => setInactivityChallengeInput(event.target.value.toUpperCase().slice(0, 6))}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={6}
                  autoFocus
                  placeholder="6-character code"
                  aria-label="Enter the six-character verification code"
                />
                {inactivityChallengeMessage && (
                  <p className="inactivity-challenge-error" role="alert">{inactivityChallengeMessage}</p>
                )}
                {inactivityState.saveError && (
                  <p className="inactivity-challenge-save-note" role="status">
                    {inactivityState.saveError} Your session has not been logged out.
                  </p>
                )}
                <button type="submit" disabled={inactivityChallengeInput.trim().length !== 6}>
                  Resume game
                </button>
              </form>
              <p className="inactivity-challenge-footnote">Your account stays signed in. A wrong code simply generates another one.</p>
            </section>
          </div>
        )}


        {economyRestriction?.restricted &&
          economyRestriction.restrictedUntilMs > (state.t || Date.now() + serverOffsetMs) && (() => {
            const remMs = Math.max(
              0,
              economyRestriction.restrictedUntilMs - (state.t || Date.now() + serverOffsetMs),
            );
            const mins = Math.floor(remMs / 60_000);
            const secs = Math.floor((remMs % 60_000) / 1000);
            const mmss = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
            return (
              <div
                role="alert"
                className="app-status-banner app-status-banner--warn"
              >
                <div className="app-status-main app-status-main--start">
                  <ShieldAlert size={16} className="app-status-icon" />
                  <div>
                    <b>Temporary Economy Safeguard ({mmss} remaining)</b>
                    <p className="app-status-sub">
                      {economyRestriction.reason} You can still view your nation, stats, and account while mining, tax collection, offline rewards, and reward claims automatically unlock in {mmss}.
                    </p>
                  </div>
                </div>
                <span className="app-status-code-pill">
                  {economyRestriction.violationCode} · {mmss}
                </span>
              </div>
            );
          })()}

        {createPortal(
          <HeroPanel
            state={state}
            graphics={graphicsSettings}
            tradeTier={tradeTier}
            rankPosition={rankPosition}
            serverOffsetMs={serverOffsetMs}
            showCity={tab === 'home' || tab === 'build'}
            hidden={tab !== 'home' && tab !== 'build'}
            selectedBuildingId={selectedBuildingId}
            focusRequest={focusRequest}
            previewAnimId={previewAnimId}
            previewLandmarkId={previewLandmarkId}
            landmarkFocusRequest={landmarkFocusRequest}
            economyRestriction={economyRestriction}
            onCollectTax={handleCollectTax}
            onActivateGemBoost={handleActivateGemBoost}
            onNavigateTab={setTab}
            onSelectBuilding={handleSelectBuilding}
            onBuyBuilding={handleBuyBuilding}
            onUpgradeBuilding={handleUpgradeBuilding}
            onDemolishBuilding={handleDemolishBuilding}
            onSetBuildingPolicy={handleSetBuildingPolicy}
            onChangeTimeMode={handleChangeTimeMode}
            onChangeWeather={handleChangeWeather}
            onPerfStats={handlePerfStats}
          />,
          heroStageEl,
        )}

        {tab !== 'home' && tab !== 'build' && (
          <div hidden aria-hidden="true">
            <HeroSlot stageEl={heroStageEl} />
          </div>
        )}

        {tab === 'home' ? (
          <div className="main main--home">
            <HomeDashboard
              state={state}
              uid={uid}
              pubProfile={pubProfile}
              ownAvatarUrl={ownAvatarUrl}
              leaderboard={leaderboard}
              lbLoaded={lbLoaded}
              friendUids={friendUids}
              rankPosition={rankPosition}
              serverOffsetMs={serverOffsetMs}
              heroSlot={homeHeroSlot}
              onNavigateTab={setTab}
              onNavigateShopSub={setShopSubTab}
              onOpenAvatarEditor={handleOpenAvatarEditor}
              onOpenPlayerProfile={handleOpenPlayerProfileCb}
            />
          </div>
        ) : (
        <div className={`main ${tab === 'build' ? 'main--build' : 'main--full'}`}>
          {tab === 'build' && <HeroSlot stageEl={heroStageEl} />}

          <div className="card">
            {tab !== 'whatsnew' && (
              <div className="tabs">
                <div className="ttl-ic">
                  <TabIcon tab={tab} size={20} />
                </div>
                <div>
                  <b>{currentTabMeta.label}</b>
                  <small>{currentTabMeta.subtitle}</small>
                </div>
              </div>
            )}

            <div key={tab} className="tab-panel-enter">
              {tab === 'whatsnew' && (
                <WhatsNewPanel
                  viewedVersion={resolveViewedChangelogVersion(
                    localViewedChangelogVer || state.viewedChangelogVersion,
                    uid,
                  )}
                  onMarkViewed={handleMarkChangelogViewed}
                  onBack={handleNavigateHome}
                />
              )}
              {tab === 'build' && (
                <BuildTab
                  state={state}
                  serverOffsetMs={serverOffsetMs}
                  onBuyBuilding={handleBuyBuilding}
                  onUpgradeBuilding={handleUpgradeBuilding}
                  onDemolishBuilding={handleDemolishBuilding}
                  onFocusBuilding={handleFocusBuilding}
                  onOpenQueueStore={handleOpenQueueStore}
                />
              )}
              {tab === 'gov' && (
                <Suspense
                  fallback={
                    <div className="tab-loading" role="status">
                      <div className="tab-loading-skel" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <span>Loading Governance…</span>
                    </div>
                  }
                >
                  <GovtTab
                    state={state}
                    subTab={govtSubTab}
                    uid={uid}
                    projects={projects}
                    liveProjectProgress={liveProjectProgress}
                    serverOffsetMs={serverOffsetMs}
                    isUserActive={
                      Date.now() - lastActivityRef.current < INACTIVITY_TIMEOUT_MS &&
                      !Boolean(inactivityCtrlRef.current?.isInteractionLocked)
                    }
                    onChangeSubTab={setGovtSubTab}
                    onFixInfra={handleFixInfra}
                    onUpgradeBuilding={handleUpgradeBuilding}
                    onStartProject={handleStartProjectCb}
                    onPayProjectStage={handlePayProjectStageCb}
                    onUnlockTech={handleUnlockTech}
                    onStartResearch={handleStartResearch}
                    onStartLocalMegaProject={handleStartLocalMegaProject}
                    onAdvanceLocalMegaProjectStage={handleAdvanceLocalMegaProjectStage}
                    onClaimLocalMegaProjectStageMilestone={handleClaimLocalMegaProjectStageMilestone}
                    onClaimLocalMegaProject={handleClaimLocalMegaProject}
                    onEnactDecision={handleEnactDecision}
                    onBorrowBond={handleBorrowBond}
                    onRepayBond={handleRepayBond}
                    onSendEnvoy={handleSendEnvoy}
                    onSignTreaty={handleSignTreaty}
                    onResolveDynamicEvent={handleResolveDynamicEvent}
                  />
                </Suspense>
              )}
              {tab === 'policy' && (
                <Suspense
                  fallback={
                    <div className="tab-loading" role="status">
                      <div className="tab-loading-skel" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <span>Loading Policies…</span>
                    </div>
                  }
                >
                  <PolicyTab
                    state={state}
                    uid={uid}
                    serverOffsetMs={serverOffsetMs}
                    onCommitFiscalReform={handleCommitFiscalReform}
                    onChangePolicyStance={handleChangePolicyStance}
                    onSetBuildingPolicy={handleSetBuildingPolicy}
                    onChangeGov={handleChangeGov}
                    onResetGame={handleResetGame}
                    onSaveCloudNow={handleSaveCloudNow}
                  />
                </Suspense>
              )}
              {tab === 'rivals' && (
                <Suspense
                  fallback={
                    <div className="tab-loading" role="status">
                      <div className="tab-loading-skel" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <span>Loading Players…</span>
                    </div>
                  }
                >
                  <PlayersTab
                    state={state}
                    uid={uid}
                    ready={cloudReady}
                    subTab={playersSubTab}
                    leaderboard={leaderboard}
                    peerProfiles={peerProfiles}
                    ownAvatarUrl={ownAvatarUrl}
                    ownAvatarVer={pubProfile?.avatarVer}
                    lbLoaded={lbLoaded}
                    serverOffsetMs={serverOffsetMs}
                    friendships={friendships}
                    friendRequests={friendRequests}
                    blockedUids={blockedUids}
                    blockedProfiles={effectiveBlockedProfiles}
                    buddyStreaks={buddyStreaks}
                    dmThreads={enrichedDmThreads}
                    dmMessages={mergedDmMessages}
                    dmRecipient={dmRecipient}
                    dmHasMoreOlder={dmHasMoreOlder}
                    dmLoadingOlder={dmLoadingOlder}
                    onChangeSubTab={setPlayersSubTab}
                    onOpenLogin={handleOpenLoginGate}
                    onOpenProfile={handleOpenPlayerProfileCb}
                    onStartGift={handleStartGiftCb}
                    onOpenDm={handleOpenDm}
                    onBackDm={handleBackDm}
                    onSendDm={handleSendDm}
                    onMarkDmRead={handleMarkDmRead}
                    onLoadOlderDm={handleLoadOlderDm}
                    onSearchPlayers={handleSearchPlayers}
                    onSendFriendRequest={handleSendFriendRequest}
                    onRespondFriendRequest={handleRespondFriendRequest}
                    onRemoveFriend={handleRemoveFriend}
                    onBlockPlayer={handleBlockPlayer}
                    onReportPlayer={handleReportPlayer}
                  />
                </Suspense>
              )}
              {tab === 'stickers' && (
                <Suspense
                  fallback={
                    <div className="tab-loading" role="status">
                      <div className="tab-loading-skel" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <span>Loading Stickers…</span>
                    </div>
                  }
                >
                  <StickersTab
                    state={state}
                    serverOffsetMs={serverOffsetMs}
                    onFuseSticker={handleFuseSticker}
                    onBuyCrate={handleBuyStickerCrate}
                    onBuyStickerWithDiamonds={handleBuyStickerWithDiamonds}
                    onEquipSticker={handleEquipSticker}
                  />
                </Suspense>
              )}
              {tab === 'trade' && (
                <Suspense
                  fallback={
                    <div className="tab-loading" role="status">
                      <div className="tab-loading-skel" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <span>Loading Gifting…</span>
                    </div>
                  }
                >
                  <GiftsTab
                    uid={uid}
                    ready={cloudReady}
                    lbLoaded={lbLoaded}
                    subTab={giftsSubTab}
                    trades={trades}
                    leaderboard={leaderboard}
                    peerProfiles={peerProfiles}
                    sentToday={sentToday}
                    nowSrvMs={giftsNowSrvMs}
                    onChangeSubTab={setGiftsSubTab}
                    onOpenLogin={handleOpenLoginGate}
                    onOpenGiftCompose={handleOpenGiftCompose}
                    onOpenGiftReview={handleOpenGiftReview}
                    onAcceptTrade={handleAcceptTrade}
                    onRejectTrade={handleRejectTrade}
                    onCancelTrade={handleCancelTrade}
                    onSearchPlayers={handleSearchPlayers}
                  />
                </Suspense>
              )}
              {tab === 'quest' && (
                <Suspense
                  fallback={
                    <div className="tab-loading" role="status">
                      <div className="tab-loading-skel" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <span>Loading Rewards…</span>
                    </div>
                  }
                >
                  <QuestsTab
                    state={state}
                    uid={uid}
                    dayKey={dayKey}
                    weekKey={weekKey}
                    rankPosition={rankPosition}
                    serverOffsetMs={serverOffsetMs}
                    claimingRewardId={claimingRewardId}
                    claimedCanonicalKeys={mergedClaimedCanonicalKeys}
                    permanentClaimHistory={mergedPermanentClaimHistory}
                    onClaimDailySlot={handleClaimDailySlot}
                    onClaimDailyQuest={handleClaimDailyQuest}
                    onClaimWeekly={handleClaimWeeklyMission}
                    onClaimAchievement={handleClaimAchievement}
                    onClaimChallenge={handleClaimChallenge}
                    onClaimMilestone={handleClaimMilestone}
                  />
                </Suspense>
              )}
              {tab === 'ads' && (
                <Suspense
                  fallback={
                    <div className="tab-loading" role="status">
                      <div className="tab-loading-skel" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <span>Loading Ads…</span>
                    </div>
                  }
                >
                  <AdsTab
                    state={state}
                    uid={uid}
                    isOnline={isOnlineRef.current}
                    serverOffsetMs={serverOffsetMs}
                    adsProgress={adsProgress}
                    adsServerStatus={adsServerStatus}
                    adsLoading={adsLoading}
                    adsError={adsError}
                    onRefreshProgress={refreshAdsProgress}
                    onReconcileAds={handleReconcileAds}
                    onClaimMilestone={handleClaimAdMilestone}
                    onOpenLogin={handleOpenLoginGate}
                    onOpenLegalDoc={handleOpenLegalDoc}
                    onRestrictionTriggered={handleAiRestrictionTriggered}
                  />
                </Suspense>
              )}
              {tab === 'events' && (
                <Suspense
                  fallback={
                    <div className="tab-loading" role="status">
                      <div className="tab-loading-skel" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <span>Loading Winter Festival Events…</span>
                    </div>
                  }
                >
                  <EventsTab
                    state={state}
                    uid={uid}
                    sid={sidRef.current}
                    isOnline={isOnlineRef.current}
                    serverOffsetMs={serverOffsetMs}
                    serverTimeVerified={serverTimeVerified}
                    claimedCanonicalKeys={mergedClaimedCanonicalKeys}
                    permanentClaimHistory={mergedPermanentClaimHistory}
                    onClaimHistorySynced={mergeClaimRecordAndKeys}
                    onServerTimeSync={updateServerOffset}
                    onServerStateSynced={handleEventServerSynced}
                    onEquipCosmetic={handleEquipCosmetic}
                    onOpenLogin={handleOpenLoginGate}
                    onToast={addToast}
                  />
                </Suspense>
              )}
              {tab === 'shop' && (
                <Suspense
                  fallback={
                    <div className="tab-loading" role="status">
                      <div className="tab-loading-skel" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </div>
                      <span>Loading Shop…</span>
                    </div>
                  }
                >
                  <ShopTab
                    state={state}
                    uid={uid}
                    avatarUrl={ownAvatarUrl !== undefined ? (ownAvatarUrl ?? '') : pubProfile?.avatarUrl}
                    subTab={shopSubTab}
                    dayKey={dayKey}
                    serverOffsetMs={serverOffsetMs}
                    username={pubProfile?.username || state.country[1] || 'Leader'}
                    countryCode={state.country[0]}
                    previewLoadout={previewLoadout}
                    onChangeSubTab={setShopSubTab}
                    onBuyRank={handleBuyRank}
                    onBuySubscription={handleBuySubscription}
                    onBuyQueueSubscription={handleBuyQueueSubscription}
                    onClaimSubDaily={handleClaimSubDaily}
                    onBuyBooster={handleBuyBooster}
                    onTogglePreviewCosmetic={handleTogglePreviewCosmetic}
                    onCancelCosmeticPreview={handleCancelCosmeticPreview}
                    onResetCosmeticPreview={handleResetCosmeticPreview}
                    onPreviewLandmarkInCity={handlePreviewLandmarkInCity}
                    onBuyCosmeticItem={handleBuyCosmeticItem}
                    onBuyCosmeticBundle={handleBuyCosmeticBundle}
                    onEquipCosmetic={handleEquipCosmetic}
                    onSelectTheme={handleSelectTheme}
                    onStartThemeTrial={handleStartThemeTrial}
                  />
                </Suspense>
              )}
            </div>
          </div>
        </div>
        )}
      </div>

      <NavBar
        activeTab={tab}
        shopSubTab={shopSubTab}
        govtSubTab={govtSubTab}
        pendingIncomingGifts={pendingIncomingGifts}
        unclaimedRewardsCount={unclaimedSummary.total}
        viewedChangelogVersion={localViewedChangelogVer || state.viewedChangelogVersion}
        uid={uid}
        onSelectTab={setTab}
        onOpenShopSub={setShopSubTab}
        onOpenGovtSub={setGovtSubTab}
        onOpenSettings={handleOpenSettings}
      />

      {appErrors.length > 0 && (
        <button
          type="button"
          id="errPill"
          onClick={handleOpenErrorLog}
        >
          <AlertTriangle size={14} /> {appErrors.length} {appErrors.length === 1 ? 'Error' : 'Errors'}
        </button>
      )}

      {uid && cloudStatus.text && (
        <button
          type="button"
          id="cloudPill"
          className={cloudStatus.cls}
          data-testid="cloud-sync-pill"
          onClick={() => {
            if (
              cloudStatus.text === 'Rules blocked sync' ||
              cloudStatus.text === 'Quota paused' ||
              cloudStatus.text === 'Session displaced'
            ) {
              handleOpenErrorLog();
            } else if (cloudStatus.text === 'Offline') {
              if (typeof navigator === 'undefined' || navigator.onLine !== false) {
                isOnlineRef.current = true;
                handleSaveCloudNow();
              } else {
                addToast('Offline — progress saved locally and will sync automatically when connected.');
              }
            } else {
              handleSaveCloudNow();
            }
          }}
        >
          {cloudStatus.text}
        </button>
      )}

      <ProfileModal
        profile={profileView}
        isMe={!profileView || profileView.id === uid || profileView.id === 'offline'}
        uid={uid}
        ownCosmetics={equippedCosmetics}
        ownEqStk={state.eqStk || ''}
        ownAvatarUrl={ownAvatarUrl !== undefined ? ownAvatarUrl : pubProfile?.avatarUrl}
        ownAvatarVer={pubProfile?.avatarVer}
        animationsEnabled={Boolean(state.set.anim)}
        isFriend={Boolean(profileView && friendships.some((f) => f.friendUid === profileView.id))}
        isBlocked={Boolean(profileView && blockedUids.includes(profileView.id))}
        onClose={handleCloseProfile}
        onOpenAvatarEditor={handleOpenAvatarEditor}
        onGift={handleGiftFromProfile}
        onMessage={handleMessageFromProfile}
        onAddFriend={(p) => void handleSendFriendRequest(p.id)}
        onBlockPlayer={(p) =>
          void handleBlockPlayer(p.id, blockedUids.includes(p.id) ? 'unblock' : 'block')
        }
        onReportPlayer={(p) => void handleReportPlayer(p.id, 'Reported from profile')}
        signingOut={isSigningOut}
        onSignOut={handleSignOutCb}
      />

      <SettingsModal
        open={settingsOpen}
        state={state}
        serverOffsetMs={serverOffsetMs}
        graphics={graphicsSettings}
        perfStats={perfStats}
        uid={uid}
        email={user?.email || null}
        username={pubProfile?.username || state.country?.[1] || 'National Leader'}
        countryCode={state.country?.[0] || 'PK'}
        avatarUrl={ownAvatarUrl !== undefined ? ownAvatarUrl : (pubProfile?.avatarUrl ?? null)}
        avatarVer={pubProfile?.avatarVer}
        viewedChangelogVersion={localViewedChangelogVer || state.viewedChangelogVersion}
        errorCount={appErrors.length}
        pwa={pwa}
        onToggleSetting={handleToggleSetting}
        onApplyGraphics={handleApplyGraphics}
        onOpenAuth={handleOpenAuthFromSettings}
        onOpenAvatarEditor={handleOpenAvatarEditor}
        onOpenWhatsNew={handleOpenWhatsNew}
        onOpenErrorLog={handleOpenErrorLogFromSettings}
        onOpenLegalDoc={handleOpenLegalDoc}
        onRequestReset={handleResetGame}
        isAdmin={isBuddyAdmin}
        onOpenBuddyCoinAdmin={() => {
          setSettingsOpen(false);
          setBuddyCoinAdminOpen(true);
        }}
        signingOut={isSigningOut}
        onSignOut={handleSignOutCb}
        onSelectTheme={handleSelectTheme}
        onOpenDiamondStore={() => {
          setSettingsOpen(false);
          setShopSubTab('diamond');
          setTab('shop');
        }}
        onClose={handleCloseSettings}
      />

      {buddyCoinAdminOpen && (
        <Suspense fallback={null}>
          <BuddyCoinAdminModal
            open={buddyCoinAdminOpen}
            onClose={() => setBuddyCoinAdminOpen(false)}
            onToast={addToast}
          />
        </Suspense>
      )}

      <AvatarCropModal
        open={avatarModalOpen}
        currentAvatarUrl={ownAvatarUrl !== undefined ? ownAvatarUrl : (pubProfile?.avatarUrl || null)}
        username={pubProfile?.username || state.country?.[1] || 'National Leader'}
        onSave={handleSaveAvatar}
        onRemove={handleRemoveAvatar}
        onClose={handleCloseAvatarEditor}
      />

      <NotificationsModal
        open={notifsOpen}
        notifications={notifications}
        liveAvatarByUid={liveAvatarByUid}
        onClose={handleCloseNotifs}
        onSelectNotification={handleSelectNotification}
      />

      <OnboardingModal
        open={needsOnboarding}
        defaultCountryCode={state.country?.[0]}
        onCheckUsername={checkUsernameAvailability}
        onSubmitProfile={async (username, cc) => {
          const currentUid = uidRef.current;
          const capturedSeq = authSeqRef.current;
          if (!currentUid) return;
          const releaseCritical = beginCriticalOpRef.current?.();
          try {
            // Strictly seed new accounts with a fresh state (never copy previous account/offline progress)
            const seedState = buildOnboardingSeedState(cc);
            const nowSrv = Date.now() + serverOffsetMsRef.current;
            const res = await createPlayerProfile(
              username,
              cc,
              seedState,
              sidRef.current,
              handleKicked,
              currentUid,
              nowSrv,
            );
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return;
            walletRevRef.current = res.walletRev;
            cloudSyncPermDeniedRef.current = false;
            permWarnShownRef.current = false;
            syncRetryCountRef.current = 0;
            const p = await fetchPlayerProfile(currentUid);
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return;
            if (p) setPubProfile(p);
            const chosen = COUNTRIES.find((c) => c[0] === cc) || COUNTRIES[0];
            const base = res.restoredSave ? migrateState(res.restoredSave, nowSrv) : seedState;
            let merged: GameState = { ...base, country: chosen };
            if (res.wallet) {
              merged = {
                ...merged,
                cash: res.wallet.cash,
                gems: res.wallet.gems,
                ...(res.wallet.buddyCoins !== undefined
                  ? { buddyCoins: capBuddyCoins(res.wallet.buddyCoins) }
                  : {}),
                stk: res.wallet.stk,
              };
            }
            const cloudEntryKey = `cloud:${currentUid}`;
            if (entryCheckedKeyRef.current !== cloudEntryKey) {
              entryCheckedKeyRef.current = cloudEntryKey;
              const tier = tierOfCompletedTrades(p?.stats?.completedTrades);
              const checkedRes = computeDailyAndOfflineChecks(merged, tier, Date.now() + serverOffsetMsRef.current);
              merged = checkedRes.state;
              if (checkedRes.promoBannerText) addToast(checkedRes.promoBannerText);
              const entryDlg = buildEntryDialog(checkedRes);
              if (entryDlg) setDialog(entryDlg);
            }
            stateRef.current = merged;
            setState(merged);
            needsOnboardingRef.current = false;
            cloudReadyRef.current = true;
            setNeedsOnboarding(false);
            setCloudReady(true);
            setPlayerLoadingState((prev) => ({
              ...prev,
              phase: 'ready',
              progressPct: 100,
              completedCount: prev.totalCount,
              currentOperation: 'All essential systems synchronized',
              syncStatus: 'Ready — entering game',
              error: null,
            }));
            saveLocal(merged, currentUid);
            refreshCloudStatus();
            void performCloudSync(true);
            addToast(`Welcome, ${username}!`);
          } catch (err) {
            if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) return;
            recordFirestoreError(err, OperationType.CREATE, `players/${currentUid}`);
            addToast(formatFirebaseError(err));
          } finally {
            releaseCritical?.();
          }
        }}
        signingOut={isSigningOut}
        onSignOut={handleSignOutCb}
      />

      {giftModal && uid && (
        <Suspense fallback={null}>
          <GiftTableModal
            mode={giftModal.mode}
            state={state}
            uid={uid}
            myName={pubProfile?.username || 'You'}
            myCountryCode={state.country[0]}
            target={giftModal.target}
            trade={giftModal.trade}
            myAvatarUrl={ownAvatarUrl || (pubProfile?.avatarUrl === '' ? '' : pubProfile?.avatarUrl) || null}
            peerAvatarUrl={(() => {
              const peerId = giftModal.trade
                ? giftModal.trade.from === uid
                  ? giftModal.trade.to
                  : giftModal.trade.from
                : giftModal.target?.id;
              if (!peerId) return undefined;
              if (Object.prototype.hasOwnProperty.call(liveAvatarByUid, peerId)) {
                return liveAvatarByUid[peerId];
              }
              return (
                friendships.find((f) => f.friendUid === peerId)?.friendAvatarUrl ??
                giftModal.target?.avatarUrl
              );
            })()}
            serverOffsetMs={serverOffsetMs}
            onClose={handleCloseGiftModal}
            onSendGift={async (payload) => {
              const currentUid = uidRef.current;
              const capturedSeq = authSeqRef.current;
              if (!currentUid) return false;
              try {
                if (!serverTimeVerifiedRef.current && db) {
                  const sesRef = doc(db, 'players', currentUid, 'private', 'session');
                  await setDoc(sesRef, { sid: sidRef.current, t: serverTimestamp() });
                  const sesSnap = await getDocFromServer(sesRef).catch(() => null);
                  if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                    return false;
                  }
                  if (sesSnap && sesSnap.exists()) {
                    const srvMs = timestampToMs(sesSnap.data()?.t);
                    if (srvMs > 0) updateServerOffset(srvMs);
                  }
                }
                if (pendingDirtyRef.current || cloudSyncBusyRef.current) {
                  await performCloudSync(true);
                }
                if (!isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                  return false;
                }
                await getWriteQueue(currentUid, capturedSeq).enqueue(() =>
                  createGiftOffer({
                    ...payload,
                    sid: sidRef.current,
                    serverOffsetMs: serverOffsetMsRef.current,
                    onKicked: handleKicked,
                  }),
                );
                if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                  addToast('Gift sent!');
                }
                return true;
              } catch (err) {
                if (isSessionStillValid(uidRef.current, currentUid, authSeqRef.current, capturedSeq)) {
                  recordFirestoreError(err, OperationType.CREATE, 'trades');
                  addToast(formatFirebaseError(err));
                }
                return false;
              }
            }}
            onAcceptTrade={handleAcceptTrade}
            onRejectTrade={handleRejectTrade}
            onCancelTrade={handleCancelTrade}
          />
        </Suspense>
      )}

      <SocialToastStack
        toasts={socialToasts}
        liveAvatarByUid={liveAvatarByUid}
        onSelectToast={handleSelectSocialToast}
        onDismiss={handleDismissSocialToast}
      />
      <UnlockCelebrationModal
        info={unlockModal}
        hasFanfare={equippedCosmetics.anim === 'anim_celebration'}
        onClose={handleCloseUnlockModal}
      />
        </>
      )}

      <ErrorLogModal
        open={errorLogOpen}
        errors={appErrors}
        uid={uid}
        email={user?.email || null}
        onRetrySync={handleRetrySyncFromErrorLog}
        onClear={handleClearErrorLog}
        onCopied={handleCopiedToast}
        onClose={handleCloseErrorLog}
      />
      <DialogModal dialog={dialog} onClose={handleCloseDialog} />
      <LegalModal
        docId={legalModalDoc}
        onSelectDoc={setLegalModalDoc}
        onClose={() => setLegalModalDoc(null)}
      />
    </ThemeSystemProvider>
  );
}
