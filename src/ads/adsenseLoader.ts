import { getConfiguredAdSenseClient } from './adsConfig';

let initializedClient: string | null = null;

export function ensureAdSenseInitialized(): {
  active: boolean;
  client: string | null;
} {
  if (typeof document === 'undefined') {
    return { active: false, client: null };
  }

  const client = getConfiguredAdSenseClient();
  if (!client) {
    return { active: false, client: null };
  }

  if (initializedClient === client) {
    return { active: true, client };
  }

  const existingMeta = document.querySelector<HTMLMetaElement>('meta[name="google-adsense-account"]');
  if (!existingMeta) {
    const meta = document.createElement('meta');
    meta.name = 'google-adsense-account';
    meta.content = client;
    document.head.appendChild(meta);
  } else if (existingMeta.content !== client) {
    existingMeta.content = client;
  }

  const scriptSelector =
    'script[data-adsense-loader="true"], script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]';
  if (!document.querySelector(scriptSelector)) {
    const script = document.createElement('script');
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.dataset.adsenseLoader = 'true';
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
    document.head.appendChild(script);
  }

  initializedClient = client;
  return { active: true, client };
}
