import {
  GoogleAuthProvider,
  linkWithPopup,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { auth, db, formatFirebaseError, isFirebaseConfigured } from '../firebase/config';
import { accrueEmpireState, createInitialEmpireState, normalizeEmpireState } from './engine';
import type {
  AdminAuditEntry,
  EconomyAdminOverrides,
  EmpireState,
  LeaderboardEntry,
  LegacyArchiveMeta,
  MarketQuote,
} from './types';

const STORAGE_PREFIX = 'be_downfall_v3_';
const LEGACY_STORAGE_PREFIX = 'be_downfall_v2_';

function storageKeyFor(uid: string): string {
  return `${STORAGE_PREFIX}${uid}`;
}

export function readLocalEmpireState(uid: string): EmpireState | null {
  try {
    const raw =
      localStorage.getItem(storageKeyFor(uid)) ||
      localStorage.getItem(`${LEGACY_STORAGE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    const norm = normalizeEmpireState(parsed, Date.now());
    if (!norm || norm.uid !== uid) return null;
    return norm;
  } catch {
    return null;
  }
}

export function writeLocalEmpireState(state: EmpireState): void {
  try {
    localStorage.setItem(storageKeyFor(state.uid), JSON.stringify(state));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function readOrCreateLocalGuestUid(): string {
  try {
    const existing = localStorage.getItem('be_downfall_local_guest_uid');
    if (existing && existing.length >= 4) return existing;
    const generated = `guest_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
    localStorage.setItem('be_downfall_local_guest_uid', generated);
    return generated;
  } catch {
    return `guest_${Date.now().toString(36)}`;
  }
}

export async function readLegacyCetyArchive(uid: string): Promise<LegacyArchiveMeta | undefined> {
  if (!isFirebaseConfigured || !db || uid.startsWith('guest_')) return undefined;
  try {
    const [playerSnap, saveSnap] = await Promise.all([
      getDoc(doc(db, 'players', uid)),
      getDoc(doc(db, 'saves', uid)),
    ]);
    if (!playerSnap.exists() && !saveSnap.exists()) return undefined;
    const d = (playerSnap.exists() ? playerSnap.data() : {}) as Record<string, unknown>;
    const saveEnv = (saveSnap.exists() ? saveSnap.data() : {}) as {
      save?: Record<string, unknown>;
    };
    const s = saveEnv.save || {};
    const bCount = s.b && typeof s.b === 'object' ? Object.keys(s.b).length : undefined;
    return {
      hadLegacySave: true,
      legacyUsername: typeof d.username === 'string' ? d.username : undefined,
      legacyCountryName: typeof d.countryName === 'string' ? d.countryName : undefined,
      legacyCash:
        typeof d.cash === 'number'
          ? d.cash
          : typeof s.cash === 'number'
            ? s.cash
            : undefined,
      legacyGems:
        typeof d.gems === 'number'
          ? d.gems
          : typeof s.gems === 'number'
            ? s.gems
            : undefined,
      legacyBuddyCoins:
        typeof d.buddyCoins === 'number'
          ? d.buddyCoins
          : typeof s.buddyCoins === 'number'
            ? s.buddyCoins
            : undefined,
      legacyRank:
        typeof d.rank === 'number'
          ? d.rank
          : typeof s.rank === 'number'
            ? s.rank
            : undefined,
      legacyLevel:
        typeof d.level === 'number'
          ? d.level
          : typeof s.lv === 'number'
            ? s.lv
            : undefined,
      legacyBuildingsCount: bCount,
      archivedAtMs: Date.now(),
    };
  } catch {
    return undefined;
  }
}

export async function signInGuestAccount(): Promise<{
  ok: boolean;
  uid?: string;
  user?: User | null;
  isOfflineGuest?: boolean;
  message?: string;
}> {
  if (!isFirebaseConfigured || !auth) {
    return { ok: true, uid: readOrCreateLocalGuestUid(), user: null, isOfflineGuest: true };
  }
  try {
    const cred = await signInAnonymously(auth);
    return { ok: true, uid: cred.user.uid, user: cred.user, isOfflineGuest: false };
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/operation-not-allowed' || code === 'auth/admin-restricted-operation') {
      const uid = readOrCreateLocalGuestUid();
      return {
        ok: true,
        uid,
        user: null,
        isOfflineGuest: true,
        message:
          'Firebase Anonymous Auth is not enabled yet — playing with a persistent local Guest profile. You can link Google anytime.',
      };
    }
    return { ok: false, message: formatFirebaseError(err) };
  }
}

export async function signInGoogleAccount(): Promise<{
  ok: boolean;
  user?: User;
  message?: string;
}> {
  if (!isFirebaseConfigured || !auth) {
    return { ok: false, message: 'Firebase Authentication is not configured.' };
  }
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    return { ok: true, user: cred.user };
  } catch (err) {
    return { ok: false, message: formatFirebaseError(err) };
  }
}

