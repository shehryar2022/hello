import React, { memo } from 'react';
import { MAX_RANK, RANKS } from '../../game/constants';
import {
  GlassAdaptiveDefs,
  glassClass,
  resolveIconSize,
  useGlassIds,
  type GlassIconProps,
} from './LiquidGlassPrimitives';

export const CashCoinIcon: React.FC<GlassIconProps> = memo(({
  size = 18,
  className,
  style,
  animated,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
  onClick,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--cash', className, { animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <defs>
        <linearGradient id={ids.body} x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFF8C9" />
          <stop offset="0.38" stopColor="#FFD65A" />
          <stop offset="0.82" stopColor="#F59E0B" />
          <stop offset="1" stopColor="#D97706" />
        </linearGradient>
        <linearGradient id={ids.rim} x1="4" y1="2" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="0.5" stopColor="#FDE68A" />
          <stop offset="1" stopColor="#B45309" />
        </linearGradient>
        <linearGradient id={ids.spec} x1="5" y1="3" x2="15" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.72" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Subtle 3D glass thickness lip */}
      <circle cx="12" cy="12.8" r="9.5" fill="#92400E" fillOpacity="0.34" />
      {/* Liquid glass gold coin body */}
      <circle cx="12" cy="11.6" r="9.6" fill={`url(#${ids.body})`} stroke={`url(#${ids.rim})`} strokeWidth="1.45" />
      {/* Inner recessed coin ring */}
      <circle cx="12" cy="11.6" r="7.1" stroke="#92400E" strokeOpacity="0.28" strokeWidth="1.1" />
      {/* Top-left liquid glass crescent reflection */}
      <path d="M5.8 8.4A7.4 7.4 0 0 1 15.6 5.2" stroke={`url(#${ids.spec})`} strokeWidth="1.8" strokeLinecap="round" />
      <ellipse cx="9.2" cy="6.9" rx="3.4" ry="1.35" transform="rotate(-22 9.2 6.9)" fill="#FFFFFF" fillOpacity="0.48" />
      {/* Sovereign currency glyph */}
      <path
        d="M12 6.9v9.4M9.7 9.4c0-1 .98-1.65 2.3-1.65s2.3.65 2.3 1.65c0 1.1-1.1 1.58-2.3 1.85-1.2.27-2.3.75-2.3 1.85 0 1 .98 1.65 2.3 1.65s2.3-.65 2.3-1.65"
        stroke="#6B3A00"
        strokeWidth="1.85"
        strokeLinecap="round"
      />
    </svg>
  );
});

export const GemDiamondIcon: React.FC<GlassIconProps> = memo(({
  size = 18,
  className,
  style,
  animated,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
  onClick,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--gem', className, { animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <defs>
        <linearGradient id={ids.body} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#D4FAFF" />
          <stop offset="0.35" stopColor="#58D1FF" />
          <stop offset="0.74" stopColor="#3B82F6" />
          <stop offset="1" stopColor="#7C5CFF" />
        </linearGradient>
        <linearGradient id={ids.accent} x1="6" y1="4" x2="17" y2="11" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.88" />
          <stop offset="1" stopColor="#A5F3FC" stopOpacity="0.32" />
        </linearGradient>
        <linearGradient id={ids.rim} x1="3" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#BAE6FD" />
        </linearGradient>
      </defs>
      {/* Subtle depth aura */}
      <path d="M6.4 4.8h11.2l4 5.4L12 21.4 2.4 10.2 6.4 4.8z" fill="#1D4ED8" fillOpacity="0.22" />
      {/* Refractive crystal silhouette */}
      <path
        d="M6.4 4h11.2l4 5.4L12 20.6 2.4 9.4 6.4 4z"
        fill={`url(#${ids.body})`}
        stroke={`url(#${ids.rim})`}
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      {/* Top crown facet */}
      <path d="M6.4 4h11.2l-2.4 5.4H8.8L6.4 4z" fill={`url(#${ids.accent})`} />
      {/* Internal refraction edges */}
      <path
        d="M2.6 9.4h18.8M8.8 9.4L12 20.6l3.2-11.2"
        stroke="#FFFFFF"
        strokeOpacity="0.6"
        strokeWidth="1.05"
        strokeLinejoin="round"
      />
      {/* Specular glint */}
      <circle cx="8.4" cy="6.9" r="1.15" fill="#FFFFFF" fillOpacity="0.9" />
    </svg>
  );
});

