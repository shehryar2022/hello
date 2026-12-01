import { calculateGdp, migrateState } from '../src/game/rules.js';

export function sanitizeCountryGdp(rawGdp: unknown): number {
  const num = Number(rawGdp);
  if (!Number.isFinite(num) || num <= 0) return 1_000;
  return Math.max(1_000, Math.min(100_000_000_000_000, Math.round(num)));
}

export interface AuthoritativeEconomyInput {
  saveData: Record<string, unknown> | null | undefined;
  walletData: Record<string, unknown> | null | undefined;
  playerData: Record<string, unknown> | null | undefined;
  nowMs?: number;
}

/**
 * Computes the nation's real GDP directly from the authoritative Firestore save + wallet
 * using the game's canonical calculateGdp() + migrateState() economy engine.
 */
export function computeAuthoritativeCountryGdp(input: AuthoritativeEconomyInput): number {
  const nowMs = input.nowMs ?? Date.now();
  const saveRaw = input.saveData && typeof input.saveData === 'object' ? input.saveData : null;
  const walletRaw = input.walletData && typeof input.walletData === 'object' ? input.walletData : null;
  const playerRaw = input.playerData && typeof input.playerData === 'object' ? input.playerData : null;

  if (saveRaw && Object.keys(saveRaw).length > 0) {
    try {
      const cash = walletRaw?.cash !== undefined ? Number(walletRaw.cash) : Number(saveRaw.cash);
      const gems = walletRaw?.gems !== undefined ? Number(walletRaw.gems) : Number(saveRaw.gems);
      const buddyCoins =
        walletRaw?.buddyCoins !== undefined ? Number(walletRaw.buddyCoins) : Number(saveRaw.buddyCoins);
      const mergedInput: Record<string, unknown> = {
        ...saveRaw,
        ...(Number.isFinite(cash) ? { cash: Math.max(0, cash) } : {}),
        ...(Number.isFinite(gems) ? { gems: Math.max(0, gems) } : {}),
        ...(Number.isFinite(buddyCoins) ? { buddyCoins: Math.max(0, Math.round(buddyCoins * 10) / 10) } : {}),
      };
      const migrated = migrateState(mergedInput, nowMs);
      const computed = calculateGdp(migrated);
      return sanitizeCountryGdp(computed);
    } catch {
      // Fallback to player profile GDP if save migration hits unexpected malformed fields
    }
  }

  return sanitizeCountryGdp(playerRaw?.gdp);
}

export function extractWalletDiamonds(
  walletData: Record<string, unknown> | null | undefined,
  saveData: Record<string, unknown> | null | undefined,
  playerData: Record<string, unknown> | null | undefined,
): number {
  const raw = walletData?.gems ?? saveData?.gems ?? playerData?.gems ?? 0;
  const n = Math.floor(Number(raw) || 0);
  return Math.max(0, Math.min(1_000_000_000, n));
}

export function extractWalletBuddyCoins(
  walletData: Record<string, unknown> | null | undefined,
  saveData: Record<string, unknown> | null | undefined,
): number {
  const raw = walletData?.buddyCoins ?? saveData?.buddyCoins ?? 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(0, Math.min(1_000_000, Math.round(n * 10) / 10));
}