export async function linkGuestWithGoogle(
  currentState: EmpireState,
): Promise<{
  ok: boolean;
  user?: User;
  migratedFromLocal?: boolean;
  message: string;
}> {
  if (!isFirebaseConfigured || !auth) {
    return { ok: false, message: 'Firebase Authentication is not configured.' };
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  // Case 1: Real Firebase Anonymous user — link in place preserving EXACT UID!
  if (auth.currentUser && auth.currentUser.isAnonymous) {
    try {
      const cred = await linkWithPopup(auth.currentUser, provider);
      return {
        ok: true,
        user: cred.user,
        message: `Google account linked. Your UID (${cred.user.uid.slice(0, 8)}…) and all progress are preserved.`,
      };
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') {
        return {
          ok: false,
          message:
            'This Google account already belongs to an existing empire. Sign out and use Google Login to recover that account without overwriting progress.',
        };
      }
      return { ok: false, message: formatFirebaseError(err) };
    }
  }

  // Case 2: Local fallback Guest — sign into Google without overwriting any existing Google progress
  try {
    const cred = await signInWithPopup(auth, provider);
    const nextState: EmpireState = {
      ...currentState,
      uid: cred.user.uid,
      username: cred.user.displayName?.slice(0, 20) || currentState.username,
    };
    const existingGoogle = readLocalEmpireState(cred.user.uid);
    if (!existingGoogle) {
      writeLocalEmpireState(nextState);
    }
    return {
      ok: true,
      user: cred.user,
      migratedFromLocal: !existingGoogle,
      message: existingGoogle
        ? 'Recovered your existing Google empire account safely without overwriting.'
        : 'Signed into Google and migrated your guest progress safely.',
    };
  } catch (err) {
    return { ok: false, message: formatFirebaseError(err) };
  }
}

export async function signOutAccount(): Promise<void> {
  if (isFirebaseConfigured && auth && auth.currentUser) {
    await signOut(auth);
  }
}

export async function fetchServerStateOrLocal(
  user: User | null,
  fallbackUid: string,
  nowMs: number,
): Promise<{
  state: EmpireState;
  serverSynced: boolean;
  serverAuthoritative: boolean;
  serverNowMs?: number;
  overrides?: EconomyAdminOverrides;
  serverNote?: string;
}> {
  const uid = user?.uid || fallbackUid;
  const local = readLocalEmpireState(uid);

  if (user) {
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/empire/state', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          ok: boolean;
          state?: EmpireState;
          serverNowMs?: number;
          overrides?: EconomyAdminOverrides;
          serverAuthoritative?: boolean;
        };
        if (data.ok && data.state) {
          const remoteNow = typeof data.serverNowMs === 'number' ? data.serverNowMs : nowMs;
          const remoteNorm = normalizeEmpireState(data.state, remoteNow);
          if (remoteNorm) {
            const merged = local && local.rev > remoteNorm.rev ? local : remoteNorm;
            const accrued = accrueEmpireState(merged, remoteNow, data.overrides);
            writeLocalEmpireState(accrued);
            return {
              state: accrued,
              serverSynced: true,
              serverAuthoritative: Boolean(data.serverAuthoritative),
              serverNowMs: data.serverNowMs,
              overrides: data.overrides,
              serverNote: data.serverAuthoritative ? 'Cloud verified' : 'Cloud synced',
            };
          }
        }
      }
    } catch {
      // Fall back safely to local persisted state
    }
  }

  if (local) {
    const accrued = accrueEmpireState(local, nowMs);
    writeLocalEmpireState(accrued);
    return {
      state: accrued,
      serverSynced: false,
      serverAuthoritative: false,
      serverNote: 'Local save active',
    };
  }

  const legacy = await readLegacyCetyArchive(uid);
  const name =
    legacy?.legacyUsername ||
    user?.displayName?.trim().slice(0, 20) ||
    (user?.email ? user.email.split('@')[0].slice(0, 20) : '') ||
    (uid.startsWith('guest_') ? 'Guest_Operator' : `Operator_${uid.slice(0, 5)}`);
  const created = createInitialEmpireState(uid, name, nowMs, legacy);
  writeLocalEmpireState(created);
  return {
    state: created,
    serverSynced: false,
    serverAuthoritative: false,
    serverNote: 'Local save active',
  };
}

