/**
 * Two-minute genuine-activity inactivity monitor with durable save confirmation
 * before Firebase sign-out and clean cross-account reset.
 */

export const INACTIVITY_TIMEOUT_MS = 120_000; // 2 consecutive minutes
export const ACTIVITY_RECORD_THROTTLE_MS = 1_000;

export const GENUINE_ACTIVITY_EVENTS = [
  'pointerdown',
  'keydown',
  'touchstart',
  'click',
] as const;

export type InactivityPhase = 'active' | 'saving' | 'signed_out' | 'save_failed';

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
  signOutAndReset: () => Promise<void> | void;
  onStateChange?: (state: InactivityState) => void;
}

export class InactivityController {
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly isEnabled: () => boolean;
  private readonly saveDurably: () => Promise<DurableSaveResult>;
  private readonly signOutAndReset: () => Promise<void> | void;
  private readonly onStateChange?: (state: InactivityState) => void;

  private phase: InactivityPhase = 'active';
  private lastActivityAtMs: number;
  private saveError: string | null = null;
  private inFlightPromise: Promise<boolean> | null = null;
  private disposed = false;

  constructor(options: InactivityControllerOptions) {
    this.timeoutMs = Math.max(5_000, Math.floor(options.timeoutMs ?? INACTIVITY_TIMEOUT_MS));
    this.now = options.now ?? (() => Date.now());
    this.isEnabled = options.isEnabled ?? (() => true);
    this.saveDurably = options.saveDurably;
    this.signOutAndReset = options.signOutAndReset;
    this.onStateChange = options.onStateChange;
    this.lastActivityAtMs = this.now();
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

  /**
   * Records genuine human input (pointer/touch/key/gameplay interaction).
   * Background intervals, passive polls, and render ticks must NEVER call this.
   */
  recordActivity(explicitTimestampMs?: number): boolean {
    if (this.disposed) return false;
    // Never interrupt an active durable save or already completed logout
    if (this.phase === 'saving' || this.phase === 'signed_out') {
      return false;
    }
    const ts = Number.isFinite(explicitTimestampMs) ? Number(explicitTimestampMs) : this.now();
    const hadError = this.phase === 'save_failed';
    if (!hadError && ts - this.lastActivityAtMs < ACTIVITY_RECORD_THROTTLE_MS) {
      return false;
    }
    this.lastActivityAtMs = ts;
    if (hadError) {
      this.phase = 'active';
      this.saveError = null;
      this.emit();
    }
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

  dispose(): void {
    this.disposed = true;
    this.inFlightPromise = null;
  }

  /**
   * Evaluates whether 2 consecutive minutes of inactivity have elapsed.
   * Safe to invoke periodically from a background tick — never counts as activity.
   */
  async evaluateIdle(nowMs?: number): Promise<'active' | 'disabled' | 'in_flight' | 'signed_out' | 'save_failed'> {
    if (this.disposed || !this.isEnabled()) {
      return 'disabled';
    }
    if (this.phase === 'signed_out') return 'signed_out';
    if (this.phase === 'saving' || this.inFlightPromise) return 'in_flight';
    if (this.phase === 'save_failed') return 'save_failed';

    const current = Number.isFinite(nowMs) ? Number(nowMs) : this.now();
    if (current - this.lastActivityAtMs < this.timeoutMs) {
      return 'active';
    }

    const signedOut = await this.triggerDurableSaveAndLogout();
    return signedOut ? 'signed_out' : 'save_failed';
  }

  /**
   * Executes single-flight durable save first; ONLY signs out if save confirmation succeeds.
   */
  async triggerDurableSaveAndLogout(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.phase === 'signed_out') return true;
    if (this.inFlightPromise) return this.inFlightPromise;

    this.phase = 'saving';
    this.saveError = null;
    this.emit();

    const run = (async (): Promise<boolean> => {
      try {
        const res = await this.saveDurably();
        if (this.disposed) return false;
        if (!res || !res.ok) {
          this.phase = 'save_failed';
          this.saveError =
            res?.error ||
            'Cloud save failed due to a connection issue. Your session has been kept safe so no progress is lost.';
          this.emit();
          return false;
        }

        // Durable save confirmed — proceed atomically to sign-out
        this.phase = 'signed_out';
        this.saveError = null;
        this.emit();
        await this.signOutAndReset();
        return true;
      } catch (err) {
        if (this.disposed) return false;
        this.phase = 'save_failed';
        this.saveError =
          err instanceof Error && err.message
            ? err.message
            : 'Auto-save could not complete. Session kept open to protect your progress.';
        this.emit();
        return false;
      } finally {
        this.inFlightPromise = null;
      }
    })();

    this.inFlightPromise = run;
    return run;
  }
}
