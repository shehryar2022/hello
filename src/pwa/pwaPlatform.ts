export type PwaSupportedPlatform = 'android' | 'windows' | 'unsupported';

export type PwaBrowserId =
  | 'edge'
  | 'chrome'
  | 'samsung'
  | 'opera'
  | 'firefox'
  | 'webview'
  | 'other';

export type PwaInstallUiState =
  | 'install'
  | 'installing'
  | 'already-installed'
  | 'open-app'
  | 'unavailable';

export interface PwaPlatformDetectionInput {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  uaDataPlatform?: string;
}

export interface PwaPlatformInfo {
  platform: PwaSupportedPlatform;
  supported: boolean;
  browser: PwaBrowserId;
  isEmbeddedWebView: boolean;
}

export interface PwaInstallStateInput {
  platformInfo: PwaPlatformInfo;
  isRunningStandalone: boolean;
  hasDeferredPrompt: boolean;
  isInstalling: boolean;
  appInstalledInSession: boolean;
  relatedAppInstalled: boolean;
}

export interface PwaInstallInstructions {
  title: string;
  steps: string[];
  note: string;
}

export const PWA_INSTALL_GUIDE_DISMISSED_KEY = 'cet_pwa_install_guide_dismissed_v1';

/**
 * Detects whether the current device/OS is eligible for Country Economy Tycoon PWA install UX.
 * Strictly supports Android and Windows ONLY.
 * Explicitly excludes iOS (iPhone, iPad, iPod), macOS (Mac/MacBook), and all other platforms.
 */
export function detectPwaPlatform(input?: Partial<PwaPlatformDetectionInput>): PwaPlatformInfo {
  const ua = String(
    input?.userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : ''),
  );
  const navPlatform = String(
    input?.platform ?? (typeof navigator !== 'undefined' ? navigator.platform : ''),
  );
  const maxTouchPoints = Number(
    input?.maxTouchPoints ?? (typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0),
  );
  const uaDataPlatform = String(
    input?.uaDataPlatform ??
      (typeof navigator !== 'undefined'
        ? ((navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
            ?.platform ?? '')
        : ''),
  );

  const combined = `${ua} ${navPlatform} ${uaDataPlatform}`.toLowerCase();

  // Strictly exclude iOS, iPadOS (including desktop-mode iPad Safari), and macOS
  const isAppleOs =
    /iphone|ipad|ipod|macintosh|mac os x|macintel|macppc|mac68k|darwin/.test(combined) ||
    (/mac/.test(navPlatform.toLowerCase()) && maxTouchPoints > 0);

  if (isAppleOs) {
    return {
      platform: 'unsupported',
      supported: false,
      browser: 'other',
      isEmbeddedWebView: false,
    };
  }

  let platform: PwaSupportedPlatform = 'unsupported';
  if (/android/.test(combined) || uaDataPlatform.toLowerCase() === 'android') {
    platform = 'android';
  } else if (/windows|win32|win64|wow64|wince/.test(combined)) {
    platform = 'windows';
  }

  if (platform === 'unsupported') {
    return {
      platform: 'unsupported',
      supported: false,
      browser: 'other',
      isEmbeddedWebView: false,
    };
  }

  const lowerUa = ua.toLowerCase();
  const isEmbeddedWebView =
    /;\s*wv\)/.test(lowerUa) ||
    /fban|fbav|instagram|line\/|micromessenger|snapchat|tiktok|bytedancewebview/.test(lowerUa);

  let browser: PwaBrowserId = 'other';
  if (isEmbeddedWebView) {
    browser = 'webview';
  } else if (/edg\/|edga\/|edgios\//.test(lowerUa)) {
    browser = 'edge';
  } else if (/samsungbrowser\//.test(lowerUa)) {
    browser = 'samsung';
  } else if (/opr\/|opera/.test(lowerUa)) {
    browser = 'opera';
  } else if (/firefox\/|fxios\//.test(lowerUa)) {
    browser = 'firefox';
  } else if (/chrome\/|crios\//.test(lowerUa)) {
    browser = 'chrome';
  }

  return {
    platform,
    supported: true,
    browser,
    isEmbeddedWebView,
  };
}

/**
 * Checks standard non-Apple standalone display modes for Android and Windows PWAs.
 */
export function isRunningAsInstalledPwa(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches
  );
}

/**
 * Determines the single universal Install App button state from verified browser signals.
 */