export async function sendServerEmpireAction(
  user: User | null,
  payload: Record<string, unknown>,
): Promise<{
  ok: boolean;
  state?: EmpireState;
  error?: string;
  skipped?: boolean;
  serverAuthoritative?: boolean;
}> {
  if (!user) return { ok: false, skipped: true };
  try {
    const token = await user.getIdToken();
    const res = await fetch('/api/empire/action', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      code?: string;
      state?: EmpireState;
      error?: string;
      serverAuthoritative?: boolean;
    };
    if (res.status === 403 && data.code === 'FIRESTORE_RULES_PENDING') {
      return { ok: false, skipped: true };
    }
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Server action rejected.' };
    }
    const norm = data.state ? normalizeEmpireState(data.state, Date.now()) : null;
    if (norm) {
      writeLocalEmpireState(norm);
    }
    return {
      ok: true,
      state: norm || data.state,
      serverAuthoritative: Boolean(data.serverAuthoritative),
    };
  } catch {
    return { ok: false, skipped: true };
  }
}

export async function fetchRealLeaderboard(user: User | null): Promise<LeaderboardEntry[]> {
  if (!user) return [];
  try {
    const token = await user.getIdToken();
    const res = await fetch('/api/empire/leaderboard', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const data = (await res.json()) as { ok?: boolean; entries?: LeaderboardEntry[] };
      if (data.ok && Array.isArray(data.entries)) {
        return data.entries;
      }
    }
  } catch {
    // Fallback to direct Firestore public players query
  }
  if (isFirebaseConfigured && db) {
    try {
      const q = query(collection(db, 'players'), orderBy('gdp', 'desc'), limit(20));
      const snap = await getDocs(q);
      return snap.docs.map((d) => {
        const data = d.data();
        return {
          uid: d.id,
          username:
            typeof data.username === 'string' && data.username
              ? data.username
              : `Player_${d.id.slice(0, 5)}`,
          netWorthWhiteCash: typeof data.gdp === 'number' ? data.gdp : 0,
          businessCount: typeof data.stats?.buildings === 'number' ? data.stats.buildings : 0,
          propertyCount: 0,
          vehicleCount: 0,
          stockValueWhiteCash: 0,
          cryptoValueBlackCash: 0,
          isSelf: d.id === user.uid,
        };
      });
    } catch {
      return [];
    }
  }
  return [];
}

export async function fetchMarketQuotes(
  user: User | null,
  range: '5m' | '1h' | '24h' | '7d' | '30d' | 'all' = '24h',
): Promise<{
  ok: boolean;
  serverNowMs?: number;
  nextTickAtMs?: number;
  quotes?: MarketQuote[];
}> {
  try {
    const headers: Record<string, string> = {};
    if (user) {
      headers.Authorization = `Bearer ${await user.getIdToken()}`;
    }
    const res = await fetch(`/api/empire/quotes?range=${encodeURIComponent(range)}`, { headers });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as {
      ok?: boolean;
      serverNowMs?: number;
      nextTickAtMs?: number;
      quotes?: MarketQuote[];
    };
    if (!data.ok || !Array.isArray(data.quotes)) return { ok: false };
    return {
      ok: true,
      serverNowMs: data.serverNowMs,
      nextTickAtMs: data.nextTickAtMs,
      quotes: data.quotes,
    };
  } catch {
    return { ok: false };
  }
}

export async function fetchAdminEconomy(user: User | null): Promise<{
  authorized: boolean;
  overrides?: EconomyAdminOverrides;
  auditLogs?: AdminAuditEntry[];
  error?: string;
}> {
  if (!user || user.isAnonymous) return { authorized: false };
  try {
    const token = await user.getIdToken();
    const res = await fetch('/api/empire/admin-economy', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return { authorized: false };
    const data = (await res.json()) as {
      ok?: boolean;
      authorized?: boolean;
      overrides?: EconomyAdminOverrides;
      auditLogs?: AdminAuditEntry[];
    };
    return {
      authorized: Boolean(data.ok && data.authorized),
      overrides: data.overrides,
      auditLogs: Array.isArray(data.auditLogs) ? data.auditLogs : [],
    };
  } catch {
    return { authorized: false };
  }
}

export async function saveAdminEconomy(
  user: User | null,
  overrides: EconomyAdminOverrides,
  summary: string,
): Promise<{
  ok: boolean;
  overrides?: EconomyAdminOverrides;
  auditEntry?: AdminAuditEntry;
  error?: string;
}> {
  if (!user || user.isAnonymous) {
    return { ok: false, error: 'Google-authenticated admin session required.' };
  }
  try {
    const token = await user.getIdToken();
    const res = await fetch('/api/empire/admin-economy', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ overrides, summary }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      overrides?: EconomyAdminOverrides;
      auditEntry?: AdminAuditEntry;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Failed to save economy configuration.' };
    }
    return {
      ok: true,
      overrides: data.overrides,
      auditEntry: data.auditEntry,
    };
  } catch {
    return { ok: false, error: 'Network error while saving economy configuration.' };
  }
}
