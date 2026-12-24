/**
 * Safe wrapper around the official CrazyGames HTML5 SDK v3.
 * Works gracefully on CrazyGames (including Basic Launch / disabled env)
 * AND outside CrazyGames (e.g., Cloudflare Pages / local offline play).
 */

export type CrazyGamesEnv = 'crazygames' | 'local' | 'disabled' | 'unavailable';
export type AdType = 'midgame' | 'rewarded';
export type AdResult = 'finished' | 'error' | 'unavailable';

interface CrazyGamesAdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (error: unknown, errorData?: unknown) => void;
}

interface CrazyGamesGameSettings {
  disableChat?: boolean;
  muteAudio?: boolean;
}

interface CrazyGamesSDKv3 {
  init: () => Promise<void>;
  environment?: 'crazygames' | 'local' | 'disabled';
  game?: {
    loadingStart?: () => void;
    loadingStop?: () => void;
    gameplayStart?: () => void;
    gameplayStop?: () => void;
    happytime?: () => void;
    settings?: CrazyGamesGameSettings;
    addSettingsChangeListener?: (listener: (settings: CrazyGamesGameSettings) => void) => void;
    removeSettingsChangeListener?: (listener: (settings: CrazyGamesGameSettings) => void) => void;
  };
  ad?: {
    requestAd?: (type: AdType, callbacks: CrazyGamesAdCallbacks) => void;
  };
}

declare global {
  interface Window {
    CrazyGames?: {
      SDK?: CrazyGamesSDKv3;
    };
  }
}

type MuteListener = (muted: boolean) => void;

const SDK_WAIT_TIMEOUT_MS = 2500;
const SDK_INIT_TIMEOUT_MS = 5000;
const AD_SAFETY_TIMEOUT_MS = 45000;

