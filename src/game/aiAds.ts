export const GLOBAL_AI_AD_DAILY_LIMIT = 50;
export const PLAYER_AI_AD_DAILY_LIMIT = 15;
export const AI_AD_MIN_DURATION_SEC = 5;
export const AI_AD_MAX_DURATION_SEC = 180;
export const AI_AD_RESERVATION_BUFFER_MS = 90_000;
export const AI_AD_MIN_RESERVATION_TTL_MS = 120_000;
export const AI_AD_MAX_RESERVATION_TTL_MS = 300_000;
export const AI_AD_RESTRICTION_DURATION_MS = 30 * 60 * 1000;
export const AI_AD_STRIKE_WINDOW_MS = 15 * 60 * 1000;
export const AI_AD_STRIKE_THRESHOLD = 3;

export type AiAdTheme =
  | 'smart_cities'
  | 'skyscrapers'
  | 'economic_development'
  | 'industrial_manufacturing'
  | 'transportation_airports'
  | 'urban_planning'
  | 'cety_gameplay';

export const AI_AD_THEME_LABELS: Record<AiAdTheme, string> = {
  smart_cities: 'Modern Smart Cities',
  skyscrapers: 'Skyscrapers & Skylines',
  economic_development: 'National Economic Growth',
  industrial_manufacturing: 'Factories & Industry',
  transportation_airports: 'Airports & Infrastructure',
  urban_planning: 'City Construction & Planning',
  cety_gameplay: 'CETY Gameplay Showcase',
};

export type AiAdValidationStatus = 'untested' | 'server_checked' | 'validated' | 'failed';
export type AiAdSessionStatus =
  | 'reserved'
  | 'playing'
  | 'completed'
  | 'expired'
  | 'cancelled'
  | 'failed';

export interface AiAdBrowserCheckProof {
  width: number;
  height: number;
  durationSec: number;
  playedSeconds: number;
  canPlayType: string;
  testedAtMs: number;
}

export interface AiAdVideoMeta {
  id: string;
  title: string;
  description: string;
  theme: AiAdTheme;
  videoUrl: string;
  thumbnailUrl: string;
  durationSec: number;
  format: string;
  codec: string;
  resolution: string;
  fileSizeBytes: number;
  validationStatus: AiAdValidationStatus;
  validationErrors: string[];
  serverCheckedAtMs: number;
  playbackTestedAtMs: number;
  published: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AiAdGlobalInventory {
  dayKey: string;
  totalSlots: number;
  completedCount: number;
  activeReservedCount: number;
  remainingSlots: number;
  exhausted: boolean;
}

export interface AiAdActiveSessionInfo {
  sessionId: string;
  videoId: string;
  status: 'reserved' | 'playing';
  reservedAtMs: number;
  playingStartedAtMs: number;
  expiresAtMs: number;
  maxReportedSec: number;
  requiredWatchSec: number;
}

export interface AiAdRestrictionInfo {
  restricted: boolean;
  reason: string;
  restrictedAtMs: number;
  restrictedUntilMs: number;
  remainingMs: number;
  strikeCount: number;
  appealSubmittedAtMs?: number;
  appealMessage?: string;
}

export interface AiAdSystemStatePayload {
  ok: boolean;
  adminConfigured: boolean;
  isAdmin: boolean;
  karachiDayKey: string;
  serverNowMs: number;
  nextResetAtMs: number;
  msUntilReset: number;
  globalInventory: AiAdGlobalInventory;
  playerProgress: {
    authenticated: boolean;
    uid: string;
    todayCompletedAds: number;
    dailyLimit: number;
    remainingToday: number;
    cumulativeCompletedAds: number;
    completedVideoIdsToday?: string[];
    activeSession: AiAdActiveSessionInfo | null;
  };
  restriction: AiAdRestrictionInfo;
  videos: AiAdVideoMeta[];
}

export function isValidAiAdVideoId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-z0-9][a-z0-9_-]{2,63}$/.test(raw.trim());
}

export function isValidAiAdTheme(raw: unknown): raw is AiAdTheme {
  return typeof raw === 'string' && raw in AI_AD_THEME_LABELS;
}

