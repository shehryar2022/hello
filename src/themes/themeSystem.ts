import { resolveThemeDesignSystem } from '../game/cosmetics';
import type { GameThemeId, ThemeDesignSystemId } from '../game/types';

export interface ThemeDesignProfile {
  id: ThemeDesignSystemId;
  themeId: GameThemeId;
  name: string;
  tagline: string;
  badgeText: string;
  typographySummary: string;
  iconSummary: string;
  layoutSummary: string;
  desktopNavMode: 'frosted_rail' | 'clay_dock' | 'cyber_hud' | 'editorial_rail' | 'classic_sidebar';
  mobileNavMode: 'floating_island' | 'clay_tray' | 'cyber_deck' | 'minimal_tabbar' | 'classic_pill';
  chartColors: {
    stroke: string;
    fillTop: string;
    fillBottom: string;
    grid: string;
    axis: string;
    dot: string;
    dotRing: string;
    tooltipBg: string;
    tooltipBorder: string;
    tooltipText: string;
  };
  swatches: [string, string, string, string];
}

export const THEME_DESIGN_PROFILES: Record<ThemeDesignSystemId, ThemeDesignProfile> = {
  default: {
    id: 'default',
    themeId: 'midnight_galaxy',
    name: 'Classic CETY',
    tagline: 'Signature National Strategy Interface',
    badgeText: 'Classic Default',
    typographySummary: 'Plus Jakarta Sans + JetBrains Mono',
    iconSummary: 'Dimensional Frosted Vectors',
    layoutSummary: 'Standard Top Bar & Dual-Column Workspace',
    desktopNavMode: 'classic_sidebar',
    mobileNavMode: 'classic_pill',
    chartColors: {
      stroke: '#3fd2ff',
      fillTop: 'rgba(63, 210, 255, 0.34)',
      fillBottom: 'rgba(63, 210, 255, 0.02)',
      grid: 'rgba(148, 163, 184, 0.16)',
      axis: '#94a3b8',
      dot: '#7ee8ff',
      dotRing: 'rgba(63, 210, 255, 0.25)',
      tooltipBg: '#0b1024',
      tooltipBorder: 'rgba(126, 232, 255, 0.45)',
      tooltipText: '#f8fafc',
    },
    swatches: ['#e7f0ff', '#1e40af', '#06b6d4', '#f59e0b'],
  },
  liquid_glass: {
    id: 'liquid_glass',
    themeId: 'liquid_glass',
    name: 'Liquid Glass',
    tagline: 'Elegant. Transparent. Premium.',
    badgeText: 'Apple Frosted System',
    typographySummary: 'SF Pro / Plus Jakarta Sans · Specular Thin Weights',
    iconSummary: 'Translucent Specular Thin-Line + Glass Capsules',
    layoutSummary: 'Floating Frosted Pill Top Bar & Dynamic Island Dock',
    desktopNavMode: 'frosted_rail',
    mobileNavMode: 'floating_island',
    chartColors: {
      stroke: '#0ea5e9',
      fillTop: 'rgba(56, 189, 248, 0.38)',
      fillBottom: 'rgba(224, 242, 254, 0.04)',
      grid: 'rgba(14, 165, 233, 0.14)',
      axis: '#475569',
      dot: '#38bdf8',
      dotRing: 'rgba(14, 165, 233, 0.24)',
      tooltipBg: 'rgba(255, 255, 255, 0.92)',
      tooltipBorder: 'rgba(56, 189, 248, 0.55)',
      tooltipText: '#0f172a',
    },
    swatches: ['#e6f3ff', '#ffffff', '#38bdf8', '#0284c7'],
  },
  claymorphism: {
    id: 'claymorphism',
    themeId: 'claymorphism',
    name: 'Claymorphism',
    tagline: 'Soft. Friendly. Tactile.',
    badgeText: '3D Tactile Sculpted UI',
    typographySummary: 'Fredoka Display + Nunito Rounded',
    iconSummary: 'Chunky Tactile 3D Filled Vectors + Extruded Wells',
    layoutSummary: 'Sculpted Ribbon Header & Extruded 3D Card Tray',
    desktopNavMode: 'clay_dock',
    mobileNavMode: 'clay_tray',
    chartColors: {
      stroke: '#f97316',
      fillTop: 'rgba(251, 146, 60, 0.42)',
      fillBottom: 'rgba(253, 186, 116, 0.05)',
      grid: 'rgba(180, 120, 70, 0.16)',
      axis: '#7c5338',
      dot: '#ea580c',
      dotRing: 'rgba(249, 115, 22, 0.28)',
      tooltipBg: '#fff8ef',
      tooltipBorder: 'rgba(249, 115, 22, 0.45)',
      tooltipText: '#431407',
    },
    swatches: ['#fdf3e3', '#fffaf2', '#fb923c', '#10b981'],
  },
  futuristic_neon: {
    id: 'futuristic_neon',
    themeId: 'futuristic_neon',
    name: 'Futuristic Neon',
    tagline: 'Bold. High-Tech. Cyber HUD.',
    badgeText: 'Tactical Sci-Fi HUD',
    typographySummary: 'Orbitron Headings + Chakra Petch + Share Tech Mono',
    iconSummary: 'Angular Cyber Vectors + Neon Reticle Bloom',
    layoutSummary: 'Chamfered Telemetry Command HUD & Angled Rail',
    desktopNavMode: 'cyber_hud',
    mobileNavMode: 'cyber_deck',
    chartColors: {
      stroke: '#00f5ff',
      fillTop: 'rgba(0, 245, 255, 0.36)',
      fillBottom: 'rgba(217, 70, 239, 0.04)',
      grid: 'rgba(0, 245, 255, 0.16)',
      axis: '#7dd3fc',
      dot: '#00f5ff',
      dotRing: 'rgba(217, 70, 239, 0.35)',
      tooltipBg: '#060a1c',
      tooltipBorder: '#00f5ff',
      tooltipText: '#e0faff',
    },
    swatches: ['#050816', '#0b112b', '#00f5ff', '#e879f9'],
  },
  minimal_modern: {
    id: 'minimal_modern',
    themeId: 'minimal_modern',
    name: 'Minimal Modern',
    tagline: 'Clean. Simple. Architectural.',
    badgeText: 'Swiss Editorial Grid',
    typographySummary: 'DM Sans Editorial + IBM Plex Mono',
    iconSummary: 'Crisp Uniform Architectural Hairlines',
    layoutSummary: 'Flat Hairline Utility Top Bar & Clean Structural Grid',
    desktopNavMode: 'editorial_rail',
    mobileNavMode: 'minimal_tabbar',
    chartColors: {
      stroke: '#2563eb',
      fillTop: 'rgba(37, 99, 235, 0.16)',
      fillBottom: 'rgba(37, 99, 235, 0.0)',
      grid: 'rgba(15, 23, 42, 0.08)',
      axis: '#64748b',
      dot: '#1d4ed8',
      dotRing: 'rgba(37, 99, 235, 0.16)',
      tooltipBg: '#ffffff',
      tooltipBorder: '#cbd5e1',
      tooltipText: '#0f172a',
    },
    swatches: ['#f8fafc', '#ffffff', '#0f172a', '#2563eb'],
  },
};

export function getThemeDesignProfile(themeId?: GameThemeId | string | null): ThemeDesignProfile {
  const sys = resolveThemeDesignSystem(themeId);
  return THEME_DESIGN_PROFILES[sys] || THEME_DESIGN_PROFILES.default;
}

export function getThemeDesignProfileBySystem(systemId: ThemeDesignSystemId): ThemeDesignProfile {
  return THEME_DESIGN_PROFILES[systemId] || THEME_DESIGN_PROFILES.default;
}
