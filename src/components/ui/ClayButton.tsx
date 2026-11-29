import React from 'react';

export type ClayTone = 'blue' | 'gold' | 'mint' | 'red' | 'neutral';

interface ClayButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: ClayTone;
  size?: 'sm' | 'md' | 'lg';
  glow?: boolean;
  loading?: boolean;
  children: React.ReactNode;
}

export const ClayButton: React.FC<ClayButtonProps> = ({
  tone = 'blue',
  size = 'md',
  glow = false,
  loading = false,
  className = '',
  type = 'button',
  disabled,
  children,
  ...rest
}) => {
  const toneCls =
    tone === 'gold'
      ? 'gold'
      : tone === 'mint'
        ? 'mint'
        : tone === 'red'
          ? 'red'
          : tone === 'neutral'
            ? 'clay-neutral'
            : '';
  const sizeCls = size === 'sm' ? 'sm' : size === 'lg' ? 'collect' : '';
  const glowCls = glow && !disabled ? 'btn-glow' : '';
  const loadingCls = loading ? 'is-loading' : '';
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`btn ui-clay-btn ${sizeCls} ${toneCls} ${glowCls} ${loadingCls} ${disabled ? 'no' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
};