export function isValidVideoAssetUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return false;
  if (/^\/promo-videos\/[A-Za-z0-9_./-]+\.(mp4|webm)(\?.*)?$/i.test(trimmed)) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const lowerHost = parsed.hostname.toLowerCase();
    if (
      lowerHost === 'localhost' ||
      lowerHost === '127.0.0.1' ||
      lowerHost === '0.0.0.0' ||
      lowerHost === '::1' ||
      lowerHost.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isValidThumbnailAssetUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1024) return false;
  if (/^\/(promo-videos|assets)\/[A-Za-z0-9_./-]+\.(png|jpg|jpeg|webp)(\?.*)?$/i.test(trimmed)) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const lowerHost = parsed.hostname.toLowerCase();
    if (
      lowerHost === 'localhost' ||
      lowerHost === '127.0.0.1' ||
      lowerHost === '0.0.0.0' ||
      lowerHost === '::1' ||
      lowerHost.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isVideoReadyForPublishing(video: Partial<AiAdVideoMeta> | null | undefined): boolean {
  if (!video) return false;
  if (!isValidAiAdVideoId(video.id)) return false;
  if (!isValidVideoAssetUrl(video.videoUrl)) return false;
  if (!isValidThumbnailAssetUrl(video.thumbnailUrl)) return false;
  if (!Number.isFinite(video.durationSec) || Number(video.durationSec) < AI_AD_MIN_DURATION_SEC) {
    return false;
  }
  if (Number(video.durationSec) > AI_AD_MAX_DURATION_SEC) return false;
  if (!Number.isFinite(video.fileSizeBytes) || Number(video.fileSizeBytes) <= 0) return false;
  if (video.validationStatus !== 'validated') return false;
  if (Array.isArray(video.validationErrors) && video.validationErrors.length > 0) return false;
  return Boolean(video.serverCheckedAtMs && video.playbackTestedAtMs);
}

export function computeReservationTtlMs(durationSec: number): number {
  const safeDur = Math.max(
    AI_AD_MIN_DURATION_SEC,
    Math.min(AI_AD_MAX_DURATION_SEC, Math.floor(Number(durationSec) || 15)),
  );
  const raw = safeDur * 1000 + AI_AD_RESERVATION_BUFFER_MS;
  return Math.max(AI_AD_MIN_RESERVATION_TTL_MS, Math.min(AI_AD_MAX_RESERVATION_TTL_MS, raw));
}

export function computeMinWatchSeconds(durationSec: number): number {
  const safeDur = Math.max(
    AI_AD_MIN_DURATION_SEC,
    Math.min(AI_AD_MAX_DURATION_SEC, Math.floor(Number(durationSec) || 15)),
  );
  return Math.min(safeDur, Math.max(AI_AD_MIN_DURATION_SEC, Math.floor(safeDur * 0.85)));
}

export function validatePlaybackProgressAdvance(params: {
  reportedSec: number;
  prevMaxSec: number;
  durationSec: number;
  playingStartedAtMs: number;
  nowMs: number;
}): { valid: boolean; reason?: string; suspicious?: boolean; clampedSec: number } {
  const { reportedSec, prevMaxSec, durationSec, playingStartedAtMs, nowMs } = params;
  if (!Number.isFinite(reportedSec) || reportedSec < 0) {
    return { valid: false, reason: 'Invalid playback time reported.', suspicious: true, clampedSec: prevMaxSec };
  }
  if (reportedSec > durationSec + 2) {
    return {
      valid: false,
      reason: 'Reported playback position exceeds video duration.',
      suspicious: true,
      clampedSec: prevMaxSec,
    };
  }
  const anchorMs = playingStartedAtMs > 0 ? playingStartedAtMs : nowMs;
  const elapsedWallSec = Math.max(0, (nowMs - anchorMs) / 1000);
  // Allow up to 4 seconds of clock/buffer jitter ahead of wall-clock playback time
  if (reportedSec > elapsedWallSec + 4) {
    return {
      valid: false,
      reason: 'Playback progress advanced faster than real time.',
      suspicious: true,
      clampedSec: prevMaxSec,
    };
  }
  const nextSec = Math.max(prevMaxSec, Math.min(durationSec, reportedSec));
  return { valid: true, clampedSec: Math.round(nextSec * 100) / 100 };
}

export function formatVideoDuration(durationSec: number): string {
  const sec = Math.max(0, Math.round(Number(durationSec) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatRestrictionCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}
