import React, { useEffect, useRef, useState } from 'react';
import { interpolateValue } from '../../utils/motion';

interface AnimatedNumberProps {
  value: number;
  format?: (val: number) => string;
  durationMs?: number;
  className?: string;
  'data-testid'?: string;
}

function shouldSkipMotion(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return true;
  if (
    document.body?.classList.contains('noanim') ||
    document.body?.classList.contains('reduced-motion') ||
    document.body?.classList.contains('ui-fx-off')
  ) {
    return true;
  }
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  format = (n) => Math.round(n).toLocaleString('en-US'),
  durationMs = 360,
  className,
  'data-testid': testId,
}) => {
  const safeTarget = Number.isFinite(value) ? value : 0;
  const [display, setDisplay] = useState<number>(safeTarget);
  const currentRef = useRef<number>(safeTarget);

  useEffect(() => {
    const startVal = currentRef.current;
    if (Math.abs(safeTarget - startVal) < 0.001 || shouldSkipMotion() || durationMs <= 0) {
      currentRef.current = safeTarget;
      setDisplay(safeTarget);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const nextVal = interpolateValue(startVal, safeTarget, progress);
      currentRef.current = nextVal;
      setDisplay(nextVal);
      if (progress < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        currentRef.current = safeTarget;
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [safeTarget, durationMs]);

  return (
    <span className={`tabular-nums ${className || ''}`.trim()} data-testid={testId}>
      {format(display)}
    </span>
  );
};
