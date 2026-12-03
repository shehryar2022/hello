import React, { memo, useId } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface GlassIconProps {
  size?: number | string;
  color?: string;
  strokeWidth?: number;
  className?: string;
  style?: React.CSSProperties;
  fill?: string;
  animated?: boolean;
  active?: boolean;
  title?: string;
  'aria-label'?: string;
  'aria-hidden'?: boolean | 'true' | 'false';
  onClick?: React.MouseEventHandler<SVGSVGElement>;
}

export function resolveIconSize(size?: number | string, fallback = 18): number {
  if (typeof size === 'number' && Number.isFinite(size)) return size;
  if (typeof size === 'string') {
    const parsed = Number.parseFloat(size);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function glassClass(
  base: string,
  extra?: string,
  opts?: { active?: boolean; animated?: boolean },
): string {
  const parts = ['lg-ic', base];
  if (opts?.active) parts.push('lg-ic--active');
  if (opts?.animated) parts.push('lg-ic--anim');
  if (extra) parts.push(extra);
  return parts.join(' ');
}

export function useGlassIds() {
  const uid = useId().replace(/:/g, '');
  return {
    body: `lgb_${uid}`,
    accent: `lga_${uid}`,
    spec: `lgs_${uid}`,
    rim: `lgr_${uid}`,
  };
}

/**
 * Shared SVG gradient definitions for Apple Liquid Glass depth:
 * - body: subtle translucent frosted tint adapted from stroke/currentColor
 * - spec: top-left specular crescent reflection
 * - rim: soft diagonal edge highlight
 */
export const GlassAdaptiveDefs: React.FC<{
  ids: ReturnType<typeof useGlassIds>;
  tint?: string;
  fillOpacity?: number;
}> = ({ ids, tint = 'currentColor', fillOpacity = 0.2 }) => (
  <defs>
    <linearGradient id={ids.body} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
      <stop offset="0" stopColor="#ffffff" stopOpacity={Math.min(0.42, fillOpacity + 0.14)} />
      <stop offset="0.48" stopColor={tint} stopOpacity={fillOpacity} />
      <stop offset="1" stopColor={tint} stopOpacity={Math.max(0.06, fillOpacity * 0.45)} />
    </linearGradient>
    <linearGradient id={ids.spec} x1="3" y1="2" x2="17" y2="15" gradientUnits="userSpaceOnUse">
      <stop offset="0" stopColor="#ffffff" stopOpacity="0.82" />
      <stop offset="0.65" stopColor="#ffffff" stopOpacity="0.18" />
      <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
    </linearGradient>
    <linearGradient id={ids.rim} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
      <stop offset="0" stopColor="#ffffff" stopOpacity="0.55" />
      <stop offset="0.5" stopColor={tint} stopOpacity="0.95" />
      <stop offset="1" stopColor={tint} stopOpacity="0.82" />
    </linearGradient>
  </defs>
);

/**
 * Wraps specialized domain symbols (vehicles, fauna, lab equipment) inside the unified
 * Apple Liquid Glass geometry, stroke proportions, and subtle inner glass aura so zero raw
 * third-party icons render inconsistently anywhere in the app.
 */
export function withLiquidGlass(
  Comp: LucideIcon,
  options?: {
    tintOpacity?: number;
    haloScale?: number;
  },
): React.FC<GlassIconProps> {
  const haloOp = options?.tintOpacity ?? 0.13;
  const haloR = options?.haloScale ?? 8.8;
  const Wrapped = memo<GlassIconProps>(
    ({
      size = 20,
      color = 'currentColor',
      strokeWidth = 1.95,
      className,
      style,
      active,
      animated,
      title,
      'aria-label': ariaLabel,
      'aria-hidden': ariaHidden,
      onClick,
    }) => {
      const s = resolveIconSize(size, 20);
      const cls = glassClass('lg-ic--glyph', className, { active, animated });
      const ids = useGlassIds();
      return (
        <Comp
          size={s}
          color={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cls}
          style={style}
          aria-label={ariaLabel}
          aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
          onClick={onClick}
        >
          {title ? <title>{title}</title> : null}
          <defs>
            <radialGradient id={ids.body} cx="35%" cy="28%" r="70%">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.34" />
              <stop offset="0.55" stopColor={color} stopOpacity={haloOp} />
              <stop offset="1" stopColor={color} stopOpacity="0.02" />
            </radialGradient>
          </defs>
          <circle cx="12" cy="12" r={haloR} fill={`url(#${ids.body})`} stroke="none" />
        </Comp>
      );
    },
  );
  Wrapped.displayName = `LiquidGlass(${Comp.displayName || Comp.name || 'Icon'})`;
  return Wrapped;
}
