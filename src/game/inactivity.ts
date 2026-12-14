/**
 * Two-minute genuine-activity monitor. When idle, the game saves progress and
 * pauses behind a local verification challenge instead of signing the player out.
 */

export const INACTIVITY_TIMEOUT_MS = 120_000;
export const ACTIVITY_RECORD_THROTTLE_MS = 1_000;

export const GENUINE_ACTIVITY_EVENTS = [
  'pointerdown',
  'keydown',
  'touchstart',
  'click',
] as const;

export type InactivityPhase = 'active' | 'saving' | 'challenge_required';

export interface InactivityState {
  phase: InactivityPhase;
  lastActivityAtMs: number;
  idleElapsedMs: number;
  saveError: string | null;
}

export interface DurableSaveResult {
  ok: boolean;
  error?: string;
}

export interface InactivityControllerOptions {
  timeoutMs?: number;
  now?: () => number;
  isEnabled?: () => boolean;
  saveDurably: () => Promise<DurableSaveResult>;
  onStateChange?: (state: InactivityState) => void;
}

/**
 * Short local attention-check code. This is an accidental-idle confirmation,
 * not an authentication factor or an anti-bot/security CAPTCHA.
 */
export function generateInactivityVerificationCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const values = new Uint32Array(6);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(values);
  } else {
    for (let i = 0; i < values.length; i += 1) {
      values[i] = Math.floor(Math.random() * 0x1_0000_0000);
    }
  }
  return Array.from(values, (value) => alphabet[value % alphabet.length]).join('');
}

export class InactivityController {
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly isEnabled: () => boolean;
  private readonly saveDurably: () => Promise<DurableSaveResult>;
  private readonly onStateChange?: (state: InactivityState) => void;

  private phase: InactivityPhase = 'active';
  private lastActivityAtMs: number;
  private saveError: string | null = null;
  private inFlightPromise: Promise<void> | null = null;
  private disposed = false;

  constructor(options: InactivityControllerOptions) {
    this.timeoutMs = Math.max(5_000, Math.floor(options.timeoutMs ?? INACTIVITY_TIMEOUT_MS));
    this.now = options.now ?? (() => Date.now());
    this.isEnabled = options.isEnabled ?? (() => true);
    this.saveDurably = options.saveDurably;
    this.onStateChange = options.onStateChange;
    this.lastActivityAtMs = this.now();
  }

  get isInteractionLocked(): boolean {
    return this.phase !== 'active';
  }

  getSnapshot(): InactivityState {
    const current = this.now();
    return {
      phase: this.phase,
      lastActivityAtMs: this.lastActivityAtMs,
      idleElapsedMs: Math.max(0, current - this.lastActivityAtMs),
      saveError: this.saveError,
    };
  }

  private emit(): void {
    this.onStateChange?.(this.getSnapshot());
  }

  /** Human input is ignored while saving or while the challenge is on screen. */
  recordActivity(explicitTimestampMs?: number): boolean {
    if (this.disposed || this.phase !== 'active') return false;
    const ts = Number.isFinite(explicitTimestampMs) ? Number(explicitTimestampMs) : this.now();
    if (ts - this.lastActivityAtMs < ACTIVITY_RECORD_THROTTLE_MS) return false;
    this.lastActivityAtMs = ts;
    return true;
  }

  resetForSession(timestampMs?: number): void {
    const ts = Number.isFinite(timestampMs) ? Number(timestampMs) : this.now();
    this.phase = 'active';
    this.lastActivityAtMs = ts;
    this.saveError = null;
    this.inFlightPromise = null;
    this.emit();
  }

  /** Called only after the player correctly enters the currently displayed code. */
  resumeAfterChallenge(timestampMs?: number): boolean {
    if (this.disposed || this.phase !== 'challenge_required') return false;
    const ts = Number.isFinite(timestampMs) ? Number(timestampMs) : this.now();
    this.phase = 'active';
    this.lastActivityAtMs = ts;
    this.saveError = null;
    this.emit();
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.inFlightPromise = null;
  }

  /** Background polling never counts as activity. Two minutes idle triggers one save and then the pause challenge. */
  async evaluateIdle(nowMs?: number): Promise<'active' | 'disabled' | 'in_flight' | 'challenge_required'> {
    if (this.disposed || !this.isEnabled()) return 'disabled';
    if (this.phase === 'challenge_required') return 'challenge_required';
    if (this.phase === 'saving' || this.inFlightPromise) return 'in_flight';

    const current = Number.isFinite(nowMs) ? Number(nowMs) : this.now();
    if (current - this.lastActivityAtMs < this.timeoutMs) return 'active';

    await this.triggerDurableSaveAndChallenge();
    return this.phase === 'challenge_required' ? 'challenge_required' : 'active';
  }

  /** Always pauses for verification after the save attempt; never signs out. */
  async triggerDurableSaveAndChallenge(): Promise<void> {
    if (this.disposed || this.phase === 'challenge_required') return;
    if (this.inFlightPromise) return this.inFlightPromise;

    this.phase = 'saving';
    this.saveError = null;
    this.emit();

    const run = (async (): Promise<void> => {
      try {
        const result = await this.saveDurably();
        if (this.disposed) return;
        this.saveError = result?.ok
          ? null
          : result?.error || 'Cloud save could not be confirmed. Your session is still open; verify to continue.';
      } catch (err) {
        if (this.disposed) return;
        this.saveError = err instanceof Error && err.message
          ? err.message
          : 'Cloud save could not be confirmed. Your session is still open; verify to continue.';
      } finally {
        if (!this.disposed) {
          this.phase = 'challenge_required';
          this.emit();
        }
        this.inFlightPromise = null;
      }
    })();

    this.inFlightPromise = run;
    return run;
  }
}
