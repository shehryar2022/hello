export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  const inv = 1 - clamped;
  return 1 - inv * inv * inv;
}

export function interpolateValue(from: number, to: number, progress: number): number {
  const a = Number.isFinite(from) ? from : 0;
  const b = Number.isFinite(to) ? to : 0;
  const eased = easeOutCubic(progress);
  return a + (b - a) * eased;
}

export function clampPct(value: number, max = 100): number {
  if (!Number.isFinite(value) || !Number.isFinite(max) || max <= 0) return 0;
  return Math.max(0, Math.min(100, (value / max) * 100));
}
