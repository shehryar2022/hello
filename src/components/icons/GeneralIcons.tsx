import React, { memo } from 'react';
import {
  Anchor as LucideAnchor,
  Atom as LucideAtom,
  BatteryCharging as LucideBatteryCharging,
  Bird as LucideBird,
  Bot as LucideBot,
  Brain as LucideBrain,
  Bus as LucideBus,
  Database as LucideDatabase,
  Dog as LucideDog,
  Dna as LucideDna,
  Droplets as LucideDroplets,
  Feather as LucideFeather,
  Fish as LucideFish,
  Fuel as LucideFuel,
  GraduationCap as LucideGraduationCap,
  HeartHandshake as LucideHeartHandshake,
  Hospital as LucideHospital,
  KeyRound as LucideKeyRound,
  Leaf as LucideLeaf,
  Orbit as LucideOrbit,
  Plane as LucidePlane,
  PlaneTakeoff as LucidePlaneTakeoff,
  Rabbit as LucideRabbit,
  Radio as LucideRadio,
  Scale as LucideScale,
  School as LucideSchool,
  Ship as LucideShip,
  ShoppingBag as LucideShoppingBag,
  ShoppingCart as LucideShoppingCart,
  Siren as LucideSiren,
  Snowflake as LucideSnowflake,
  Sprout as LucideSprout,
  Stethoscope as LucideStethoscope,
  Store as LucideStore,
  TrainFront as LucideTrainFront,
  Trees as LucideTrees,
  Truck as LucideTruck,
  Turtle as LucideTurtle,
  Warehouse as LucideWarehouse,
  Wind as LucideWind,
} from 'lucide-react';
import {
  GlassAdaptiveDefs,
  glassClass,
  resolveIconSize,
  useGlassIds,
  useThemeIconStyle,
  withLiquidGlass,
  type GlassIconProps,
} from './LiquidGlassPrimitives';

/* ---------------- Bespoke Multi-Layer Theme-Adaptive Icons ---------------- */

export const BarChart3: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  const rx = t.system === 'futuristic_neon' ? 0.5 : t.system === 'claymorphism' ? 1.8 : 1.2;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--chart', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="4" y="12.5" width="3.8" height="7" rx={rx} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <rect x="10.1" y="5" width="3.8" height="14.5" rx={rx} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <rect x="16.2" y="8.8" width="3.8" height="10.7" rx={rx} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
    </svg>
  );
});

export const PieChart: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--pie', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M21 12A9 9 0 1 1 12 3v9h9z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M15.2 3.6A8.8 8.8 0 0 1 20.4 8.8h-5.2V3.6z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Activity: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--activity', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M3 12h3.5l2.4-6.5 4.2 13 2.7-6.5H21" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Star: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', fill, strokeWidth = 1.9, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--star', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={fill && fill !== 'none' ? fill : color} fillOpacity={fill && fill !== 'none' ? 0.72 : t.fillOpacity} />
      <path
        d="M12 2.8l2.7 5.5 6.05.88-4.38 4.26 1.03 6.02L12 16.6l-5.4 2.86 1.03-6.02-4.38-4.26 6.05-.88L12 2.8z"
        fill={fill && fill !== 'none' ? fill : `url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      {t.system !== 'minimal_modern' && <path d="M12 4.6l1.7 3.6-3.7.55L12 4.6z" fill="#FFFFFF" fillOpacity="0.4" />}
    </svg>
  );
});

export const Heart: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', fill, strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--heart', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M12 20.2C6.4 16.1 3.4 12.8 3.4 8.9A4.6 4.6 0 0 1 12 6.2a4.6 4.6 0 0 1 8.6 2.7c0 3.9-3 7.2-8.6 11.3z"
        fill={fill && fill !== 'none' ? fill : `url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
    </svg>
  );
});