export const BuddyCoinIcon: React.FC<GlassIconProps> = memo(({
  size = 18,
  className,
  style,
  animated,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
  onClick,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--buddy', className, { animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <defs>
        <linearGradient id={ids.body} x1="3" y1="2" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#A7F3D0" />
          <stop offset="0.45" stopColor="#2DD4BF" />
          <stop offset="1" stopColor="#0F766E" />
        </linearGradient>
        <linearGradient id={ids.rim} x1="4" y1="2" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.92" />
          <stop offset="0.65" stopColor="#99F6E4" />
          <stop offset="1" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12.7" r="9.5" fill="#0F766E" fillOpacity="0.3" />
      <circle cx="12" cy="11.6" r="9.6" fill={`url(#${ids.body})`} stroke={`url(#${ids.rim})`} strokeWidth="1.45" />
      <circle cx="12" cy="11.6" r="6.9" stroke="#CCFBF1" strokeOpacity="0.52" strokeWidth="1.1" strokeDasharray="2.2 1.6" />
      <ellipse cx="9.2" cy="6.9" rx="3.2" ry="1.25" transform="rotate(-22 9.2 6.9)" fill="#FFFFFF" fillOpacity="0.42" />
      <path
        d="M12 15.6c-2.55-1.85-4-3.32-4-5.05a2.32 2.32 0 0 1 4-1.5 2.32 2.32 0 0 1 4 1.5c0 1.73-1.45 3.2-4 5.05z"
        fill="#FFFBEB"
        stroke="#0F766E"
        strokeWidth="1.15"
        strokeLinejoin="round"
      />
    </svg>
  );
});

export const RankEmblem: React.FC<{
  rank: number;
  size?: number;
  className?: string;
}> = memo(({ rank, size = 24, className }) => {
  const safeRank = Math.max(1, Math.min(MAX_RANK, Math.floor(rank || 1)));
  const def = RANKS[safeRank] || RANKS[1];
  const color = def.c || '#94a3b8';
  const ids = useGlassIds();

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={glassClass('lg-ic--rank', className)}
      aria-label={def.n}
    >
      <title>{def.n}</title>
      <defs>
        <linearGradient id={ids.body} x1="6" y1="3" x2="26" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={color} stopOpacity="0.34" />
          <stop offset="0.55" stopColor="#1E2448" stopOpacity="0.92" />
          <stop offset="1" stopColor="#0B0F26" stopOpacity="0.96" />
        </linearGradient>
        <linearGradient id={ids.rim} x1="6" y1="3" x2="26" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.88" />
          <stop offset="0.4" stopColor={color} />
          <stop offset="1" stopColor={color} stopOpacity="0.72" />
        </linearGradient>
        <linearGradient id={ids.spec} x1="6" y1="4" x2="21" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.45" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Liquid Glass shield base */}
      <path
        d="M16 2.6L26.8 7.5v8.2c0 6.4-4.6 11.6-10.8 13.7C9.8 27.3 5.2 22.1 5.2 15.7V7.5L16 2.6z"
        fill={`url(#${ids.body})`}
        stroke={`url(#${ids.rim})`}
        strokeWidth="2"
        strokeLinejoin="round"
      />
      {/* Top-left frosted crystal facet */}
      <path
        d="M16 4.4L7.1 8.5v6.6c0 1.4.2 2.7.6 3.9C11.2 14.3 15.6 11 24.4 9.5l.5-1L16 4.4z"
        fill={`url(#${ids.spec})`}
      />
      <path
        d="M16 5.7L23.8 9.3v6.2c0 4.7-3.3 8.6-7.8 10.3-4.5-1.7-7.8-5.6-7.8-10.3V9.3L16 5.7z"
        fill={color}
        fillOpacity="0.16"
        stroke="#FFFFFF"
        strokeOpacity="0.22"
        strokeWidth="0.9"
      />
      {safeRank <= 3 && (
        <path
          d="M11 18l5-6.5L21 18l-5 3.2L11 18z"
          fill={color}
          stroke="#fff"
          strokeOpacity="0.65"
          strokeWidth="1"
          strokeLinejoin="round"
        />
      )}
      {safeRank >= 4 && safeRank <= 6 && (
        <path
          d="M16 9l2.1 4.2 4.6.7-3.3 3.2.8 4.6-4.2-2.2-4.2 2.2.8-4.6-3.3-3.2 4.6-.7L16 9z"
          fill={color}
          stroke="#fff"
          strokeOpacity="0.68"
          strokeWidth="0.95"
          strokeLinejoin="round"
        />
      )}
      {safeRank >= 7 && safeRank <= 9 && (
        <>
          <circle cx="16" cy="15.5" r="5" fill={color} fillOpacity="0.34" stroke={color} strokeWidth="1.6" />
          <path d="M16 10.5v10M11 15.5h10" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" />
        </>
      )}
      {safeRank >= 10 && safeRank <= 16 && (
        <path
          d="M9.5 19.5l1.5-7 3.5 3 1.5-5 1.5 5 3.5-3 1.5 7h-13z"
          fill={color}
          stroke="#fff"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      )}
      {safeRank >= 17 && (
        <>
          <circle cx="16" cy="15.5" r="7.2" stroke={color} strokeOpacity="0.68" strokeWidth="1.15" strokeDasharray="2 2" />
          <path
            d="M9.5 19.5l1.5-7 3.5 3 1.5-5 1.5 5 3.5-3 1.5 7h-13z"
            fill={color}
            stroke="#fff"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <circle cx="16" cy="8.5" r="1.45" fill="#fff" />
        </>
      )}
    </svg>
  );
});

