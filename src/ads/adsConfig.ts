export const SITE_CANONICAL_ORIGIN = 'https://countryeconomysimulator.vercel.app';
export const GAME_TITLE = 'Country Economy Tycoon';
export const DEFAULT_SUPPORT_PUBLISHER_EMAIL = 'itxmuhammad2022@gmail.com';

export function getConfiguredAdsContactEmail(): string | null {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_ADS_CONTACT_EMAIL || '').trim()
      : '';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) {
    return raw;
  }
  return DEFAULT_SUPPORT_PUBLISHER_EMAIL;
}
