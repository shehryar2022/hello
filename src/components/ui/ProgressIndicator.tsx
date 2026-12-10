import React from 'react';
import { useThemeDesignSystem } from '../../themes/ThemeContext';
import { clampPct } from '../../utils/motion';

interface ProgressIndicatorProps {
  value: number;
  max?: number;
  color?: string;
  height?: number;
  animated?: boolean;
  className?: string;
}

export const ProgressIndicator: React.FC<ProgressIndicatorProps> = ({
  value,
  max = 100,
  color = 'var(--cy)',
  height,
  animated = true,
  className = '',
}) => {
  const system = useThemeDesignSystem();
  const pct = clampPct(value, max);
  return (
    <div
      data-ui-system={system}
      className={`bar ui-progress ui-progress--${system} ${animated ? 'ui-progress--animated' : ''} ${className}`.trim()}
      style={height ? { height } : undefined}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <i style={{ width: `${pct}%`, '--c': color } as React.CSSProperties} />
    </div>
  );
};
