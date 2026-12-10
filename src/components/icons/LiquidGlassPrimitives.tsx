import React, { memo, useId } from 'react';
import type { LucideIcon } from 'lucide-react';
import { useThemeDesignSystem } from '../../themes/ThemeContext';
import type { ThemeDesignSystemId } from '../../game/types';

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
  opts?: { active?: boolean; animated?: boolean; system?: ThemeDesignSystemId },
): string {
  const parts = ['lg-ic', base];
  if (opts?.system && opts.system !== 'default') parts.push(`lg-ic--${opts.system}`);
  if (opts?.active) parts.push('lg-ic--active');
  if (opts?.animated) parts.push('lg-ic--anim');
  if (extra) parts.push(extra);
  return parts.join(' ');
}

export function useThemeIconStyle(baseStroke = 1.95): {
  system: ThemeDesignSystemId;
  strokeWidth: number;
  linecap: 'round' | 'square';
  linejoin: 'round' | 'miter';
  fillOpacity: number;
} {
  const system = useThemeDesignSystem();
  switch (system) {
    case 'liquid_glass':
      return {
        system,
        strokeWidth: Math.max(1.35, Number((baseStroke * 0.84).toFixed(2))),
        linecap: 'round',
        linejoin: 'round',
        fillOpacity: 0.24,
      };
    case 'claymorphism':
      return {
        system,
        strokeWidth: Math.min(2.85, Number((baseStroke * 1.24).toFixed(2))),
        linecap: 'round',
        linejoin: 'round',
        fillOpacity: 0.5,
      };
    case 'futuristic_neon':
      return {
        system,
        strokeWidth: Math.max(1.5, Number((baseStroke * 0.94).toFixed(2))),
        linecap: 'square',
        linejoin: 'miter',
        fillOpacity: 0.16,
      };
    case 'fintech_pro':
      return {
        system,
        strokeWidth: Math.max(1.55, Number((baseStroke * 0.88).toFixed(2))),
        linecap: 'square',
        linejoin: 'miter',
        fillOpacity: 0.13,
      };
    case 'aurora_glass':
      return {
        system,
        strokeWidth: Math.max(1.45, Number((baseStroke * 0.86).toFixed(2))),
        linecap: 'round',
        linejoin: 'round',
        fillOpacity: 0.28,
      };
    case 'neumorphism':
      return {
        system,
        strokeWidth: Math.min(2.6, Number((baseStroke * 1.12).toFixed(2))),
        linecap: 'round',
        linejoin: 'round',
        fillOpacity: 0.34,
      };
    default:
      return {
        system: 'default',
        strokeWidth: baseStroke,
        linecap: 'round',
        linejoin: 'round',
        fillOpacity: 0.2,
      };
  }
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
 * Shared SVG gradient definitions adapting across all 6 flagship design systems:
 * - Liquid Glass: translucent frosted gradient + specular crescent highlight
 * - Claymorphism: rich 3D tactile clay gradient + creamy soft top highlight
 * - Futuristic Neon: crisp energy core + electric rim
 * - Fintech Pro: institutional precision wash + crisp ledger rim
 * - Aurora Glass: translucent cyan-violet-teal borealis prism + luminous edge
 * - Neumorphism: soft dimensional top-left pearl cushion + gentle relief rim
 */
export const GlassAdaptiveDefs: React.FC<{
  ids: ReturnType<typeof useGlassIds>;
  tint?: string;
  fillOpacity?: number;
}> = ({ ids, tint = 'currentColor', fillOpacity = 0.2 }) => {
  const system = useThemeDesignSystem();

  if (system === 'fintech_pro') {
    const ledgerOp = Math.min(0.18, Math.max(0.08, fillOpacity * 0.85));
    return (
      <defs>
        <linearGradient id={ids.body} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#0891b2" stopOpacity={ledgerOp} />
          <stop offset="0.55" stopColor={tint} stopOpacity={ledgerOp * 0.85} />
          <stop offset="1" stopColor="#0a192f" stopOpacity={ledgerOp * 0.55} />
        </linearGradient>
        <linearGradient id={ids.spec} x1="2" y1="2" x2="20" y2="8" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#38bdf8" stopOpacity="0.6" />
          <stop offset="1" stopColor="#38bdf8" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={ids.rim} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#1d4ed8" stopOpacity="0.95" />
          <stop offset="1" stopColor={tint} stopOpacity="0.95" />
        </linearGradient>
      </defs>
    );
  }

  if (system === 'aurora_glass') {
    const auroraOp = Math.min(0.46, fillOpacity + 0.14);
    return (
      <defs>
        <linearGradient id={ids.body} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#38bdf8" stopOpacity={auroraOp} />
          <stop offset="0.5" stopColor="#8b5cf6" stopOpacity={auroraOp * 0.88} />
          <stop offset="1" stopColor="#14b8a6" stopOpacity={auroraOp * 0.72} />
        </linearGradient>
        <linearGradient id={ids.spec} x1="2" y1="2" x2="19" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#e0f2fe" stopOpacity="0.92" />
          <stop offset="0.6" stopColor="#67e8f9" stopOpacity="0.35" />
          <stop offset="1" stopColor="#a78bfa" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={ids.rim} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#22d3ee" stopOpacity="0.95" />
          <stop offset="0.55" stopColor="#a78bfa" stopOpacity="0.9" />
          <stop offset="1" stopColor="#2dd4bf" stopOpacity="0.95" />
        </linearGradient>
      </defs>
    );
  }

  if (system === 'neumorphism') {
    const neuOp = Math.min(0.48, fillOpacity + 0.12);
    return (
      <defs>
        <linearGradient id={ids.body} x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.86" />
          <stop offset="0.45" stopColor={tint} stopOpacity={neuOp} />
          <stop offset="1" stopColor="#94a3b8" stopOpacity={neuOp * 0.45} />
        </linearGradient>
        <linearGradient id={ids.spec} x1="3" y1="2" x2="15" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.92" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.06" />
        </linearGradient>
        <linearGradient id={ids.rim} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.82" />
          <stop offset="1" stopColor={tint} stopOpacity="0.92" />
        </linearGradient>
      </defs>
    );
  }

  if (system === 'claymorphism') {
    const clayOp = Math.min(0.68, fillOpacity + 0.28);
    return (
      <defs>
        <linearGradient id={ids.body} x1="4" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fffdf9" stopOpacity={Math.min(0.75, clayOp + 0.14)} />
          <stop offset="0.45" stopColor={tint} stopOpacity={clayOp} />
          <stop offset="1" stopColor={tint} stopOpacity={Math.max(0.24, clayOp * 0.72)} />
        </linearGradient>
        <linearGradient id={ids.spec} x1="4" y1="3" x2="16" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0.05" />
        </linearGradient>
        <linearGradient id={ids.rim} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.72" />
          <stop offset="1" stopColor={tint} stopOpacity="0.95" />
        </linearGradient>
      </defs>
    );
  }

  if (system === 'futuristic_neon') {
    const neonOp = Math.min(0.32, fillOpacity + 0.04);
    return (
      <defs>
        <linearGradient id={ids.body} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00f5ff" stopOpacity={neonOp * 0.9} />
          <stop offset="0.55" stopColor={tint} stopOpacity={neonOp} />
          <stop offset="1" stopColor="#d946ef" stopOpacity={neonOp * 0.65} />
        </linearGradient>
        <linearGradient id={ids.spec} x1="2" y1="2" x2="20" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7ee8ff" stopOpacity="0.92" />
          <stop offset="1" stopColor="#d946ef" stopOpacity="0.2" />
        </linearGradient>
        <linearGradient id={ids.rim} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00f5ff" stopOpacity="0.95" />
          <stop offset="1" stopColor={tint} stopOpacity="0.95" />
        </linearGradient>
      </defs>
    );
  }

  const boost = system === 'liquid_glass' ? 0.06 : 0;
  return (
    <defs>
      <linearGradient id={ids.body} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#ffffff" stopOpacity={Math.min(0.52, fillOpacity + 0.16 + boost)} />
        <stop offset="0.48" stopColor={tint} stopOpacity={Math.min(0.45, fillOpacity + boost)} />
        <stop offset="1" stopColor={tint} stopOpacity={Math.max(0.06, fillOpacity * 0.45)} />
      </linearGradient>
      <linearGradient id={ids.spec} x1="3" y1="2" x2="17" y2="15" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#ffffff" stopOpacity="0.88" />
        <stop offset="0.65" stopColor="#ffffff" stopOpacity="0.2" />
        <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
      </linearGradient>
      <linearGradient id={ids.rim} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#ffffff" stopOpacity="0.62" />
        <stop offset="0.5" stopColor={tint} stopOpacity="0.95" />
        <stop offset="1" stopColor={tint} stopOpacity="0.82" />
      </linearGradient>
    </defs>
  );
};

/**
 * Wraps specialized domain symbols inside the active theme's unified icon geometry,
 * stroke weight, and subtle aura / HUD brackets / clay cushioning / minimal purity.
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
      const tProps = useThemeIconStyle(strokeWidth);
      const cls = glassClass('lg-ic--glyph', className, {
        active,
        animated,
        system: tProps.system,
      });
      const ids = useGlassIds();
      return (
        <Comp
          size={s}
          color={color}
          strokeWidth={tProps.strokeWidth}
          strokeLinecap={tProps.linecap}
          strokeLinejoin={tProps.linejoin}
          className={cls}
          style={style}
          aria-label={ariaLabel}
          aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
          onClick={onClick}
        >
          {title ? <title>{title}</title> : null}
          <defs>
            <radialGradient id={ids.body} cx="35%" cy="28%" r="70%">
              <stop offset="0" stopColor="#ffffff" stopOpacity={tProps.system === 'claymorphism' ? 0.5 : tProps.system === 'aurora_glass' ? 0.42 : 0.34} />
              <stop
                offset="0.55"
                stopColor={tProps.system === 'aurora_glass' ? '#38bdf8' : color}
                stopOpacity={
                  tProps.system === 'claymorphism'
                    ? Math.min(0.28, haloOp * 1.9)
                    : tProps.system === 'fintech_pro'
                      ? Math.min(0.11, haloOp)
                      : tProps.system === 'aurora_glass'
                        ? Math.min(0.24, haloOp * 1.55)
                        : haloOp
                }
              />
              <stop offset="1" stopColor={tProps.system === 'aurora_glass' ? '#8b5cf6' : color} stopOpacity="0.02" />
            </radialGradient>
          </defs>
          {tProps.system === 'futuristic_neon' ? (
            <>
              <path
                d="M2.5 6V2.5H6M18 2.5h3.5V6M2.5 18v3.5H6M18 21.5h3.5V18"
                stroke={color}
                strokeOpacity="0.45"
                strokeWidth="1.2"
                fill="none"
              />
              <rect x="4.5" y="4.5" width="15" height="15" rx="2" fill={`url(#${ids.body})`} stroke="none" />
            </>
          ) : tProps.system === 'fintech_pro' ? (
            <rect
              x="2.8"
              y="2.8"
              width="18.4"
              height="18.4"
              rx="3.2"
              fill={`url(#${ids.body})`}
              stroke={color}
              strokeOpacity="0.22"
              strokeWidth="0.9"
            />
          ) : tProps.system === 'aurora_glass' ? (
            <>
              <circle cx="12" cy="12" r={haloR} fill={`url(#${ids.body})`} stroke="none" />
              <circle cx="12" cy="12" r={haloR + 0.8} stroke="#22d3ee" strokeOpacity="0.28" strokeWidth="0.85" fill="none" />
            </>
          ) : tProps.system === 'neumorphism' ? (
            <>
              <circle cx="12" cy="12" r={haloR} fill={`url(#${ids.body})`} stroke="#ffffff" strokeOpacity="0.58" strokeWidth="1" />
            </>
          ) : (
            <circle cx="12" cy="12" r={haloR} fill={`url(#${ids.body})`} stroke="none" />
          )}
        </Comp>
      );
    },
  );
  Wrapped.displayName = `ThemedIcon(${Comp.displayName || Comp.name || 'Icon'})`;
  return Wrapped;
}