class CrazyGamesBridge {
  private initPromise: Promise<CrazyGamesEnv> | null = null;
  private initialized = false;
  private sdkReady = false;
  private env: CrazyGamesEnv = 'unavailable';
  private gameplayActive = false;
  private gameplayWanted = false;
  private loadingActive = false;
  private loadingWanted = false;
  private adInProgress = false;
  private adsDisabledByPlatform = false;
  private platformMuted = false;
  private muteListeners = new Set<MuteListener>();
  private settingsListener: ((settings: CrazyGamesGameSettings) => void) | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.get('muteAudio') === 'true') {
          this.platformMuted = true;
        }
      } catch {
        // Ignore URL parsing errors
      }
    }
  }

  private getSDK(): CrazyGamesSDKv3 | null {
    if (typeof window === 'undefined') return null;
    return window.CrazyGames?.SDK ?? null;
  }

  private waitForSDKScript(timeoutMs: number): Promise<CrazyGamesSDKv3 | null> {
    const existing = this.getSDK();
    if (existing) return Promise.resolve(existing);
    if (typeof window === 'undefined') return Promise.resolve(null);

    return new Promise((resolve) => {
      const start = Date.now();
      const timer = window.setInterval(() => {
        const sdk = this.getSDK();
        if (sdk) {
          window.clearInterval(timer);
          resolve(sdk);
        } else if (Date.now() - start >= timeoutMs) {
          window.clearInterval(timer);
          resolve(null);
        }
      }, 80);
    });
  }

  private isSDKReady(): boolean {
    return (
      this.sdkReady &&
      (this.env === 'crazygames' || this.env === 'local') &&
      Boolean(this.getSDK())
    );
  }

  private attachSettingsListener(): void {
    if (!this.isSDKReady() || this.settingsListener) return;
    const sdk = this.getSDK();
    if (typeof sdk?.game?.addSettingsChangeListener !== 'function') return;
    this.settingsListener = (settings) => {
      if (typeof settings?.muteAudio === 'boolean') {
        this.setPlatformMuted(settings.muteAudio);
      }
    };
    try {
      sdk.game.addSettingsChangeListener(this.settingsListener);
    } catch {
      this.settingsListener = null;
    }
  }

  async init(): Promise<CrazyGamesEnv> {
    if (this.initialized) {
      if (this.isSDKReady()) this.attachSettingsListener();
      return this.env;
    }
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      const sdk = await this.waitForSDKScript(SDK_WAIT_TIMEOUT_MS);
      if (!sdk || typeof sdk.init !== 'function') {
        this.env = 'unavailable';
        this.sdkReady = false;
        this.initialized = true;
        return this.env;
      }

      let timeoutId: number | undefined;
      try {
        const rawInit = Promise.resolve().then(() => sdk.init());
        // Prevent late unhandled rejection if our timeout wins the race
        rawInit.catch(() => {});
        await Promise.race([
          rawInit,
          new Promise<never>((_, reject) => {
            timeoutId = window.setTimeout(
              () => reject(new Error('SDK init timeout')),
              SDK_INIT_TIMEOUT_MS
            );
          }),
        ]);
      } catch {
        this.env = 'unavailable';
        this.sdkReady = false;
        this.initialized = true;
        return this.env;
      } finally {
        if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      }

      const rawEnv = sdk.environment;
      if (rawEnv === 'crazygames' || rawEnv === 'local' || rawEnv === 'disabled') {
        this.env = rawEnv;
      } else {
        this.env = 'disabled';
      }

      this.sdkReady = this.env === 'crazygames' || this.env === 'local';
      this.initialized = true;

      if (!this.isSDKReady()) {
        return this.env;
      }

      // Flush pending loading/gameplay events requested before async init finished
      if (this.loadingWanted && !this.loadingActive) {
        try {
          sdk.game?.loadingStart?.();
          this.loadingActive = true;
        } catch {
          // Ignore SDK errors outside portal
        }
      }

      if (this.gameplayWanted && !this.gameplayActive && !this.adInProgress) {
        try {
          sdk.game?.gameplayStart?.();
          this.gameplayActive = true;
        } catch {
          // Ignore SDK errors outside portal
        }
      }

      // Sync initial platform muteAudio setting
      if (sdk.game?.settings?.muteAudio === true) {
        this.setPlatformMuted(true);
      }

      // Listen for runtime platform settings changes (e.g., CrazyGames mute button)
      this.attachSettingsListener();

      return this.env;
    })();

    return this.initPromise;
  }

  getEnvironment(): CrazyGamesEnv {
    return this.env;
  }

  isAdSupported(): boolean {
    if (!this.isSDKReady() || this.adsDisabledByPlatform) {
      return false;
    }
    const sdk = this.getSDK();
    return typeof sdk?.ad?.requestAd === 'function';
  }

  isPlatformMuted(): boolean {
    return this.platformMuted;
  }

  private setPlatformMuted(muted: boolean): void {
    if (this.platformMuted === muted) return;
    this.platformMuted = muted;
    this.muteListeners.forEach((cb) => cb(muted));
  }

  subscribeMuteAudio(listener: MuteListener): () => void {
    this.muteListeners.add(listener);
    listener(this.platformMuted);
    return () => {
      this.muteListeners.delete(listener);
    };
  }

  loadingStart(): void {
    this.loadingWanted = true;
    if (this.loadingActive || !this.isSDKReady()) return;
    const sdk = this.getSDK();
    try {
      sdk?.game?.loadingStart?.();
      this.loadingActive = true;
    } catch {
      // Ignore SDK errors outside portal
    }
  }

  loadingStop(): void {
    this.loadingWanted = false;
    if (!this.loadingActive) return;
    this.loadingActive = false;
    if (!this.isSDKReady()) return;
    const sdk = this.getSDK();
    try {
      sdk?.game?.loadingStop?.();
    } catch {
      // Ignore SDK errors outside portal
    }
  }

  gameplayStart(): void {
    this.gameplayWanted = true;
    if (this.gameplayActive || !this.isSDKReady()) return;
    const sdk = this.getSDK();
    try {
      sdk?.game?.gameplayStart?.();
      this.gameplayActive = true;
    } catch {
      // Ignore SDK errors
    }
  }

  gameplayStop(): void {
    this.gameplayWanted = false;
    if (!this.gameplayActive) return;
    this.gameplayActive = false;
    if (!this.isSDKReady()) return;
    const sdk = this.getSDK();
    try {
      sdk?.game?.gameplayStop?.();
    } catch {
      // Ignore SDK errors
    }
  }

  happytime(): void {
    if (!this.isSDKReady()) return;
    const sdk = this.getSDK();
    if (typeof sdk?.game?.happytime !== 'function') return;
    try {
      sdk.game.happytime();
    } catch {
      // Ignore SDK errors
    }
  }

  requestAd(
    type: AdType,
    hooks?: { onStart?: () => void; onEnd?: (result: AdResult) => void }
  ): Promise<AdResult> {
    if (this.adInProgress) {
      return Promise.resolve('unavailable');
    }

    if (!this.isAdSupported()) {
      hooks?.onEnd?.('unavailable');
      return Promise.resolve('unavailable');
    }

    const sdk = this.getSDK();
    if (!sdk?.ad?.requestAd) {
      hooks?.onEnd?.('unavailable');
      return Promise.resolve('unavailable');
    }

    this.adInProgress = true;
    this.gameplayStop();
    hooks?.onStart?.();

    return new Promise((resolve) => {
      let settled = false;
      const finish = (result: AdResult) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        this.adInProgress = false;
        hooks?.onEnd?.(result);
        resolve(result);
      };

      const safetyTimer = window.setTimeout(() => {
        finish('error');
      }, AD_SAFETY_TIMEOUT_MS);

      try {
        sdk.ad!.requestAd!(type, {
          adStarted: () => {
            // Audio/gameplay are already muted & paused by onStart
          },
          adFinished: () => {
            finish('finished');
          },
          adError: (error, errorData) => {
            const raw = `${typeof error === 'string' ? error : (error as { code?: string; message?: string } | null)?.code ?? ''} ${typeof errorData === 'string' ? errorData : (errorData as { code?: string; message?: string } | null)?.code ?? ''}`;
            if (/adsDisabled/i.test(raw)) {
              this.adsDisabledByPlatform = true;
            }
            finish('error');
          },
        });
      } catch {
        finish('error');
      }
    });
  }

  dispose(): void {
    if (this.isSDKReady() && this.settingsListener) {
      const sdk = this.getSDK();
      if (sdk?.game?.removeSettingsChangeListener) {
        try {
          sdk.game.removeSettingsChangeListener(this.settingsListener);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
    this.settingsListener = null;
    this.muteListeners.clear();
  }
}

export const crazyGames = new CrazyGamesBridge();
