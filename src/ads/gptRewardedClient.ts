import { getConfiguredGamAdUnitPath } from './adsConfig';

export type RewardedAdOutcome =
  | { status: 'granted_client_only'; payload?: { amount?: number; type?: string } }
  | { status: 'closed_early' }
  | { status: 'declined_opt_in' }
  | { status: 'no_fill' }
  | { status: 'unsupported_browser' }
  | { status: 'not_configured' }
  | { status: 'load_error'; message: string };

interface GptSlot {
  addService: (service: unknown) => GptSlot;
}

interface GptPubAdsService {
  addEventListener: (eventType: string, cb: (event: Record<string, unknown>) => void) => void;
  removeEventListener?: (eventType: string, cb: (event: Record<string, unknown>) => void) => void;
}

interface GoogletagApi {
  cmd: Array<() => void>;
  apiReady?: boolean;
  enums?: {
    OutOfPageFormat?: {
      REWARDED?: unknown;
    };
  };
  defineOutOfPageSlot: (adUnitPath: string, format: unknown) => GptSlot | null;
  pubads: () => GptPubAdsService;
  enableServices: () => void;
  display: (slot: GptSlot) => void;
  destroySlots: (slots?: GptSlot[]) => void;
}

declare global {
  interface Window {
    googletag?: GoogletagApi;
  }
}

const GPT_SCRIPT_URL = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js';
let gptLoadPromise: Promise<GoogletagApi> | null = null;
let activeRewardedRun = false;

export function isGptSessionActive(): boolean {
  return activeRewardedRun;
}

export function loadGptScript(timeoutMs = 10_000): Promise<GoogletagApi> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Browser environment is required for Google Publisher Tag.'));
  }
  if (window.googletag && window.googletag.apiReady) {
    return Promise.resolve(window.googletag);
  }
  if (gptLoadPromise) {
    return gptLoadPromise;
  }

  window.googletag = window.googletag || ({ cmd: [] } as unknown as GoogletagApi);

  gptLoadPromise = new Promise<GoogletagApi>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      gptLoadPromise = null;
      reject(new Error('Timed out loading Google Publisher Tag script.'));
    }, timeoutMs);

    const existing = document.querySelector<HTMLScriptElement>('script[data-gpt-loader="true"]');
    const finishReady = () => {
      window.googletag?.cmd.push(() => {
        window.clearTimeout(timer);
        if (window.googletag) {
          resolve(window.googletag);
        } else {
          gptLoadPromise = null;
          reject(new Error('Google Publisher Tag failed to initialize.'));
        }
      });
    };

    if (existing) {
      finishReady();
      return;
    }

    const script = document.createElement('script');
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.dataset.gptLoader = 'true';
    script.src = GPT_SCRIPT_URL;
    script.onload = finishReady;
    script.onerror = () => {
      window.clearTimeout(timer);
      gptLoadPromise = null;
      reject(new Error('Failed to load Google Publisher Tag (gpt.js). Check ad-blocker or network access.'));
    };
    document.head.appendChild(script);
  });

  return gptLoadPromise;
}

/**
 * Displays a Google Ad Manager GPT Web rewarded slot when configured.
 * Note: GPT Web only emits client-side RewardedSlotGrantedEvent callbacks; callers must NEVER
 * trust this return value alone to issue in-game rewards without verified SSV.
 */
export async function runGptRewardedSlot(params: {
  adUnitPath?: string | null;
  confirmOptIn: () => Promise<boolean>;
  timeoutMs?: number;
}): Promise<RewardedAdOutcome> {
  if (activeRewardedRun) {
    return { status: 'load_error', message: 'An advertisement session is already in progress.' };
  }

  const adUnitPath = params.adUnitPath ?? getConfiguredGamAdUnitPath();
  if (!adUnitPath) {
    return { status: 'not_configured' };
  }

  activeRewardedRun = true;
  let googletag: GoogletagApi | null = null;
  let slot: GptSlot | null = null;

  try {
    googletag = await loadGptScript(params.timeoutMs ?? 10_000);
    const rewardedFormat = googletag.enums?.OutOfPageFormat?.REWARDED;
    if (!rewardedFormat) {
      return { status: 'unsupported_browser' };
    }

    const gt = googletag;
    let cleanupListeners: (() => void) | null = null;
    const outcome = await new Promise<RewardedAdOutcome>((resolve) => {
      let settled = false;
      let grantedPayload: { amount?: number; type?: string } | null = null;

      const finish = (res: RewardedAdOutcome) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(noFillTimer);
        cleanupListeners?.();
        cleanupListeners = null;
        resolve(res);
      };

      const noFillTimer = window.setTimeout(() => {
        finish({ status: 'no_fill' });
      }, params.timeoutMs ?? 12_000);

      gt.cmd.push(() => {
        slot = gt.defineOutOfPageSlot(adUnitPath, rewardedFormat);
        if (!slot) {
          finish({ status: 'unsupported_browser' });
          return;
        }

        const pubads = gt.pubads();

        const onSlotRenderEnded = (event: Record<string, unknown>) => {
          if (event.slot !== slot) return;
          if (event.isEmpty) {
            finish({ status: 'no_fill' });
          }
        };

        const onReady = (event: Record<string, unknown>) => {
          if (event.slot !== slot) return;
          window.clearTimeout(noFillTimer);
          void params
            .confirmOptIn()
            .then((accepted) => {
              if (!accepted) {
                finish({ status: 'declined_opt_in' });
                return;
              }
              const makeVisible = event.makeRewardedVisible;
              if (typeof makeVisible === 'function') {
                (makeVisible as () => void)();
              } else {
                finish({ status: 'unsupported_browser' });
              }
            })
            .catch(() => {
              finish({ status: 'declined_opt_in' });
            });
        };

        const onGranted = (event: Record<string, unknown>) => {
          if (event.slot !== slot) return;
          const payload = (event.payload as { amount?: number; type?: string } | undefined) || undefined;
          grantedPayload = payload || {};
        };

        const onClosed = (event: Record<string, unknown>) => {
          if (event.slot !== slot) return;
          if (grantedPayload !== null) {
            finish({ status: 'granted_client_only', payload: grantedPayload });
          } else {
            finish({ status: 'closed_early' });
          }
        };

        cleanupListeners = () => {
          if (typeof pubads.removeEventListener === 'function') {
            pubads.removeEventListener('slotRenderEnded', onSlotRenderEnded);
            pubads.removeEventListener('rewardedSlotReady', onReady);
            pubads.removeEventListener('rewardedSlotGranted', onGranted);
            pubads.removeEventListener('rewardedSlotClosed', onClosed);
          }
        };

        slot.addService(pubads);
        pubads.addEventListener('slotRenderEnded', onSlotRenderEnded);
        pubads.addEventListener('rewardedSlotReady', onReady);
        pubads.addEventListener('rewardedSlotGranted', onGranted);
        pubads.addEventListener('rewardedSlotClosed', onClosed);

        gt.enableServices();
        gt.display(slot);
      });
    });

    return outcome;
  } catch (err) {
    return {
      status: 'load_error',
      message: err instanceof Error ? err.message : 'Unable to load rewarded advertisement.',
    };
  } finally {
    if (googletag && slot) {
      try {
        const gt = googletag;
        const s = slot;
        gt.cmd.push(() => {
          gt.destroySlots([s]);
        });
      } catch {
        // Ignore cleanup failures
      }
    }
    activeRewardedRun = false;
  }
}
