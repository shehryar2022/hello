/**
 * Lightweight Web Audio synthesizer for Tap-to-Pay NFC terminal and biometric lock.
 * Always honors the player's soundEnabled setting and degrades safely on restricted contexts.
 */

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

function playTone(freq: number, durationMs: number, type: OscillatorType, gainPeak = 0.08, delayMs = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + delayMs / 1000;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(gainPeak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, start + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationMs / 1000 + 0.02);
  } catch {
    // Ignore audio context restrictions
  }
}

export function playScanTick(enabled: boolean): void {
  if (!enabled) return;
  playTone(540, 45, 'sine', 0.035);
}

export function playTapBeep(enabled: boolean): void {
  if (!enabled) return;
  playTone(1320, 80, 'sine', 0.08, 0);
  playTone(1760, 90, 'sine', 0.07, 90);
}

export function playApprovedChime(enabled: boolean): void {
  if (!enabled) return;
  playTone(659.25, 110, 'triangle', 0.09, 0);
  playTone(880, 120, 'triangle', 0.09, 95);
  playTone(1318.5, 220, 'triangle', 0.1, 195);
}

export function playDeclinedTone(enabled: boolean): void {
  if (!enabled) return;
  playTone(240, 140, 'sawtooth', 0.07, 0);
  playTone(185, 240, 'sawtooth', 0.08, 150);
}