export const HeartPulse: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--heart-pulse', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M19.5 12.6C20.2 11.4 20.6 10.2 20.6 8.9a4.6 4.6 0 0 0-8.6-2.7A4.6 4.6 0 0 0 3.4 8.9c0 3.9 3 7.2 8.6 11.3 2.4-1.8 4.4-3.5 5.9-5.2"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinecap={t.linecap}
        strokeLinejoin={t.linejoin}
      />
      <path d="M6.8 12h2.4l1.5-3.2 2.2 5.6 1.4-2.4h2.5" stroke={color} strokeWidth={t.strokeWidth * 0.9} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Users: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--users', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="9.2" cy="8.2" r="3.4" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M3.4 19.6a5.8 5.8 0 0 1 11.6 0" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <circle cx="16.8" cy="9" r="2.6" stroke={color} strokeWidth={t.strokeWidth * 0.9} />
      <path d="M16.5 14.5a4.4 4.4 0 0 1 4.2 4.8" stroke={color} strokeWidth={t.strokeWidth * 0.9} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const User: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--user', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="12" cy="8.2" r="3.6" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M5 19.8a7 7 0 0 1 14 0" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const UserPlus: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--user-plus', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="9.6" cy="8.2" r="3.5" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M3.6 19.6a6 6 0 0 1 12 0" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <path d="M19 8.5v5M16.5 11h5" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const UserCheck: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--user-check', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="9.6" cy="8.2" r="3.5" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M3.6 19.6a6 6 0 0 1 12 0" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <path d="M16.4 11.4l1.8 1.8 3.3-3.4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const UserX: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--user-x', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="9.6" cy="8.2" r="3.5" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M3.6 19.6a6 6 0 0 1 12 0" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <path d="M17 9.2l3.8 3.8M20.8 9.2L17 13" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Mail: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  const rx = t.system === 'futuristic_neon' ? 1 : t.system === 'claymorphism' ? 4 : 2.6;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--mail', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="3" y="5.2" width="18" height="13.6" rx={rx} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M4.2 6.8L12 12.6l7.8-5.8" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const MessageSquare: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--msg', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M20.5 14.4a2.2 2.2 0 0 1-2.2 2.2H7.6L3.5 20.5V6.2A2.2 2.2 0 0 1 5.7 4h12.6a2.2 2.2 0 0 1 2.2 2.2v8.2z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      <path d="M8 9.6h8M8 12.8h5" stroke={color} strokeOpacity="0.72" strokeWidth={t.strokeWidth * 0.85} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Globe: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.9, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--globe', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="12" cy="12" r="9.2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <ellipse cx="12" cy="12" rx="4.2" ry="9.2" stroke={color} strokeWidth={t.strokeWidth * 0.82} />
      <path d="M3.2 12h17.6M4.8 7.5h14.4M4.8 16.5h14.4" stroke={color} strokeOpacity="0.68" strokeWidth={t.strokeWidth * 0.78} />
    </svg>
  );
});

export const Rocket: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--rocket', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M5.5 14.5c1.5-5 5.4-9.2 12-10.5 1.1-.2 2 .7 1.8 1.8-1.3 6.6-5.5 10.5-10.5 12l-3.3-3.3z"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      <circle cx="14.2" cy="9.8" r="1.6" stroke={color} strokeWidth={t.strokeWidth * 0.9} />
      <path d="M8.5 10.5L4.5 11.4l1.9 2.4M13.5 15.5l-.9 4-2.4-1.9" stroke={color} strokeWidth={t.strokeWidth * 0.9} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Compass: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--compass', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="12" cy="12" r="9.2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3 5.3-2.3z" fill={color} fillOpacity="0.32" stroke={color} strokeWidth={t.strokeWidth * 0.9} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Camera: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--camera', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M4 8.5a2 2 0 0 1 2-2h2l1.4-2h5.2l1.4 2h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-9z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <circle cx="12" cy="13" r="3.2" stroke={color} strokeWidth={t.strokeWidth} />
    </svg>
  );
});

export const Upload: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 2, className, style }) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--upload', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M4 15.5v2.4A2.1 2.1 0 0 0 6.1 20h11.8a2.1 2.1 0 0 0 2.1-2.1v-2.4M12 15.2V4.6M8.2 8.4L12 4.6l3.8 3.8" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Eye: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--eye', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M2.6 12S6.2 5.8 12 5.8 21.4 12 21.4 12s-3.6 6.2-9.4 6.2S2.6 12 2.6 12z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <circle cx="12" cy="12" r="2.7" stroke={color} strokeWidth={t.strokeWidth} />
    </svg>
  );
});