export const LoaderSpinnerIcon: React.FC<GlassIconProps> = memo(({
  size = 16,
  color = 'currentColor',
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 16);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--spinner li-spin', className)}
      style={style}
      aria-hidden={ariaHidden}
    >
      <defs>
        <linearGradient id={ids.rim} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={color} stopOpacity="1" />
          <stop offset="0.6" stopColor={color} stopOpacity="0.45" />
          <stop offset="1" stopColor={color} stopOpacity="0.06" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="9" stroke={color} strokeOpacity="0.18" strokeWidth="2.3" />
      <path d="M12 3a9 9 0 0 1 8.65 6.45" stroke={`url(#${ids.rim})`} strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="12" cy="3" r="1.45" fill={color} />
    </svg>
  );
});

export const RarityStars: React.FC<{
  filled: number;
  total?: number;
  size?: number;
  color?: string;
  emptyColor?: string;
  className?: string;
}> = memo(({
  filled,
  total,
  size = 11,
  color = '#f59e0b',
  emptyColor = 'currentColor',
  className,
}) => {
  const count = Math.max(1, filled);
  const max = Math.max(count, total ?? count);
  return (
    <span
      className={className ? `lg-rarity-stars ${className}` : 'lg-rarity-stars'}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 2, verticalAlign: 'middle' }}
      aria-hidden="true"
    >
      {Array.from({ length: max }).map((_, idx) => {
        const isOn = idx < count;
        return (
          <svg
            key={idx}
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            className="lg-ic lg-ic--star"
          >
            <path
              d="M12 2.8l2.65 5.48 6.03.88-4.36 4.24 1.03 6.01L12 16.58l-5.35 2.83 1.03-6.01L3.32 9.16l6.03-.88L12 2.8z"
              fill={isOn ? color : emptyColor}
              fillOpacity={isOn ? 0.92 : 0.14}
              stroke={isOn ? color : emptyColor}
              strokeOpacity={isOn ? 1 : 0.36}
              strokeWidth="1.7"
              strokeLinejoin="round"
            />
            {isOn && (
              <path
                d="M12 4.6l1.75 3.65-3.9.6 2.15-4.25z"
                fill="#FFFFFF"
                fillOpacity="0.45"
              />
            )}
          </svg>
        );
      })}
    </span>
  );
});

/* ---------------- Core Navigation & Chrome Liquid Glass Icons ---------------- */

export const Home: React.FC<GlassIconProps> = memo(({
  size = 18,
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
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--home', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={active ? 0.28 : 0.18} />
      <path
        d="M4.2 10.6L12 4l7.8 6.6v8.2a2 2 0 0 1-2 2H6.2a2 2 0 0 1-2-2v-8.2z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <path d="M9.5 20.8v-6.2a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5v6.2" stroke={color} strokeWidth={strokeWidth * 0.92} strokeLinecap="round" />
      <path d="M5.6 10.2L12 4.9l3.2 2.7" stroke={`url(#${ids.spec})`} strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
});

export const Building2: React.FC<GlassIconProps> = memo(({
  size = 18,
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
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--building', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={active ? 0.28 : 0.18} />
      <rect x="6" y="3.2" width="12" height="17.6" rx="2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={strokeWidth} />
      <path d="M6 10.5H4a1.5 1.5 0 0 0-1.5 1.5v7.3A1.5 1.5 0 0 0 4 20.8h2M18 8.5h2A1.5 1.5 0 0 1 21.5 10v9.3a1.5 1.5 0 0 1-1.5 1.5h-2" stroke={color} strokeWidth={strokeWidth * 0.92} strokeLinecap="round" />
      <path d="M9.6 7.4h1.4M13 7.4h1.4M9.6 11.2h1.4M13 11.2h1.4M9.6 15h1.4M13 15h1.4" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <path d="M7.5 4.7h6" stroke={`url(#${ids.spec})`} strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
});

export const TrendingUp: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 2,
  className,
  style,
  active,
  animated,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
  onClick,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--trend', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.2} />
      <path d="M3 17.5l6.2-6.2 4 4L21 7.2V19a1.5 1.5 0 0 1-1.5 1.5H4.5A1.5 1.5 0 0 1 3 19v-1.5z" fill={`url(#${ids.body})`} />
      <path d="M3 17l6.2-6.2 4 4L21 7" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15.8 7H21v5.2" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
});

