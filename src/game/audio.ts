/**
 * Lightweight Web Audio synthesizer for Arrow Escape SFX and ambient music.
 * Zero external audio files required — works 100% offline.
 */
class GameAudioEngine {
  private ctx: AudioContext | null = null;
  private sfxEnabled = true;
  private musicEnabled = false;
  private hapticsEnabled = true;
  private forceMuted = false;
  private hiddenByLifecycle = false;
  private lifecycleAttached = false;
  private musicTimer: number | null = null;
  private musicStep = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    this.attachLifecycleListeners();
    if (!this.hiddenByLifecycle && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    if (document.hidden) {
      this.suspendForBackground();
    } else {
      this.resumeFromBackground();
    }
  };

  private handlePageHide = (): void => {
    this.suspendForBackground();
  };

  private handlePageShow = (): void => {
    if (typeof document === 'undefined' || !document.hidden) {
      this.resumeFromBackground();
    }
  };

  attachLifecycleListeners(): void {
    if (this.lifecycleAttached || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    this.lifecycleAttached = true;
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    window.addEventListener('pagehide', this.handlePageHide);
    window.addEventListener('pageshow', this.handlePageShow);
  }

  detachLifecycleListeners(): void {
    if (!this.lifecycleAttached || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    this.lifecycleAttached = false;
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    window.removeEventListener('pagehide', this.handlePageHide);
    window.removeEventListener('pageshow', this.handlePageShow);
  }

  suspendForBackground(): void {
    this.hiddenByLifecycle = true;
    this.stopMusic();
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  resumeFromBackground(): void {
    this.hiddenByLifecycle = false;
    if (this.forceMuted) return;
    if (this.ctx && this.ctx.state === 'suspended' && (this.sfxEnabled || this.musicEnabled)) {
      this.ctx.resume().catch(() => {});
    }
    if (this.musicEnabled && !this.forceMuted) {
      this.startMusic();
    }
  }

  configure(opts: { sfxEnabled: boolean; musicEnabled: boolean; hapticsEnabled: boolean }): void {
    this.sfxEnabled = opts.sfxEnabled;
    this.hapticsEnabled = opts.hapticsEnabled;
    const prevMusic = this.musicEnabled;
    this.musicEnabled = opts.musicEnabled;
    if (this.forceMuted || this.hiddenByLifecycle) {
      this.stopMusic();
      return;
    }
    if (opts.musicEnabled && !prevMusic) {
      this.startMusic();
    } else if (!opts.musicEnabled && prevMusic) {
      this.stopMusic();
    }
  }

  setForceMuted(muted: boolean): void {
    if (this.forceMuted === muted) return;
    this.forceMuted = muted;
    if (muted) {
      this.stopMusic();
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    } else if (!this.hiddenByLifecycle) {
      if (this.ctx && this.ctx.state === 'suspended' && (this.sfxEnabled || this.musicEnabled)) {
        this.ctx.resume().catch(() => {});
      }
      if (this.musicEnabled) {
        this.startMusic();
      }
    }
  }

  unlock(): void {
    if (this.forceMuted || this.hiddenByLifecycle) return;
    this.ensureContext();
    if (this.musicEnabled && this.musicTimer === null) {
      this.startMusic();
    }
  }

  vibrate(pattern: number | number[]): void {
    if (!this.hapticsEnabled || this.forceMuted || this.hiddenByLifecycle) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore on unsupported devices
      }
    }
  }

  isMusicTimerActive(): boolean {
    return this.musicTimer !== null;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    endFreq?: number,
    delay = 0
  ): void {
    if (!this.sfxEnabled || this.forceMuted || this.hiddenByLifecycle) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Already disconnected
      }
    };
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playClear(combo = 0): void {
    const pentatonic = [392, 440, 523.25, 587.33, 659.25, 783.99, 880];
    const base = pentatonic[combo % pentatonic.length];
    this.tone(base, 0.14, 'triangle', 0.14, base * 1.18);
    this.tone(base * 2, 0.09, 'sine', 0.05, base * 2.1, 0.02);
    this.vibrate(14);
  }

  playBlocked(): void {
    this.tone(165, 0.12, 'sawtooth', 0.07, 105);
    this.tone(120, 0.14, 'triangle', 0.08, 82, 0.04);
    this.vibrate([18, 28, 18]);
  }

  playUndo(): void {
    this.tone(360, 0.1, 'sine', 0.08, 260);
    this.vibrate(10);
  }

  playHint(): void {
    this.tone(660, 0.16, 'sine', 0.09, 660);
    this.tone(990, 0.22, 'sine', 0.07, 1046, 0.07);
    this.vibrate(16);
  }

  playUi(): void {
    this.tone(520, 0.045, 'sine', 0.05, 440);
  }

  playCoin(): void {
    this.tone(988, 0.11, 'sine', 0.08, 988);
    this.tone(1319, 0.22, 'sine', 0.08, 1319, 0.06);
    this.vibrate([12, 20, 12]);
  }

  playWin(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.tone(n, 0.28 + i * 0.05, 'triangle', 0.1, n * 1.005, i * 0.08);
    });
    this.vibrate([24, 40, 24, 40, 48]);
  }

  playLose(): void {
    this.tone(330, 0.22, 'triangle', 0.09, 260, 0);
    this.tone(246.94, 0.34, 'triangle', 0.09, 185, 0.15);
    this.vibrate([45, 40, 65]);
  }

  startMusic(): void {
    if (
      !this.musicEnabled ||
      this.forceMuted ||
      this.hiddenByLifecycle ||
      this.musicTimer !== null ||
      typeof window === 'undefined'
    ) {
      return;
    }
    // Gentle warm ambient pentatonic progression
    const pattern = [
      261.63, 329.63, 392.0, 493.88,
      293.66, 392.0, 440.0, 587.33,
      220.0, 329.63, 392.0, 440.0,
      246.94, 293.66, 392.0, 493.88,
    ];
    const playStep = () => {
      if (!this.musicEnabled || this.forceMuted || this.hiddenByLifecycle) {
        this.stopMusic();
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) {
        this.stopMusic();
        return;
      }
      const ctx = this.ctx;
      if (!ctx || ctx.state !== 'running') {
        this.stopMusic();
        return;
      }

      const freq = pattern[this.musicStep % pattern.length];
      this.musicStep++;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.022, now + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected
        }
      };
      osc.start(now);
      osc.stop(now + 1.0);
    };

    playStep();
    if (this.ctx && this.ctx.state === 'running') {
      this.musicTimer = window.setInterval(playStep, 720);
    }
  }

  stopMusic(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}

export const gameAudio = new GameAudioEngine();