export const Sun: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--sun', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="12" cy="12" r="4.2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Moon: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--moon', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M19.8 14.5A8 8 0 0 1 9.5 4.2a8.2 8.2 0 1 0 10.3 10.3z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Sunset: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--sunset', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M7.5 16a4.5 4.5 0 0 1 9 0" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <path d="M3.5 16h17M6 19.5h12M12 4.5v3M6.2 8.2l1.6 1.6M17.8 8.2l-1.6 1.6" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Cloud: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--cloud', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M17.5 18.5H7.2a4.4 4.4 0 0 1-.4-8.8 5.6 5.6 0 0 1 10.7-1.4A3.8 3.8 0 0 1 17.5 18.5z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const CloudRain: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--rain', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M17.5 15.2H7.2a4.2 4.2 0 0 1-.4-8.4 5.4 5.4 0 0 1 10.4-1.3 3.6 3.6 0 0 1 .3 9.7z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M8.5 18.2l-1 2.4M12.5 18.2l-1 2.4M16.5 18.2l-1 2.4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Expand: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 2, className, style }) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--expand', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M15 4.2h4.8V9M9 19.8H4.2V15M19.8 4.2L14 10M4.2 19.8L10 14" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Minimize2: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 2, className, style }) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--minimize', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M14.2 9.8H19M9.8 14.2H5M14.2 9.8V5M9.8 14.2V19M19.5 4.5l-5.3 5.3M4.5 19.5l5.3-5.3" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const RotateCcw: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 2, className, style }) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--rotate', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M4.2 9.2V4.4H9" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
      <path d="M4.6 9A8 8 0 1 1 6.2 17.5" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Cpu: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.9, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  const rx = t.system === 'futuristic_neon' ? 1 : 2.4;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--cpu', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="6" y="6" width="12" height="12" rx={rx} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1" stroke={color} strokeWidth={t.strokeWidth * 0.85} />
      <path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Monitor: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  const rx = t.system === 'futuristic_neon' ? 1 : 2.2;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--monitor', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="3" y="4.5" width="18" height="12.2" rx={rx} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M8.5 20h7M12 16.7V20" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Briefcase: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--briefcase', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="3" y="7.5" width="18" height="12.2" rx={t.system === 'futuristic_neon' ? 1 : 2.4} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M8.5 7.5V5.4A1.4 1.4 0 0 1 9.9 4h4.2a1.4 1.4 0 0 1 1.4 1.4v2.1M3 12.6h18" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Package: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--package', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M4 7.5L12 12l8-4.5M12 12v9M8 5.2l8 4.5" stroke={color} strokeWidth={t.strokeWidth * 0.88} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Calendar: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--calendar', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="3.5" y="5.5" width="17" height="15" rx={t.system === 'futuristic_neon' ? 1 : 2.4} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M8 3.2v3.6M16 3.2v3.6M3.5 10.2h17" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const CalendarDays: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--calendar-days', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="3.5" y="5.5" width="17" height="15" rx={t.system === 'futuristic_neon' ? 1 : 2.4} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M8 3.2v3.6M16 3.2v3.6M3.5 10.2h17" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <circle cx="8.5" cy="14" r="1" fill={color} />
      <circle cx="12" cy="14" r="1" fill={color} />
      <circle cx="15.5" cy="14" r="1" fill={color} />
      <circle cx="8.5" cy="17.2" r="1" fill={color} />
      <circle cx="12" cy="17.2" r="1" fill={color} />
    </svg>
  );
});

export const BadgeCheck: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--badge-check', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path
        d="M12 2.8l2.4 1.6 2.9-.2 1.2 2.7 2.6 1.2-.2 2.9 1.6 2.4-1.6 2.4.2 2.9-2.6 1.2-1.2 2.7-2.9-.2-2.4 1.6-2.4-1.6-2.9.2-1.2-2.7-2.6-1.2.2-2.9L1.5 13.4l1.6-2.4-.2-2.9 2.6-1.2 1.2-2.7 2.9.2L12 2.8z"
        transform="translate(12 10.6) scale(0.92) translate(-12 -12)"
        fill={`url(#${ids.body})`}
        stroke={color}
        strokeWidth={t.strokeWidth}
        strokeLinejoin={t.linejoin}
      />
      <path d="M9.2 12.1l2 2 3.8-4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Ban: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--ban', className, { system: t.system })} style={style} aria-hidden="true">
      <circle cx="12" cy="12" r="9.2" stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M5.6 5.6l12.8 12.8" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Flag: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--flag', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M5 4.2v16.4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
      <path d="M5 5h10.5l-1.5 3.6 1.5 3.6H5V5z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const FileText: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--file', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M6 3.5h8.2l4.3 4.3V19a1.8 1.8 0 0 1-1.8 1.8H6A1.8 1.8 0 0 1 4.2 19V5.3A1.8 1.8 0 0 1 6 3.5z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M14 3.5v4.5h4.5M8.2 12h7.6M8.2 15.6h5.2" stroke={color} strokeWidth={t.strokeWidth * 0.9} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const IdCard: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--id', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="2.8" y="5.5" width="18.4" height="13" rx={t.system === 'futuristic_neon' ? 1 : 2.4} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <circle cx="8.6" cy="11" r="1.8" stroke={color} strokeWidth={t.strokeWidth * 0.88} />
      <path d="M5.8 15.6a3 3 0 0 1 5.6 0M14.2 10.2h4M14.2 13.8h3" stroke={color} strokeWidth={t.strokeWidth * 0.88} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Palette: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--palette', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M12 3.2a8.8 8.8 0 0 0-1 17.55c1.5.15 2.4-.95 2-2.2-.3-.95.2-1.85 1.25-1.85h2.25a4 4 0 0 0 4.3-4c0-5-3.95-9.5-8.8-9.5z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <circle cx="8.5" cy="10.2" r="1.1" fill={color} />
      <circle cx="12" cy="7.8" r="1.1" fill={color} />
      <circle cx="15.8" cy="10.4" r="1.1" fill={color} />
    </svg>
  );
});

