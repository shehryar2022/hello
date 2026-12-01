export const SITE_CANONICAL_ORIGIN = 'https://countryeconomysimulator.vercel.app';
export const GAME_TITLE = 'Country Economy Tycoon';
export const DEFAULT_SUPPORT_PUBLISHER_EMAIL = 'itxmuhammad2022@gmail.com';

export function getConfiguredAdSenseClient(): string | null {
  const rawEnv =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_GOOGLE_ADSENSE_CLIENT || '').trim()
      : '';
  if (/^ca-pub-\d{10,20}$/.test(rawEnv)) {
    return rawEnv;
  }
  if (typeof document !== 'undefined') {
    const metaContent = String(
      document.querySelector<HTMLMetaElement>('meta[name="google-adsense-account"]')?.content || '',
    ).trim();
    if (/^ca-pub-\d{10,20}$/.test(metaContent)) {
      return metaContent;
    }
  }
  return null;
}

export function getConfiguredGamAdUnitPath(): string | null {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_GAM_AD_UNIT_PATH || '').trim()
      : '';
  return /^\/\d{4,16}\/[A-Za-z0-9_./-]{1,120}$/.test(raw) ? raw : null;
}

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

export function getClientAdsReadiness(): {
  adsenseClient: string | null;
  gamAdUnitPath: string | null;
  contactEmail: string | null;
} {
  return {
    adsenseClient: getConfiguredAdSenseClient(),
    gamAdUnitPath: getConfiguredGamAdUnitPath(),
    contactEmail: getConfiguredAdsContactEmail(),
  };
}
