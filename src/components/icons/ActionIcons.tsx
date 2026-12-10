import React, { memo } from 'react';
import {
  GlassAdaptiveDefs,
  glassClass,
  resolveIconSize,
  useGlassIds,
  useThemeIconStyle,
  type GlassIconProps,
} from './LiquidGlassPrimitives';

export const Hammer: React.FC<GlassIconProps> = memo(({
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
      className={glassClass('lg-ic--hammer', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M14.8 4.4l4.8 4.8-2.2 2.2-4.8-4.8 2.2-2.2z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M12.2 7l-7.9 7.9a1.8 1.8 0 0 0 2.55 2.55l7.9-7.9" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
      <path d="M10.8 4.8l1.6-1.6a1.5 1.5 0 0 1 2.12 0l.3.3" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const FlaskConical: React.FC<GlassIconProps> = memo(({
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
      className={glassClass('lg-ic--flask', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M9 3.6h6M10 3.6v5.2l-5.2 8.7A2.1 2.1 0 0 0 6.6 20.6h10.8a2.1 2.1 0 0 0 1.8-3.1L14 8.8V3.6"
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinecap={t.linecap}
        strokeLinejoin={t.linejoin}
      />
      <path d="M6.4 15.2h11.2l1.6 2.6a1.7 1.7 0 0 1-1.45 2.6H6.25a1.7 1.7 0 0 1-1.45-2.6l1.6-2.6z" fill={`url(#${ids.body})`} />
      <circle cx="10.2" cy="17.2" r="0.9" fill={color} fillOpacity="0.8" />
      <circle cx="13.8" cy="18.1" r="0.7" fill={color} fillOpacity="0.65" />
    </svg>
  );
});

export const Landmark: React.FC<GlassIconProps> = memo(({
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
      className={glassClass('lg-ic--landmark', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M3.2 9.5L12 4l8.8 5.5H3.2z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M6 10.5v7M10 10.5v7M14 10.5v7M18 10.5v7M3.2 20h17.6" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const ShieldCheck: React.FC<GlassIconProps> = memo(({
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
      className={glassClass('lg-ic--shield-check', className, { active, animated, system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M12 2.8l7.5 3.1v5.6c0 4.7-3.2 8.7-7.5 10-4.3-1.3-7.5-5.3-7.5-10V5.9L12 2.8z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      <path d="M9.1 12.1l2.1 2.1 4-4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Shield: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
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
      className={glassClass('lg-ic--shield', className, { system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M12 2.8l7.5 3.1v5.6c0 4.7-3.2 8.7-7.5 10-4.3-1.3-7.5-5.3-7.5-10V5.9L12 2.8z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      <path d="M7.4 7.3L12 5.4l3 1.2" stroke={`url(#${ids.spec})`} strokeWidth="1.2" strokeLinecap={t.linecap} />
    </svg>
  );
});

export const ShieldAlert: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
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
      className={glassClass('lg-ic--shield-alert', className, { system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M12 2.8l7.5 3.1v5.6c0 4.7-3.2 8.7-7.5 10-4.3-1.3-7.5-5.3-7.5-10V5.9L12 2.8z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      <path d="M12 8.2v4.6" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <circle cx="12" cy="15.8" r="1.05" fill={color} />
    </svg>
  );
});

export const CheckCircle2: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  title,
  'aria-label': ariaLabel,
  'aria-hidden': ariaHidden,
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
      className={glassClass('lg-ic--check-circle', className, { system: t.system })}
      style={style}
      aria-label={ariaLabel}
      aria-hidden={ariaLabel ? ariaHidden : ariaHidden ?? true}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      {t.system === 'futuristic_neon' ? (
        <polygon points="8,3 16,3 21,8 21,16 16,21 8,21 3,16 3,8" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      ) : (
        <circle cx="12" cy="12" r="9.2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      )}
      <path d="M8.6 12.2l2.3 2.3 4.7-4.7" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Check: React.FC<GlassIconProps> = memo(({
  size = 16,
  color = 'currentColor',
  strokeWidth = 2.2,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 16);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--check', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <path d="M5.5 12.5l4.2 4.2L18.8 7.6" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const CheckCheck: React.FC<GlassIconProps> = memo(({
  size = 16,
  color = 'currentColor',
  strokeWidth = 2,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 16);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--checkcheck', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <path d="M3 13l4.2 4.2L16.5 7.9" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
      <path d="M10.5 16.5l1.2 1.2L21 8.4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Clock: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  animated,
  title,
  'aria-hidden': ariaHidden = true,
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
      className={glassClass('lg-ic--clock', className, { animated, system: t.system })}
      style={style}
      aria-hidden={ariaHidden}
    >
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      {t.system === 'futuristic_neon' ? (
        <polygon points="8,3 16,3 21,8 21,16 16,21 8,21 3,16 3,8" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      ) : (
        <circle cx="12" cy="12" r="9.2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      )}
      <path d="M12 7.2V12l3.3 2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Flame: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  animated,
  title,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--flame', className, { animated, system: t.system })} style={style} aria-hidden={ariaHidden}>
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M12.2 3c.6 3.2 4.3 4.8 4.8 9.2a5.2 5.2 0 1 1-10.4 0c0-2.5 1.3-4.6 3.1-6.1.3 1.4 1.2 2.2 2.1 2.4-.5-1.9-.3-3.7.4-5.5z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
    </svg>
  );
});

export const Zap: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  animated,
  title,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--zap', className, { animated, system: t.system })} style={style} aria-hidden={ariaHidden}>
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M13.4 2.8L4.8 13.4h6.3l-1 7.8 9.1-11h-6.4l.6-7.4z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
    </svg>
  );
});

export const Coins: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  title,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--coins', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      {title ? <title>{title}</title> : null}
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="8.8" cy="8.8" r="5.5" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M16.5 9.8a5.5 5.5 0 1 1-6.9 6.9" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <path d="M8.8 6.5v4.6M15.2 13.8v2.6" stroke={color} strokeWidth={t.strokeWidth * 0.85} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Banknote: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  const rx = t.system === 'futuristic_neon' ? 1 : t.system === 'claymorphism' ? 4 : 2.4;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--banknote', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="2.8" y="6" width="18.4" height="12" rx={rx} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <circle cx="12" cy="12" r="2.5" stroke={color} strokeWidth={t.strokeWidth * 0.9} />
      <path d="M6.2 12h.5M17.3 12h.5" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Wallet: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  const rx = t.system === 'futuristic_neon' ? 1 : t.system === 'claymorphism' ? 4.2 : 2.8;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--wallet', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="3.2" y="6" width="17.6" height="13.5" rx={rx} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M16.2 10.6h4.6v4.4h-4.6a2.2 2.2 0 0 1 0-4.4z" stroke={color} strokeWidth={t.strokeWidth * 0.9} />
      <circle cx="16.8" cy="12.8" r="0.9" fill={color} />
    </svg>
  );
});

export const Play: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  fill,
  strokeWidth = 1.95,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--play', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={Math.max(0.28, t.fillOpacity)} />
      <path
        d="M7 5.2l11.5 6.8L7 18.8V5.2z"
        fill={fill === 'currentColor' ? color : `url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
    </svg>
  );
});

export const RefreshCw: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 2,
  className,
  style,
  animated,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--refresh', className, { animated, system: t.system })} style={style} aria-hidden={ariaHidden}>
      <path d="M20.2 5.2v4.6h-4.6M3.8 18.8v-4.6h4.6" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
      <path d="M5.3 9.2A7.5 7.5 0 0 1 18.6 7.4L20.2 9.8M18.7 14.8a7.5 7.5 0 0 1-13.3 1.8L3.8 14.2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Download: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 2,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--download', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M4 15.5v2.4A2.1 2.1 0 0 0 6.1 20h11.8a2.1 2.1 0 0 0 2.1-2.1v-2.4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <path d="M12 4.2v10.5M8 11.2l4 4 4-4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const ExternalLink: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 2,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--ext', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <path d="M14.5 4.2H19.8v5.3M10.4 13.6L19.8 4.2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
      <path d="M18.2 13.8v4a2.1 2.1 0 0 1-2.1 2.1H6.2a2.1 2.1 0 0 1-2.1-2.1V7.9a2.1 2.1 0 0 1 2.1-2.1h4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const WifiOff: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 2,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--wifioff', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <path d="M3.2 3.2l17.6 17.6M8.7 8.7a9 9 0 0 1 11.8 2.2M4.5 11.5a11.5 11.5 0 0 1 3-2.4M8.5 15a5.5 5.5 0 0 1 7 0" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <circle cx="12" cy="18.6" r="1.2" fill={color} />
    </svg>
  );
});

export const AlertTriangle: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--alert', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M10.4 4.3L3.1 17a1.85 1.85 0 0 0 1.6 2.8h14.6a1.85 1.85 0 0 0 1.6-2.8L13.6 4.3a1.85 1.85 0 0 0-3.2 0z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      <path d="M12 9.4v4.2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <circle cx="12" cy="16.4" r="1.05" fill={color} />
    </svg>
  );
});

export const Copy: React.FC<GlassIconProps> = memo(({
  size = 16,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 16);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  const rx = t.system === 'futuristic_neon' ? 1 : 2.2;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--copy', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="8.5" y="8.5" width="11.5" height="11.5" rx={rx} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M15.5 8.5V6.2A2.2 2.2 0 0 0 13.3 4H6.2A2.2 2.2 0 0 0 4 6.2v7.1a2.2 2.2 0 0 0 2.2 2.2h2.3" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Trash2: React.FC<GlassIconProps> = memo(({
  size = 16,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 16);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--trash', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M4.5 6.8h15M9.2 6.8V4.6a1.4 1.4 0 0 1 1.4-1.4h2.8a1.4 1.4 0 0 1 1.4 1.4v2.2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <path d="M6.4 6.8l.9 11.8A2 2 0 0 0 9.3 20.5h5.4a2 2 0 0 0 2-1.9l.9-11.8H6.4z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M10.2 10.6v6M13.8 10.6v6" stroke={color} strokeWidth={t.strokeWidth * 0.9} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Info: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--info', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      {t.system === 'futuristic_neon' ? (
        <polygon points="8,3 16,3 21,8 21,16 16,21 8,21 3,16 3,8" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      ) : (
        <circle cx="12" cy="12" r="9.2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      )}
      <path d="M12 11.4v5" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <circle cx="12" cy="8.2" r="1.05" fill={color} />
    </svg>
  );
});

export const HelpCircle: React.FC<GlassIconProps> = memo(({
  size = 18,
  color = 'currentColor',
  strokeWidth = 1.95,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--help', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      {t.system === 'futuristic_neon' ? (
        <polygon points="8,3 16,3 21,8 21,16 16,21 8,21 3,16 3,8" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      ) : (
        <circle cx="12" cy="12" r="9.2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      )}
      <path d="M9.5 9.3a2.6 2.6 0 0 1 5.1.8c0 1.7-2.6 2.2-2.6 3.7" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <circle cx="12" cy="16.8" r="1.05" fill={color} />
    </svg>
  );
});

export const Search: React.FC<GlassIconProps> = memo(({
  size = 16,
  color = 'currentColor',
  strokeWidth = 2,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 16);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--search', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="10.8" cy="10.8" r="6.8" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M15.8 15.8L20.4 20.4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const X: React.FC<GlassIconProps> = memo(({
  size = 16,
  color = 'currentColor',
  strokeWidth = 2.1,
  className,
  style,
  'aria-hidden': ariaHidden = true,
}) => {
  const s = resolveIconSize(size, 16);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--close', className, { system: t.system })} style={style} aria-hidden={ariaHidden}>
      <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const ChevronDown: React.FC<GlassIconProps> = memo(({ size = 16, color = 'currentColor', strokeWidth = 2.1, className, style }) => {
  const s = resolveIconSize(size, 16);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--chev', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M6.5 9.5l5.5 5.5 5.5-5.5" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const ChevronUp: React.FC<GlassIconProps> = memo(({ size = 16, color = 'currentColor', strokeWidth = 2.1, className, style }) => {
  const s = resolveIconSize(size, 16);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--chev', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M6.5 14.5L12 9l5.5 5.5" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const ChevronLeft: React.FC<GlassIconProps> = memo(({ size = 16, color = 'currentColor', strokeWidth = 2.1, className, style }) => {
  const s = resolveIconSize(size, 16);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--chev', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M14.5 6.5L9 12l5.5 5.5" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const ChevronRight: React.FC<GlassIconProps> = memo(({ size = 16, color = 'currentColor', strokeWidth = 2.1, className, style }) => {
  const s = resolveIconSize(size, 16);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--chev', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M9.5 6.5L15 12l-5.5 5.5" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const ArrowLeft: React.FC<GlassIconProps> = memo(({ size = 16, color = 'currentColor', strokeWidth = 2.1, className, style }) => {
  const s = resolveIconSize(size, 16);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--arrow', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M19 12H5.5M10.8 6.8L5.5 12l5.3 5.2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const ArrowRight: React.FC<GlassIconProps> = memo(({ size = 16, color = 'currentColor', strokeWidth = 2.1, className, style }) => {
  const s = resolveIconSize(size, 16);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--arrow', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M5 12h13.5M13.2 6.8L18.5 12l-5.3 5.2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});