export const SlidersHorizontal: React.FC<GlassIconProps> = memo(({
  size = 18,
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
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--sliders', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.24} />
      <path d="M4 6.5h16M4 12h16M4 17.5h16" stroke={color} strokeOpacity="0.65" strokeWidth={strokeWidth} strokeLinecap="round" />
      <circle cx="9" cy="6.5" r="2.3" fill={`url(#${ids.body})`} stroke={color} strokeWidth={strokeWidth} />
      <circle cx="15.5" cy="12" r="2.3" fill={`url(#${ids.body})`} stroke={color} strokeWidth={strokeWidth} />
      <circle cx="10.5" cy="17.5" r="2.3" fill={`url(#${ids.body})`} stroke={color} strokeWidth={strokeWidth} />
    </svg>
  );
});

export const Trophy: React.FC<GlassIconProps> = memo(({
  size = 18,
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
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--trophy', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.24} />
      <path
        d="M7 4.2h10v5.6a5 5 0 0 1-10 0V4.2z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <path d="M7 5.8H4.6a1.4 1.4 0 0 0-1.4 1.4v1.4a3 3 0 0 0 3 3H7M17 5.8h2.4a1.4 1.4 0 0 1 1.4 1.4v1.4a3 3 0 0 1-3 3H17" stroke={color} strokeWidth={strokeWidth * 0.92} strokeLinecap="round" />
      <path d="M12 14.8v4.4M8.5 19.6h7" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <path d="M8.8 6h4.2" stroke={`url(#${ids.spec})`} strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  );
});

export const Sparkles: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.9,
  className,
  style,
  active,
  animated,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
  onClick,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--sparkles', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.26} />
      <path
        d="M11 3.5l1.65 4.65L17.3 9.8l-4.65 1.65L11 16.1l-1.65-4.65L4.7 9.8l4.65-1.65L11 3.5z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <path
        d="M18.2 14.2l.85 2.15 2.15.85-2.15.85-.85 2.15-.85-2.15-2.15-.85 2.15-.85.85-2.15z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={strokeWidth * 0.85}
        strokeLinejoin="round"
      />
      <circle cx="17.8" cy="5.5" r="1.1" fill={color} fillOpacity="0.85" />
    </svg>
  );
});

export const Gift: React.FC<GlassIconProps> = memo(({
  size = 18,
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
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--gift', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.22} />
      <rect x="4" y="11.5" width="16" height="9" rx="2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={strokeWidth} />
      <rect x="3" y="8" width="18" height="3.8" rx="1.3" fill={`url(#${ids.body})`} stroke={color} strokeWidth={strokeWidth} />
      <path d="M12 8v12.5" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <path d="M12 8H8.6a2.1 2.1 0 1 1 0-4.2C10.9 3.8 12 8 12 8zM12 8h3.4a2.1 2.1 0 1 0 0-4.2C13.1 3.8 12 8 12 8z" stroke={color} strokeWidth={strokeWidth * 0.92} strokeLinejoin="round" />
    </svg>
  );
});

export const Award: React.FC<GlassIconProps> = memo(({
  size = 18,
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
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--award', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.24} />
      <circle cx="12" cy="9.2" r="6" fill={`url(#${ids.body})`} stroke={color} strokeWidth={strokeWidth} />
      <path d="M9 14.6l-1.2 6.6 4.2-2.2 4.2 2.2-1.2-6.6" stroke={color} strokeWidth={strokeWidth * 0.94} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M12 6.5l.8 1.7 1.9.3-1.35 1.3.32 1.85-1.67-.88-1.67.88.32-1.85-1.35-1.3 1.9-.3L12 6.5z" fill={color} fillOpacity="0.45" />
    </svg>
  );
});

