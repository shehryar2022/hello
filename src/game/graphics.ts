import type { GraphicsSettings, UiAnimationQuality } from './types';

export const GRAPHICS_STORAGE_PREFIX = 'cet_gfx_v2';
export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  uiAnimationQuality: 'high',
  reducedMotion: false,
  uiEffectsEnabled: true,
};

const UI_ANIMATION_QUALITIES: readonly UiAnimationQuality[] = ['low', 'medium', 'high'];

export function normalizeGraphicsSettings(raw: unknown): GraphicsSettings {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    uiAnimationQuality: UI_ANIMATION_QUALITIES.includes(src.uiAnimationQuality as UiAnimationQuality)
      ? (src.uiAnimationQuality as UiAnimationQuality)
      : DEFAULT_GRAPHICS_SETTINGS.uiAnimationQuality,
    reducedMotion: typeof src.reducedMotion === 'boolean'
      ? src.reducedMotion
      : DEFAULT_GRAPHICS_SETTINGS.reducedMotion,
    uiEffectsEnabled: typeof src.uiEffectsEnabled === 'boolean'
      ? src.uiEffectsEnabled
      : DEFAULT_GRAPHICS_SETTINGS.uiEffectsEnabled,
  };
}

export function graphicsStorageKeyForUid(uid: string | null | undefined): string {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean ? `${GRAPHICS_STORAGE_PREFIX}_${clean}` : `${GRAPHICS_STORAGE_PREFIX}_offline`;
}

export function readGraphicsSettings(uid: string | null): GraphicsSettings {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return { ...DEFAULT_GRAPHICS_SETTINGS };
    const raw = window.localStorage.getItem(graphicsStorageKeyForUid(uid));
    return raw ? normalizeGraphicsSettings(JSON.parse(raw)) : { ...DEFAULT_GRAPHICS_SETTINGS };
  } catch {
    return { ...DEFAULT_GRAPHICS_SETTINGS };
  }
}

export function writeGraphicsSettings(uid: string | null, settings: GraphicsSettings): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(graphicsStorageKeyForUid(uid), JSON.stringify(normalizeGraphicsSettings(settings)));
    return true;
  } catch {
    return false;
  }
}