export function resolvePwaInstallUiState(input: PwaInstallStateInput): PwaInstallUiState {
  if (!input.platformInfo.supported) {
    return 'unavailable';
  }
  if (input.isRunningStandalone) {
    return 'already-installed';
  }
  if (input.isInstalling) {
    return 'installing';
  }
  if (input.appInstalledInSession || input.relatedAppInstalled) {
    return 'open-app';
  }
  if (input.platformInfo.isEmbeddedWebView) {
    return 'unavailable';
  }
  if (input.platformInfo.platform === 'windows' && input.platformInfo.browser === 'firefox') {
    return 'unavailable';
  }
  if (input.hasDeferredPrompt) {
    return 'install';
  }
  if (
    input.platformInfo.browser === 'chrome' ||
    input.platformInfo.browser === 'edge' ||
    input.platformInfo.browser === 'samsung' ||
    input.platformInfo.browser === 'opera' ||
    (input.platformInfo.platform === 'android' && input.platformInfo.browser === 'firefox')
  ) {
    return 'install';
  }
  return 'unavailable';
}

export function buildPwaInstallInstructions(platformInfo: PwaPlatformInfo): PwaInstallInstructions | null {
  if (!platformInfo.supported) {
    return null;
  }

  if (platformInfo.isEmbeddedWebView) {
    return {
      title: 'Open in Browser to Install',
      steps: [
        'Tap the three-dot menu inside this in-app view.',
        'Choose "Open in Chrome" or "Open in Edge".',
        'Return to Settings and tap Install App.',
      ],
      note: 'In-app browsers do not support direct Android app installation.',
    };
  }

  if (platformInfo.platform === 'android') {
    if (platformInfo.browser === 'edge') {
      return {
        title: 'Install on Android (Edge)',
        steps: [
          'Tap the Menu button (three lines/dots) at the bottom of Edge.',
          'Select "Add to phone" or "Install app".',
          'Confirm installation to add Country Economy Tycoon to your home screen.',
        ],
        note: 'All progress and cloud saves remain synced with your account.',
      };
    }
    if (platformInfo.browser === 'samsung') {
      return {
        title: 'Install on Android (Samsung Internet)',
        steps: [
          'Tap the Menu icon or download/install icon in the address bar.',
          'Choose "Add page to" and select "Home screen" or "Install".',
          'Confirm to launch Country Economy Tycoon as a standalone app.',
        ],
        note: 'All progress and cloud saves remain synced with your account.',
      };
    }
    if (platformInfo.browser === 'firefox') {
      return {
        title: 'Install on Android (Firefox)',
        steps: [
          'Tap the three-dot menu in Firefox.',
          'Select "Install" or "Add to Home screen".',
          'Confirm to add Country Economy Tycoon to your launcher.',
        ],
        note: 'For automatic one-tap install prompts on Android, Google Chrome or Microsoft Edge works best.',
      };
    }
    return {
      title: 'Install on Android (Chrome)',
      steps: [
        'Tap the three-dot menu at the top-right corner of Chrome.',
        'Tap "Add to Home screen" or "Install app".',
        'Tap "Install" to add Country Economy Tycoon to your home screen.',
      ],
      note: 'Once installed, it opens full-screen without browser bars.',
    };
  }

  // Windows 10 / 11
  if (platformInfo.browser === 'firefox') {
    return {
      title: 'Windows Installation Unavailable in Firefox',
      steps: [
        'Open https://countryeconomysimulator.vercel.app in Microsoft Edge or Google Chrome.',
        'Open Settings and tap Install App, or click the install icon in the address bar.',
      ],
      note: 'Firefox on Windows does not support installing web apps.',
    };
  }

  if (platformInfo.browser === 'edge') {
    return {
      title: 'Install on Windows (Microsoft Edge)',
      steps: [
        'Click the "App available" icon on the right side of the Edge address bar.',
        'Or open Edge Settings (…) → Apps → Install this site as an app.',
        'Click Install to launch in a dedicated Windows app window.',
      ],
      note: 'You can pin Country Economy Tycoon to your Windows Start menu or Taskbar.',
    };
  }

  return {
    title: 'Install on Windows (Google Chrome)',
    steps: [
      'Click the Install monitor icon on the right side of Chrome’s address bar.',
      'Or open Chrome Menu (⋮) → Cast, save, and share → Install Country Economy Tycoon.',
      'Click Install to open it as a standalone Windows desktop app.',
    ],
    note: 'Supports Start menu, Taskbar pinning, and dedicated app window mode.',
  };
}

export function readPwaGuideDismissed(
  storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null,
): boolean {
  try {
    return storage?.getItem(PWA_INSTALL_GUIDE_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function writePwaGuideDismissed(
  dismissed: boolean,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = typeof localStorage !== 'undefined'
    ? localStorage
    : null,
): void {
  try {
    if (!storage) return;
    if (dismissed) {
      storage.setItem(PWA_INSTALL_GUIDE_DISMISSED_KEY, '1');
    } else {
      storage.removeItem(PWA_INSTALL_GUIDE_DISMISSED_KEY);
    }
  } catch {
    // ignore storage errors
  }
}
