/**
 * Two-minute genuine-activity monitor.
 * After two minutes without input, gameplay pauses behind a verification gate.
 * The signed-in Firebase session is deliberately kept alive.
 */

export const INACTIVITY_TIMEOUT_MS = 120_000; // 2 consecutive minutes
export const ACTIVITY_RECORD_THROTTLE_MS = 1_000;

export const GENUINE_ACTIVITY_EVENTS = [
  'pointerdown',
  'keydown',
  'touchstart',
  'click',
] as const;

export type InactivityPhase = 'active' | 'verification_required';

export interface InactivityState {
  phase: InactivityPhase;
  lastActivityAtMs: number;
  idleElapsedMs: number;
  saveError: string | null;
  verificationCode: string | null;
}

export interface DurableSaveResult {
  ok: boolean;
  error?: string;
}

export interface InactivityControllerOptions {
  timeoutMs?: number;
  now?: () => number;
  randomValues?: (values: Uint32Array) => Uint32Array;
  isEnabled?: () => boolean;
  saveDurably?: () => Promise<DurableSaveResult>;
  onStateChange?: (state: InactivityState) => void;
}

const VERIFICATION_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Six readable, randomly generated characters. Ambiguous O/0 and I/1 are excluded. */
export function createInactivityVerificationCode(
  randomValues?: (values: Uint32Array) => Uint32Array,
): string {
  const values = new Uint32Array(6);
  const fillRandom =
    randomValues ??
    ((target: Uint32Array) => {
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        return crypto.getRandomValues(target);
      }
      for (let i = 0; i < target.length; i += 1) {
        target[i] = Math.floor(Math.random() * 0x1_0000_0000);
      }
      return target;
    });
  fillRandom(values);
  return Array.from(values, (value) => VERIFICATION_ALPHABET[value % VERIFICATION_ALPHABET.length]).join('');
}

export class InactivityController {
  private readonly timeoutMs: number;
  private readonly now: () => number;
  private readonly randomValues?: (values: Uint32Array) => Uint32Array;
  private readonly isEnabled: () => boolean;
  private readonly saveDurably?: () => Promise<DurableSaveResult>;
  private readonly onStateChange?: (state: InactivityState) => void;

  private phase: InactivityPhase = 'active';
  private lastActivityAtMs: number;
  private saveError: string | null = null;
  private verificationCode: string | null = null;
  private disposed = false;
  private saveAttempt = 0;

  constructor(options: InactivityControllerOptions) {
    this.timeoutMs = Math.max(5_000, Math.floor(options.timeoutMs ?? INACTIVITY_TIMEOUT_MS));
    this.now = options.now ?? (() => Date.now());
    this.randomValues = options.randomValues;
    this.isEnabled = options.isEnabled ?? (() => true);
    this.saveDurably = options.saveDurably;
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
      verificationCode: this.verificationCode,
    };
  }

  private emit(): void {
    this.onStateChange?.(this.getSnapshot());
  }

  /** Records genuine human input. Inputs are ignored while the verification gate is active. */
  recordActivity(explicitTimestampMs?: number): boolean {
    if (this.disposed || this.phase === 'verification_required') return false;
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
    this.verificationCode = null;
    this.saveAttempt += 1;
    this.emit();
  }

  dispose(): void {
    this.disposed = true;
    this.saveAttempt += 1;
  }

  /**
   * Checks for two minutes of inactivity. Once reached, it pauses behind a code
   * prompt and attempts a durable save without ever signing the player out.
   */
  async evaluateIdle(nowMs?: number): Promise<'active' | 'disabled' | 'verification_required'> {
    if (this.disposed || !this.isEnabled()) return 'disabled';
    if (this.phase === 'verification_required') return 'verification_required';

    const current = Number.isFinite(nowMs) ? Number(nowMs) : this.now();
    if (current - this.lastActivityAtMs < this.timeoutMs) return 'active';

    this.phase = 'verification_required';
    this.verificationCode = createInactivityVerificationCode(this.randomValues);
    this.saveError = null;
    const saveAttempt = ++this.saveAttempt;
    this.emit();

    if (this.saveDurably) {
      void Promise.resolve()
        .then(() => this.saveDurably?.())
        .then((result) => {
          if (this.disposed || saveAttempt !== this.saveAttempt || this.phase !== 'verification_required') return;
          if (!result?.ok) {
            this.saveError = result?.error || 'Cloud save could not be confirmed. Your session remains active.';
            this.emit();
          }
        })
        .catch((error: unknown) => {
          if (this.disposed || saveAttempt !== this.saveAttempt || this.phase !== 'verification_required') return;
          this.saveError =
            error instanceof Error && error.message
              ? error.message
              : 'Cloud save could not be confirmed. Your session remains active.';
          this.emit();
        });
    }

    return 'verification_required';
  }

  /** Correct code resumes the current session. Incorrect input rotates the code. */
  verifyCode(candidate: string): boolean {
    if (this.disposed || this.phase !== 'verification_required' || !this.verificationCode) return false;

    if (candidate.trim().toUpperCase() === this.verificationCode) {
      this.phase = 'active';
      this.lastActivityAtMs = this.now();
      this.verificationCode = null;
      this.saveError = null;
      this.saveAttempt += 1;
      this.emit();
      return true;
    }

    this.verificationCode = createInactivityVerificationCode(this.randomValues);
    this.emit();
    return false;
  }
}