export const Layers: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--layers', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M12 3.4L3.6 8 12 12.6 20.4 8 12 3.4z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M3.6 12.2L12 16.8l8.4-4.6M3.6 16.2L12 20.8l8.4-4.6" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Smartphone: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--phone', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <rect x="6.5" y="2.8" width="11" height="18.4" rx={t.system === 'futuristic_neon' ? 1 : 2.4} fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M10.8 17.8h2.4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Smile: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--smile', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="12" cy="12" r="9.2" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <circle cx="9.2" cy="10" r="1" fill={color} />
      <circle cx="14.8" cy="10" r="1" fill={color} />
      <path d="M8.6 14.3a4.3 4.3 0 0 0 6.8 0" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Volume2: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--volume', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M11 5.2L6.6 8.8H3.8v6.4h2.8L11 18.8V5.2z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M15.2 9.2a4.5 4.5 0 0 1 0 5.6M18 6.8a8 8 0 0 1 0 10.4" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Vote: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--vote', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M5 12l2-7.5h10l2 7.5" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M3.5 14h17v4.6A1.4 1.4 0 0 1 19.1 20H4.9a1.4 1.4 0 0 1-1.4-1.4V14z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M9.5 8.5l1.6 1.6 3.4-3.4" stroke={color} strokeWidth={t.strokeWidth * 0.9} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Factory: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--factory', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M3.5 20V9.2l5.8 3.2V9.2l5.8 3.2V4.8h4.8V20H3.5z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
      <path d="M7.5 16h2M12 16h2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Wheat: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--wheat', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M4.5 19.5L19.5 4.5M8.2 15.8L7 11.4l4.4 1.2M12.2 11.8L11 7.4l4.4 1.2M15.8 12.2l-1.2 4.4 4.4-1.2M11.8 16.2l-1.2 4.4 4.4-1.2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Wrench: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--wrench', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <path d="M14.7 6.3a4.6 4.6 0 0 0-5.4 6.2l-5.1 5.1a1.6 1.6 0 0 0 2.2 2.2l5.1-5.1a4.6 4.6 0 0 0 6.2-5.4l-2.6 2.6-2.4-2.4 2-3.2z" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

export const Waves: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--waves', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M3 8.5c2 0 2-1.8 4-1.8s2 1.8 4 1.8 2-1.8 4-1.8 2 1.8 4 1.8M3 13c2 0 2-1.8 4-1.8s2 1.8 4 1.8 2-1.8 4-1.8 2 1.8 4 1.8M3 17.5c2 0 2-1.8 4-1.8s2 1.8 4 1.8 2-1.8 4-1.8 2 1.8 4 1.8" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const Target: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--target', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="12" cy="12" r="8.8" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <circle cx="12" cy="12" r="4.8" stroke={color} strokeWidth={t.strokeWidth * 0.9} />
      <circle cx="12" cy="12" r="1.4" fill={color} />
    </svg>
  );
});