export const Tv: React.FC<GlassIconProps> = memo(({
  size = 18,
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
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--tv', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.2} />
      <rect x="2.8" y="6.2" width="18.4" height="13.8" rx="3" fill={`url(#${ids.body})`} stroke={color} strokeWidth={strokeWidth} />
      <path d="M8.5 3.4L12 6.2l3.5-2.8" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10.2 10.6l4.4 2.5-4.4 2.5v-5z" fill={color} fillOpacity="0.72" stroke={color} strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
});

export const Gem: React.FC<GlassIconProps> = memo(({
  size = 18,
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
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--gem-outline', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.25} />
      <path d="M6.5 4.2h11l3.8 5.2L12 20.5 2.7 9.4l3.8-5.2z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
      <path d="M2.9 9.4h18.2M6.5 4.2l2.6 5.2L12 20.5l2.9-11.1 2.6-5.2" stroke={color} strokeOpacity="0.58" strokeWidth={strokeWidth * 0.72} strokeLinejoin="round" />
      <path d="M7.6 5.8h4.2" stroke={`url(#${ids.spec})`} strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
});

export const Megaphone: React.FC<GlassIconProps> = memo(({
  size = 18,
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
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--megaphone', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.22} />
      <path
        d="M3.5 11.4c0-1.2.95-2.2 2.15-2.2h3.4l8.8-4.4a1 1 0 0 1 1.45.9v12.6a1 1 0 0 1-1.45.9l-8.8-4.4H5.65c-1.2 0-2.15-1-2.15-2.2v-1.2z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <path d="M6.8 14.8l1.6 4.7a1 1 0 0 0 .95.68h1.15a.8.8 0 0 0 .75-1.08l-1.35-4.3" stroke={color} strokeWidth={strokeWidth * 0.92} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
});

export const Crown: React.FC<GlassIconProps> = memo(({
  size = 18,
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
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--crown', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.26} />
      <path
        d="M3.4 8.2l4.4 4.1L12 5.4l4.2 6.9 4.4-4.1-1.7 9.6a1.4 1.4 0 0 1-1.38 1.15H6.48A1.4 1.4 0 0 1 5.1 17.8L3.4 8.2z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <circle cx="12" cy="4.4" r="1.15" fill={color} />
    </svg>
  );
});

export const Bell: React.FC<GlassIconProps> = memo(({
  size = 18,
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
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--bell', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.22} />
      <path
        d="M6.2 10.4a5.8 5.8 0 0 1 11.6 0c0 4.5 1.8 6.1 2.2 6.6H4c.4-.5 2.2-2.1 2.2-6.6z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <path d="M10.2 19.6a2 2 0 0 0 3.6 0" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <path d="M8.5 7.4a4.2 4.2 0 0 1 3.5-1.9" stroke={`url(#${ids.spec})`} strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
});

export const BellOff: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
  onClick,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--bell-off', className)}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.14} />
      <path
        d="M8.4 6.2A5.8 5.8 0 0 1 17.8 10.4c0 2.5.6 4.2 1.2 5.2M6.2 10.8c0 4-1.7 5.6-2.2 6.2h11.8M10.2 19.6a2 2 0 0 0 3.6 0"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M3.5 3.5l17 17" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </svg>
  );
});

export const Settings: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.9,
  className,
  style,
  active,
  animated,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
  onClick,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--settings', className, { active, animated })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.2} />
      <path
        d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="3" stroke={color} strokeWidth={strokeWidth} />
    </svg>
  );
});

export const Lock: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
  onClick,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--lock', className)}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={0.2} />
      <rect x="4.5" y="10.5" width="15" height="10.2" rx="2.6" fill={`url(#${ids.body})`} stroke={color} strokeWidth={strokeWidth} />
      <path d="M8 10.5V7.6a4 4 0 0 1 8 0v2.9" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
      <circle cx="12" cy="15.4" r="1.25" fill={color} />
    </svg>
  );
});

export const Plus: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 2.2,
  className,
  style,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
  onClick,
}) => {
  const s = resolveIconSize(size, 18);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--plus', className)}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <path d="M12 5v14M5 12h14" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" />
    </svg>
  );
});

export const MoreHorizontal: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  className,
  style,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
  onClick,
}) => {
  const s = resolveIconSize(size, 18);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--more', className)}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <circle cx="5.8" cy="12" r="2" fill={color} />
      <circle cx="12" cy="12" r="2" fill={color} />
      <circle cx="18.2" cy="12" r="2" fill={color} />
    </svg>
  );
});
