import React from 'react';

interface GlassCardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'glass' | 'clay' | 'elevated' | 'hero';
  children: React.ReactNode;
}

export const GlassCard: React.FC<GlassCardProps> = ({
  variant = 'glass',
  className = '',
  children,
  ...rest
}) => {
  const variantClass =
    variant === 'clay'
      ? 'ui-glass-card ui-glass-card--clay'
      : variant === 'elevated'
        ? 'ui-glass-card ui-glass-card--elevated'
        : variant === 'hero'
          ? 'ui-glass-card ui-glass-card--hero'
          : 'ui-glass-card';
  return (
    <div className={`${variantClass} ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
};
