import React, { memo } from 'react';
import { MAX_RANK, RANKS } from '../../game/constants';
import {
  GlassAdaptiveDefs,
  glassClass,
  resolveIconSize,
  useGlassIds,
  useThemeIconStyle,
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
  const { system } = useThemeIconStyle();

  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--cash', className, { animated, system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <defs>
        <linearGradient id={ids.body} x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={system === 'futuristic_neon' ? '#FEF08A' : '#FFF8C9'} />
          <stop offset="0.38" stopColor={system === 'fintech_pro' ? '#FBBF24' : '#FFD65A'} />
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

      {system === 'futuristic_neon' ? (
        <>
          {/* Octagonal cyber credit token preserving ₨ currency symbol */}
          <polygon
            points="7.8,2.6 16.2,2.6 21.4,7.8 21.4,16.2 16.2,21.4 7.8,21.4 2.6,16.2 2.6,7.8"
            fill="#141028"
            stroke="#FBBF24"
            strokeWidth="1.5"
          />
          <polygon
            points="8.7,4.2 15.3,4.2 19.8,8.7 19.8,15.3 15.3,19.8 8.7,19.8 4.2,15.3 4.2,8.7"
            fill={`url(#${ids.body})`}
            fillOpacity="0.22"
            stroke="#FDE68A"
            strokeOpacity="0.55"
            strokeWidth="0.9"
          />
          <path
            d="M12 6.8v10.4M9.6 9.3c0-1 .98-1.65 2.4-1.65s2.4.65 2.4 1.65c0 1.1-1.15 1.58-2.4 1.85-1.25.27-2.4.75-2.4 1.85 0 1 .98 1.65 2.4 1.65s2.4-.65 2.4-1.65"
            stroke="#FDE047"
            strokeWidth="1.85"
            strokeLinecap="square"
          />
        </>
      ) : system === 'fintech_pro' ? (
        <>
          {/* Institutional reserve bullion medallion preserving ₨ currency symbol */}
          <circle cx="12" cy="12" r="9.6" fill="#0A192F" stroke="#38BDF8" strokeWidth="1.4" />
          <circle cx="12" cy="12" r="7.5" fill="#FEF3C7" stroke="#D97706" strokeWidth="1.2" />
          <path d="M12 3.2v1.3M12 19.5v1.3M3.2 12h1.3M19.5 12h1.3" stroke="#38BDF8" strokeOpacity="0.7" strokeWidth="1.1" />
          <path
            d="M12 7.2v9.6M9.8 9.6c0-.92.92-1.52 2.2-1.52s2.2.6 2.2 1.52c0 1.02-1.05 1.46-2.2 1.72-1.15.26-2.2.7-2.2 1.72 0 .92.92 1.52 2.2 1.52s2.2-.6 2.2-1.52"
            stroke="#0A192F"
            strokeWidth="1.75"
            strokeLinecap="square"
          />
        </>
      ) : system === 'aurora_glass' ? (
        <>
          {/* Polar translucent borealis medallion preserving ₨ currency symbol */}
          <circle cx="12" cy="12" r="9.8" fill="#0B1229" fillOpacity="0.88" stroke="#22D3EE" strokeWidth="1.35" />
          <circle cx="12" cy="12" r="7.4" fill={`url(#${ids.body})`} fillOpacity="0.92" stroke="#A78BFA" strokeOpacity="0.75" strokeWidth="1" />
          <path d="M6.2 8.2A7 7 0 0 1 16 5.2" stroke="#E0F2FE" strokeOpacity="0.85" strokeWidth="1.35" strokeLinecap="round" />
          <path
            d="M12 7v9.8M9.75 9.45c0-.95.96-1.58 2.25-1.58s2.25.63 2.25 1.58c0 1.04-1.08 1.5-2.25 1.76-1.17.26-2.25.72-2.25 1.76 0 .95.96 1.58 2.25 1.58s2.25-.63 2.25-1.58"
            stroke="#3B1D00"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </>
      ) : system === 'neumorphism' ? (
        <>
          {/* Soft-dimensional embossed pearl/gold coin preserving ₨ currency symbol */}
          <circle cx="12" cy="12.6" r="9.6" fill="#94A3B8" fillOpacity="0.32" />
          <circle cx="12" cy="11.6" r="9.6" fill="#E6ECF5" stroke="#FFFFFF" strokeWidth="1.6" />
          <circle cx="12" cy="11.6" r="7.2" fill={`url(#${ids.body})`} stroke="#FFFFFF" strokeOpacity="0.72" strokeWidth="1.15" />
          <ellipse cx="9.2" cy="7.2" rx="2.9" ry="1.15" transform="rotate(-22 9.2 7.2)" fill="#FFFFFF" fillOpacity="0.7" />
          <path
            d="M12 7v9.2M9.8 9.4c0-.94.95-1.56 2.2-1.56s2.2.62 2.2 1.56c0 1.02-1.05 1.48-2.2 1.74-1.15.26-2.2.72-2.2 1.74 0 .94.95 1.56 2.2 1.56s2.2-.62 2.2-1.56"
            stroke="#5C2D00"
            strokeWidth="1.95"
            strokeLinecap="round"
          />
        </>
      ) : system === 'claymorphism' ? (
        <>
          {/* Tactile 3D extruded clay coin */}
          <circle cx="12" cy="13.4" r="9.6" fill="#B45309" fillOpacity="0.48" />
          <circle cx="12" cy="11.2" r="9.6" fill={`url(#${ids.body})`} stroke="#FFF7ED" strokeWidth="1.8" />
          <circle cx="12" cy="11.2" r="6.8" fill="#FDE68A" fillOpacity="0.35" stroke="#92400E" strokeOpacity="0.25" strokeWidth="1.3" />
          <ellipse cx="9" cy="6.6" rx="3.4" ry="1.45" transform="rotate(-20 9 6.6)" fill="#FFFFFF" fillOpacity="0.72" />
          <path
            d="M12 6.8v9.1M9.7 9.2c0-.95.98-1.58 2.3-1.58s2.3.63 2.3 1.58c0 1.05-1.1 1.52-2.3 1.78-1.2.26-2.3.72-2.3 1.78 0 .95.98 1.58 2.3 1.58s2.3-.63 2.3-1.58"
            stroke="#78350F"
            strokeWidth="2.15"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <circle cx="12" cy="12.8" r="9.5" fill="#92400E" fillOpacity="0.34" />
          <circle cx="12" cy="11.6" r="9.6" fill={`url(#${ids.body})`} stroke={`url(#${ids.rim})`} strokeWidth={system === 'liquid_glass' ? '1.3' : '1.45'} />
          <circle cx="12" cy="11.6" r="7.1" stroke="#92400E" strokeOpacity="0.28" strokeWidth="1.1" />
          <path d="M5.8 8.4A7.4 7.4 0 0 1 15.6 5.2" stroke={`url(#${ids.spec})`} strokeWidth="1.8" strokeLinecap="round" />
          <ellipse cx="9.2" cy="6.9" rx="3.4" ry="1.35" transform="rotate(-22 9.2 6.9)" fill="#FFFFFF" fillOpacity="0.54" />
          <path
            d="M12 6.9v9.4M9.7 9.4c0-1 .98-1.65 2.3-1.65s2.3.65 2.3 1.65c0 1.1-1.1 1.58-2.3 1.85-1.2.27-2.3.75-2.3 1.85 0 1 .98 1.65 2.3 1.65s2.3-.65 2.3-1.65"
            stroke="#6B3A00"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
        </>
      )}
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
  const { system } = useThemeIconStyle();

  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--gem', className, { animated, system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <defs>
        <linearGradient id={ids.body} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={system === 'futuristic_neon' ? '#E0FFFF' : '#D4FAFF'} />
          <stop offset="0.35" stopColor={system === 'futuristic_neon' ? '#00F5FF' : '#58D1FF'} />
          <stop offset="0.74" stopColor={system === 'futuristic_neon' ? '#3B82F6' : '#3B82F6'} />
          <stop offset="1" stopColor={system === 'futuristic_neon' ? '#D946EF' : '#7C5CFF'} />
        </linearGradient>
        <linearGradient id={ids.accent} x1="6" y1="4" x2="17" y2="11" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.9" />
          <stop offset="1" stopColor="#A5F3FC" stopOpacity="0.32" />
        </linearGradient>
        <linearGradient id={ids.rim} x1="3" y1="4" x2="20" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor={system === 'futuristic_neon' ? '#00F5FF' : '#BAE6FD'} />
        </linearGradient>
      </defs>

      {system === 'fintech_pro' ? (
        <>
          <path
            d="M6.5 4.2h11l3.8 5.2L12 20.5 2.7 9.4l3.8-5.2z"
            fill="#0A192F"
            stroke="#38BDF8"
            strokeWidth="1.6"
            strokeLinejoin="miter"
          />
          <path d="M6.5 4.2h11l-2.4 5.2H8.9L6.5 4.2z" fill="#38BDF8" fillOpacity="0.34" />
          <path d="M2.9 9.4h18.2M6.5 4.2l2.6 5.2L12 20.5l2.9-11.1 2.6-5.2" stroke="#7DD3FC" strokeOpacity="0.72" strokeWidth="1.15" strokeLinejoin="miter" />
        </>
      ) : system === 'aurora_glass' ? (
        <>
          <path d="M6.4 4.8h11.2l4 5.4L12 21.2 2.4 10.2 6.4 4.8z" fill="#8B5CF6" fillOpacity="0.26" />
          <path
            d="M6.4 4h11.2l4 5.4L12 20.4 2.4 9.4 6.4 4z"
            fill={`url(#${ids.body})`}
            stroke="#22D3EE"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <path d="M6.4 4h11.2l-2.4 5.4H8.8L6.4 4z" fill="#E0F2FE" fillOpacity="0.58" />
          <path d="M2.8 9.4h18.4M8.8 9.4L12 20.4l3.2-11" stroke="#A5F3FC" strokeOpacity="0.75" strokeWidth="1.05" strokeLinejoin="round" />
          <circle cx="8.6" cy="6.8" r="1.1" fill="#FFFFFF" fillOpacity="0.92" />
        </>
      ) : system === 'neumorphism' ? (
        <>
          <path d="M6.4 5h11.2l4 5.4L12 21.4 2.4 10.4 6.4 5z" fill="#94A3B8" fillOpacity="0.28" />
          <path
            d="M6.4 4h11.2l4 5.4L12 20.4 2.4 9.4 6.4 4z"
            fill={`url(#${ids.body})`}
            stroke="#FFFFFF"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M6.4 4h11.2l-2.4 5.4H8.8L6.4 4z" fill="#FFFFFF" fillOpacity="0.6" />
          <path d="M2.9 9.4h18.2M8.8 9.4L12 20.4l3.2-11" stroke="#FFFFFF" strokeOpacity="0.68" strokeWidth="1.2" strokeLinejoin="round" />
        </>
      ) : system === 'claymorphism' ? (
        <>
          <path d="M6.4 5.2h11.2l4 5.4L12 21.8 2.4 10.6 6.4 5.2z" fill="#1D4ED8" fillOpacity="0.34" />
          <path
            d="M6.4 4h11.2l4 5.4L12 20.4 2.4 9.4 6.4 4z"
            fill={`url(#${ids.body})`}
            stroke="#FFFFFF"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M6.4 4h11.2l-2.4 5.4H8.8L6.4 4z" fill="#FFFFFF" fillOpacity="0.55" />
          <path d="M2.8 9.4h18.4M8.8 9.4L12 20.4l3.2-11" stroke="#FFFFFF" strokeOpacity="0.55" strokeWidth="1.2" strokeLinejoin="round" />
          <ellipse cx="9" cy="6.7" rx="2.1" ry="0.9" fill="#FFFFFF" fillOpacity="0.88" />
        </>
      ) : (
        <>
          <path d="M6.4 4.8h11.2l4 5.4L12 21.4 2.4 10.2 6.4 4.8z" fill={system === 'futuristic_neon' ? '#00F5FF' : '#1D4ED8'} fillOpacity="0.22" />
          <path
            d="M6.4 4h11.2l4 5.4L12 20.6 2.4 9.4 6.4 4z"
            fill={`url(#${ids.body})`}
            stroke={`url(#${ids.rim})`}
            strokeWidth={system === 'futuristic_neon' ? '1.45' : '1.3'}
            strokeLinejoin={system === 'futuristic_neon' ? 'miter' : 'round'}
          />
          <path d="M6.4 4h11.2l-2.4 5.4H8.8L6.4 4z" fill={`url(#${ids.accent})`} />
          <path
            d="M2.6 9.4h18.8M8.8 9.4L12 20.6l3.2-11.2"
            stroke="#FFFFFF"
            strokeOpacity={system === 'futuristic_neon' ? '0.82' : '0.6'}
            strokeWidth="1.05"
            strokeLinejoin="round"
          />
          <circle cx="8.4" cy="6.9" r="1.15" fill="#FFFFFF" fillOpacity="0.92" />
        </>
      )}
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
  const { system } = useThemeIconStyle();

  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--buddy', className, { animated, system })}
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
      {system === 'fintech_pro' ? (
        <>
          <circle cx="12" cy="12" r="9.5" fill="#0A192F" stroke="#14B8A6" strokeWidth="1.5" />
          <circle cx="12" cy="12" r="7.2" fill="#0F766E" fillOpacity="0.24" stroke="#5EEAD4" strokeOpacity="0.4" strokeWidth="0.9" />
          <path
            d="M12 16c-2.55-1.85-4-3.32-4-5.05a2.32 2.32 0 0 1 4-1.5 2.32 2.32 0 0 1 4 1.5c0 1.73-1.45 3.2-4 5.05z"
            fill="#2DD4BF"
            stroke="#ECFEFF"
            strokeWidth="1.25"
            strokeLinejoin="miter"
          />
        </>
      ) : system === 'aurora_glass' ? (
        <>
          <circle cx="12" cy="12" r="9.6" fill="#0B132B" stroke="#22D3EE" strokeWidth="1.35" />
          <circle cx="12" cy="12" r="7.4" fill={`url(#${ids.body})`} fillOpacity="0.9" stroke="#A78BFA" strokeOpacity="0.55" strokeWidth="1" />
          <path
            d="M12 15.8c-2.55-1.85-4-3.32-4-5.05a2.32 2.32 0 0 1 4-1.5 2.32 2.32 0 0 1 4 1.5c0 1.73-1.45 3.2-4 5.05z"
            fill="#F0FDFA"
            stroke="#0F766E"
            strokeWidth="1.15"
            strokeLinejoin="round"
          />
        </>
      ) : system === 'neumorphism' ? (
        <>
          <circle cx="12" cy="12.6" r="9.5" fill="#94A3B8" fillOpacity="0.3" />
          <circle cx="12" cy="11.6" r="9.5" fill="#E6ECF5" stroke="#FFFFFF" strokeWidth="1.6" />
          <circle cx="12" cy="11.6" r="7.2" fill={`url(#${ids.body})`} />
          <path
            d="M12 15.6c-2.55-1.85-4-3.32-4-5.05a2.32 2.32 0 0 1 4-1.5 2.32 2.32 0 0 1 4 1.5c0 1.73-1.45 3.2-4 5.05z"
            fill="#FFFFFF"
            fillOpacity="0.92"
            stroke="#0F766E"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <circle cx="12" cy={system === 'claymorphism' ? '13.1' : '12.7'} r="9.5" fill="#0F766E" fillOpacity="0.34" />
          <circle cx="12" cy="11.5" r="9.6" fill={`url(#${ids.body})`} stroke={system === 'claymorphism' ? '#FFFFFF' : `url(#${ids.rim})`} strokeWidth={system === 'claymorphism' ? '1.8' : '1.45'} />
          <circle cx="12" cy="11.5" r="6.9" stroke="#CCFBF1" strokeOpacity="0.52" strokeWidth="1.1" strokeDasharray={system === 'futuristic_neon' ? '3 1.5' : '2.2 1.6'} />
          <ellipse cx="9.2" cy="6.9" rx="3.2" ry="1.25" transform="rotate(-22 9.2 6.9)" fill="#FFFFFF" fillOpacity="0.48" />
          <path
            d="M12 15.6c-2.55-1.85-4-3.32-4-5.05a2.32 2.32 0 0 1 4-1.5 2.32 2.32 0 0 1 4 1.5c0 1.73-1.45 3.2-4 5.05z"
            fill="#FFFBEB"
            stroke="#0F766E"
            strokeWidth="1.15"
            strokeLinejoin="round"
          />
        </>
      )}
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
  const { system } = useThemeIconStyle();

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={glassClass('lg-ic--rank', className, { system })}
      aria-label={def.n}
    >
      <title>{def.n}</title>
      <defs>
        <linearGradient id={ids.body} x1="6" y1="3" x2="26" y2="29" gradientUnits="userSpaceOnUse">
          <stop
            offset="0"
            stopColor={color}
            stopOpacity={system === 'fintech_pro' ? '0.28' : system === 'neumorphism' ? '0.26' : '0.38'}
          />
          <stop
            offset="0.55"
            stopColor={
              system === 'fintech_pro'
                ? '#0A192F'
                : system === 'aurora_glass'
                  ? '#1E1B4B'
                  : system === 'neumorphism'
                    ? '#E6ECF5'
                    : '#1E2448'
            }
            stopOpacity="0.94"
          />
          <stop
            offset="1"
            stopColor={
              system === 'fintech_pro'
                ? '#0F172A'
                : system === 'aurora_glass'
                  ? '#09112A'
                  : system === 'neumorphism'
                    ? '#CBD5E1'
                    : '#0B0F26'
            }
            stopOpacity="0.96"
          />
        </linearGradient>
        <linearGradient id={ids.rim} x1="6" y1="3" x2="26" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={system === 'aurora_glass' ? '#22D3EE' : '#FFFFFF'} stopOpacity="0.9" />
          <stop offset="0.45" stopColor={color} />
          <stop offset="1" stopColor={system === 'aurora_glass' ? '#A78BFA' : color} stopOpacity="0.78" />
        </linearGradient>
        <linearGradient id={ids.spec} x1="6" y1="4" x2="21" y2="16" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.45" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d={
          system === 'futuristic_neon' || system === 'fintech_pro'
            ? 'M16 2.6L27 6.8v9.8l-11 12.6L5 16.6V6.8L16 2.6z'
            : 'M16 2.6L26.8 7.5v8.2c0 6.4-4.6 11.6-10.8 13.7C9.8 27.3 5.2 22.1 5.2 15.7V7.5L16 2.6z'
        }
        fill={`url(#${ids.body})`}
        stroke={system === 'fintech_pro' ? color : `url(#${ids.rim})`}
        strokeWidth={system === 'claymorphism' || system === 'neumorphism' ? '2.35' : '2'}
        strokeLinejoin={system === 'futuristic_neon' || system === 'fintech_pro' ? 'miter' : 'round'}
      />
      {system !== 'fintech_pro' && (
        <path
          d="M16 4.4L7.1 8.5v6.6c0 1.4.2 2.7.6 3.9C11.2 14.3 15.6 11 24.4 9.5l.5-1L16 4.4z"
          fill={`url(#${ids.spec})`}
        />
      )}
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
  const { system } = useThemeIconStyle();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--spinner li-spin', className, { system })}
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
      {system === 'futuristic_neon' ? (
        <>
          <polygon points="12,2.8 21.2,12 12,21.2 2.8,12" stroke={color} strokeOpacity="0.22" strokeWidth="2" />
          <path d="M12 2.8L21.2 12l-3.4 3.4" stroke={`url(#${ids.rim})`} strokeWidth="2.4" strokeLinecap="square" />
        </>
      ) : system === 'fintech_pro' ? (
        <>
          <circle cx="12" cy="12" r="9" stroke={color} strokeOpacity="0.16" strokeWidth="2" strokeDasharray="3 3" />
          <path d="M12 3a9 9 0 0 1 8.8 7.2" stroke="#0891B2" strokeWidth="2.4" strokeLinecap="square" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="9" stroke={color} strokeOpacity="0.18" strokeWidth={system === 'claymorphism' || system === 'neumorphism' ? '3' : '2.3'} />
          <path
            d="M12 3a9 9 0 0 1 8.65 6.45"
            stroke={system === 'aurora_glass' ? '#22D3EE' : `url(#${ids.rim})`}
            strokeWidth={system === 'claymorphism' || system === 'neumorphism' ? '3.1' : '2.5'}
            strokeLinecap="round"
          />
          <circle cx="12" cy="3" r="1.45" fill={system === 'aurora_glass' ? '#A78BFA' : color} />
        </>
      )}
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
  const { system, strokeWidth } = useThemeIconStyle(1.7);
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
            className={glassClass('lg-ic--star', undefined, { system })}
          >
            <path
              d="M12 2.8l2.65 5.48 6.03.88-4.36 4.24 1.03 6.01L12 16.58l-5.35 2.83 1.03-6.01L3.32 9.16l6.03-.88L12 2.8z"
              fill={isOn ? color : emptyColor}
              fillOpacity={isOn ? (system === 'fintech_pro' ? 0.88 : 0.92) : 0.14}
              stroke={isOn ? color : emptyColor}
              strokeOpacity={isOn ? 1 : 0.36}
              strokeWidth={strokeWidth}
              strokeLinejoin={system === 'futuristic_neon' || system === 'fintech_pro' ? 'miter' : 'round'}
            />
            {isOn && system !== 'fintech_pro' && (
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

/* ---------------- Core Navigation & Chrome Theme-Transformed Icons ---------------- */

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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--home', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={active ? t.fillOpacity + 0.08 : t.fillOpacity} />
      {t.system === 'futuristic_neon' ? (
        <>
          <path d="M3.5 11.2L12 3.8l8.5 7.4v8.8H3.5v-8.8z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin="miter" />
          <path d="M9.5 20v-5.5h5V20M2.5 5.5V2.5h3M18.5 2.5h3v3" stroke={color} strokeWidth={t.strokeWidth * 0.85} />
        </>
      ) : t.system === 'claymorphism' ? (
        <>
          <path d="M4.2 11.5L12 4.8l7.8 6.7v8.2a2.4 2.4 0 0 1-2.4 2.4H6.6a2.4 2.4 0 0 1-2.4-2.4v-8.2z" fill={color} fillOpacity="0.22" />
          <path d="M4.2 10.2L12 3.6l7.8 6.6v8.2a2.4 2.4 0 0 1-2.4 2.4H6.6a2.4 2.4 0 0 1-2.4-2.4v-8.2z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin="round" />
          <rect x="9.6" y="13.2" width="4.8" height="7.6" rx="2.1" fill="#ffffff" fillOpacity="0.45" stroke={color} strokeWidth={t.strokeWidth * 0.82} />
        </>
      ) : (
        <>
          <path
            d="M4.2 10.6L12 4l7.8 6.6v8.2a2 2 0 0 1-2 2H6.2a2 2 0 0 1-2-2v-8.2z"
            fill={`url(#${ids.body})`}
            stroke={color}
            strokeWidth={t.strokeWidth}
            strokeLinejoin={t.linejoin}
          />
          <path d="M9.5 20.8v-6.2a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5v6.2" stroke={color} strokeWidth={t.strokeWidth * 0.92} strokeLinecap={t.linecap} />
          {t.system !== 'fintech_pro' && (
            <path d="M5.6 10.2L12 4.9l3.2 2.7" stroke={`url(#${ids.spec})`} strokeWidth="1.25" strokeLinecap="round" />
          )}
        </>
      )}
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--building', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={active ? t.fillOpacity + 0.08 : t.fillOpacity} />
      <rect
        x="6"
        y="3.2"
        width="12"
        height="17.6"
        rx={t.system === 'futuristic_neon' ? '0.6' : t.system === 'claymorphism' ? '3.2' : '2'}
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
      />
      <path d="M6 10.5H4a1.5 1.5 0 0 0-1.5 1.5v7.3A1.5 1.5 0 0 0 4 20.8h2M18 8.5h2A1.5 1.5 0 0 1 21.5 10v9.3a1.5 1.5 0 0 1-1.5 1.5h-2" stroke={color} strokeWidth={t.strokeWidth * 0.92} strokeLinecap={t.linecap} />
      <path d="M9.6 7.4h1.4M13 7.4h1.4M9.6 11.2h1.4M13 11.2h1.4M9.6 15h1.4M13 15h1.4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      {t.system === 'liquid_glass' && <path d="M7.5 4.7h6" stroke={`url(#${ids.spec})`} strokeWidth="1.2" strokeLinecap="round" />}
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--trend', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      {t.system !== 'fintech_pro' ? (
        <path d="M3 17.5l6.2-6.2 4 4L21 7.2V19a1.5 1.5 0 0 1-1.5 1.5H4.5A1.5 1.5 0 0 1 3 19v-1.5z" fill={`url(#${ids.body})`} />
      ) : (
        <path d="M4 19.5h16M3 17.5l6.2-6.2 4 4L21 7.2" stroke={color} strokeOpacity="0.24" strokeWidth="1.2" />
      )}
      <path d="M3 17l6.2-6.2 4 4L21 7" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
      <path d="M15.8 7H21v5.2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--sliders', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity + 0.04} />
      <path d="M4 6.5h16M4 12h16M4 17.5h16" stroke={color} strokeOpacity="0.65" strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      {t.system === 'futuristic_neon' ? (
        <>
          <rect x="6.7" y="4.2" width="4.6" height="4.6" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
          <rect x="13.2" y="9.7" width="4.6" height="4.6" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
          <rect x="8.2" y="15.2" width="4.6" height="4.6" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
        </>
      ) : (
        <>
          <circle cx="9" cy="6.5" r="2.3" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
          <circle cx="15.5" cy="12" r="2.3" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
          <circle cx="10.5" cy="17.5" r="2.3" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
        </>
      )}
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--trophy', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity + 0.04} />
      <path
        d={t.system === 'futuristic_neon' ? 'M6.5 4h11l-1.6 9.5L12 15.6l-3.9-2.1L6.5 4z' : 'M7 4.2h10v5.6a5 5 0 0 1-10 0V4.2z'}
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      <path d="M7 5.8H4.6a1.4 1.4 0 0 0-1.4 1.4v1.4a3 3 0 0 0 3 3H7M17 5.8h2.4a1.4 1.4 0 0 1 1.4 1.4v1.4a3 3 0 0 1-3 3H17" stroke={color} strokeWidth={t.strokeWidth * 0.92} strokeLinecap={t.linecap} />
      <path d="M12 14.8v4.4M8.5 19.6h7" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      {t.system === 'liquid_glass' && <path d="M8.8 6h4.2" stroke={`url(#${ids.spec})`} strokeWidth="1.25" strokeLinecap="round" />}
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--sparkles', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity + 0.06} />
      <path
        d="M11 3.5l1.65 4.65L17.3 9.8l-4.65 1.65L11 16.1l-1.65-4.65L4.7 9.8l4.65-1.65L11 3.5z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      <path
        d="M18.2 14.2l.85 2.15 2.15.85-2.15.85-.85 2.15-.85-2.15-2.15-.85 2.15-.85.85-2.15z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth * 0.85}
        strokeLinejoin={t.linejoin}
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
  const t = useThemeIconStyle(strokeWidth);
  const rMain = t.system === 'futuristic_neon' ? '0.6' : t.system === 'claymorphism' ? '3' : '2';
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--gift', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity + 0.02} />
      <rect x="4" y="11.5" width="16" height="9" rx={rMain} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <rect x="3" y="8" width="18" height="3.8" rx={t.system === 'futuristic_neon' ? '0.5' : '1.4'} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M12 8v12.5" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <path d="M12 8H8.6a2.1 2.1 0 1 1 0-4.2C10.9 3.8 12 8 12 8zM12 8h3.4a2.1 2.1 0 1 0 0-4.2C13.1 3.8 12 8 12 8z" stroke={color} strokeWidth={t.strokeWidth * 0.92} strokeLinejoin={t.linejoin} />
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--award', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity + 0.04} />
      {t.system === 'futuristic_neon' ? (
        <polygon points="12,3 17.5,6.2 17.5,12.2 12,15.4 6.5,12.2 6.5,6.2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      ) : (
        <circle cx="12" cy="9.2" r="6" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      )}
      <path d="M9 14.6l-1.2 6.6 4.2-2.2 4.2 2.2-1.2-6.6" stroke={color} strokeWidth={t.strokeWidth * 0.94} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--tv', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="2.8" y="6.2" width="18.4" height="13.8" rx={t.system === 'futuristic_neon' ? '0.8' : t.system === 'claymorphism' ? '4.2' : '3'} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M8.5 3.4L12 6.2l3.5-2.8" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
      <path d="M10.2 10.6l4.4 2.5-4.4 2.5v-5z" fill={color} fillOpacity="0.72" stroke={color} strokeWidth="1.2" strokeLinejoin={t.linejoin} />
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--gem-outline', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity + 0.05} />
      <path d="M6.5 4.2h11l3.8 5.2L12 20.5 2.7 9.4l3.8-5.2z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M2.9 9.4h18.2M6.5 4.2l2.6 5.2L12 20.5l2.9-11.1 2.6-5.2" stroke={color} strokeOpacity="0.58" strokeWidth={t.strokeWidth * 0.72} strokeLinejoin={t.linejoin} />
      {t.system !== 'fintech_pro' && <path d="M7.6 5.8h4.2" stroke={`url(#${ids.spec})`} strokeWidth="1.2" strokeLinecap="round" />}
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--megaphone', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M3.5 11.4c0-1.2.95-2.2 2.15-2.2h3.4l8.8-4.4a1 1 0 0 1 1.45.9v12.6a1 1 0 0 1-1.45.9l-8.8-4.4H5.65c-1.2 0-2.15-1-2.15-2.2v-1.2z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      <path d="M6.8 14.8l1.6 4.7a1 1 0 0 0 .95.68h1.15a.8.8 0 0 0 .75-1.08l-1.35-4.3" stroke={color} strokeWidth={t.strokeWidth * 0.92} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--crown', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity + 0.06} />
      <path
        d="M3.4 8.2l4.4 4.1L12 5.4l4.2 6.9 4.4-4.1-1.7 9.6a1.4 1.4 0 0 1-1.38 1.15H6.48A1.4 1.4 0 0 1 5.1 17.8L3.4 8.2z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--bell', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M6.2 10.4a5.8 5.8 0 0 1 11.6 0c0 4.5 1.8 6.1 2.2 6.6H4c.4-.5 2.2-2.1 2.2-6.6z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      <path d="M10.2 19.6a2 2 0 0 0 3.6 0" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      {t.system !== 'fintech_pro' && <path d="M8.5 7.4a4.2 4.2 0 0 1 3.5-1.9" stroke={`url(#${ids.spec})`} strokeWidth="1.2" strokeLinecap="round" />}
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--bell-off', className, { system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity * 0.7} />
      <path
        d="M8.4 6.2A5.8 5.8 0 0 1 17.8 10.4c0 2.5.6 4.2 1.2 5.2M6.2 10.8c0 4-1.7 5.6-2.2 6.2h11.8M10.2 19.6a2 2 0 0 0 3.6 0"
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinecap={t.linecap}
        strokeLinejoin={t.linejoin}
      />
      <path d="M3.5 3.5l17 17" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--settings', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      {t.system === 'futuristic_neon' ? (
        <>
          <polygon points="12,2.4 20.4,7.2 20.4,16.8 12,21.6 3.6,16.8 3.6,7.2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
          <polygon points="12,8.4 15.1,10.2 15.1,13.8 12,15.6 8.9,13.8 8.9,10.2" stroke={color} strokeWidth={t.strokeWidth} />
        </>
      ) : (
        <>
          <path
            d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
            fill={`url(#${ids.body})`}
            stroke={color}
            strokeWidth={t.strokeWidth}
            strokeLinejoin={t.linejoin}
          />
          <circle cx="12" cy="12" r="3" stroke={color} strokeWidth={t.strokeWidth} />
        </>
      )}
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--lock', className, { system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="4.5" y="10.5" width="15" height="10.2" rx={t.system === 'futuristic_neon' ? '0.6' : t.system === 'claymorphism' ? '3.5' : '2.6'} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M8 10.5V7.6a4 4 0 0 1 8 0v2.9" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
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
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--plus', className, { system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
      onClick={onClick}
    >
      {title ? <title>{title}</title> : null}
      <path d="M12 5v14M5 12h14" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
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
  const t = useThemeIconStyle();
  return (
    <svg
      width={s}
      height={s}
      viewBox="0 0 24 24"
      fill="none"
      className={glassClass('lg-ic--more', className, { system: t.system })}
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
