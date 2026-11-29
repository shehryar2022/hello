import React from 'react';

export type ClayTone = 'blue' | 'gold' | 'mint' | 'red' | 'neutral';

interface ClayButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: ClayTone;
  size?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}

export const ClayButton: React.FC<ClayButtonProps> = ({
  tone = 'blue',
  size = 'md',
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
  return (
    <button
      type={type}
      disabled={disabled}
      className={`btn ${sizeCls} ${toneCls} ${disabled ? 'no' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
};