export const Sliders: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 1.95, className, style }) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--sliders-v', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M6 20v-7M6 9V4M12 20v-9M12 7V4M18 20v-5M18 11V4M3.5 13h5M9.5 7h5M15.5 15h5" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const ZoomIn: React.FC<GlassIconProps> = memo(({ size = 16, color = 'currentColor', strokeWidth = 2, className, style }) => {
  const s = resolveIconSize(size, 16);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--zoom', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="10.8" cy="10.8" r="6.8" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M15.8 15.8L20.4 20.4M10.8 8.2v5.2M8.2 10.8h5.2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const ZoomOut: React.FC<GlassIconProps> = memo(({ size = 16, color = 'currentColor', strokeWidth = 2, className, style }) => {
  const s = resolveIconSize(size, 16);
  const ids = useGlassIds();
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--zoom', className, { system: t.system })} style={style} aria-hidden="true">
      <GlassAdaptiveDefs ids={ids} tint={color} fillOpacity={t.fillOpacity} />
      <circle cx="10.8" cy="10.8" r="6.8" fill={`url(#${ids.body})`} stroke={color} strokeWidth={t.strokeWidth} />
      <path d="M15.8 15.8L20.4 20.4M8.2 10.8h5.2" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} />
    </svg>
  );
});

export const LogOut: React.FC<GlassIconProps> = memo(({ size = 18, color = 'currentColor', strokeWidth = 2, className, style }) => {
  const s = resolveIconSize(size, 18);
  const t = useThemeIconStyle(strokeWidth);
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" className={glassClass('lg-ic--logout', className, { system: t.system })} style={style} aria-hidden="true">
      <path d="M9.5 20H5.8A2.2 2.2 0 0 1 3.6 17.8V6.2A2.2 2.2 0 0 1 5.8 4h3.7M16.2 16.5L20.6 12l-4.4-4.5M20 12H9.5" stroke={color} strokeWidth={t.strokeWidth} strokeLinecap={t.linecap} strokeLinejoin={t.linejoin} />
    </svg>
  );
});

/* ---------------- Unified Theme-Adaptive Wrapped Specialized Glyphs ---------------- */
export const Anchor = withLiquidGlass(LucideAnchor);
export const Atom = withLiquidGlass(LucideAtom, { tintOpacity: 0.16 });
export const BatteryCharging = withLiquidGlass(LucideBatteryCharging, { tintOpacity: 0.16 });
export const Bird = withLiquidGlass(LucideBird);
export const Bot = withLiquidGlass(LucideBot, { tintOpacity: 0.16 });
export const Brain = withLiquidGlass(LucideBrain, { tintOpacity: 0.16 });
export const Bus = withLiquidGlass(LucideBus);
export const Database = withLiquidGlass(LucideDatabase);
export const Dna = withLiquidGlass(LucideDna, { tintOpacity: 0.16 });
export const Dog = withLiquidGlass(LucideDog);
export const Droplets = withLiquidGlass(LucideDroplets, { tintOpacity: 0.16 });
export const Feather = withLiquidGlass(LucideFeather);
export const Fish = withLiquidGlass(LucideFish);
export const Fuel = withLiquidGlass(LucideFuel, { tintOpacity: 0.16 });
export const GraduationCap = withLiquidGlass(LucideGraduationCap);
export const HeartHandshake = withLiquidGlass(LucideHeartHandshake);
export const Hospital = withLiquidGlass(LucideHospital);
export const KeyRound = withLiquidGlass(LucideKeyRound);
export const Leaf = withLiquidGlass(LucideLeaf, { tintOpacity: 0.16 });
export const Orbit = withLiquidGlass(LucideOrbit, { tintOpacity: 0.16 });
export const Plane = withLiquidGlass(LucidePlane);
export const PlaneTakeoff = withLiquidGlass(LucidePlaneTakeoff);
export const Rabbit = withLiquidGlass(LucideRabbit);
export const Radio = withLiquidGlass(LucideRadio);
export const Scale = withLiquidGlass(LucideScale);
export const School = withLiquidGlass(LucideSchool);
export const Ship = withLiquidGlass(LucideShip);
export const ShoppingBag = withLiquidGlass(LucideShoppingBag);
export const ShoppingCart = withLiquidGlass(LucideShoppingCart);
export const Siren = withLiquidGlass(LucideSiren, { tintOpacity: 0.16 });
export const Snowflake = withLiquidGlass(LucideSnowflake, { tintOpacity: 0.2 });
export const Sprout = withLiquidGlass(LucideSprout, { tintOpacity: 0.16 });
export const Stethoscope = withLiquidGlass(LucideStethoscope);
export const Store = withLiquidGlass(LucideStore);
export const TrainFront = withLiquidGlass(LucideTrainFront);
export const Trees = withLiquidGlass(LucideTrees, { tintOpacity: 0.16 });
export const Truck = withLiquidGlass(LucideTruck);
export const Turtle = withLiquidGlass(LucideTurtle);
export const Warehouse = withLiquidGlass(LucideWarehouse);
export const Wind = withLiquidGlass(LucideWind);
