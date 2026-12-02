// Synthesized Web Audio API sound effects for live stage raffle excitement

class RaffleSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private enabled = true;
  private lastTickTimeMs = 0;
  private gestureListenerAttached = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.attachUnlockListeners();
    }
  }

  public setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.8 : 0, this.ctx.currentTime, 0.02);
    }
  }

  private attachUnlockListeners() {
    if (this.gestureListenerAttached) return;
    this.gestureListenerAttached = true;

    const handleFirstGesture = () => {
      this.unlock();
      if (this.ctx && this.ctx.state === 'running') {
        window.removeEventListener('pointerdown', handleFirstGesture, true);
        window.removeEventListener('keydown', handleFirstGesture, true);
        window.removeEventListener('touchstart', handleFirstGesture, true);
      }
    };

    window.addEventListener('pointerdown', handleFirstGesture, true);
    window.addEventListener('keydown', handleFirstGesture, true);
    window.addEventListener('touchstart', handleFirstGesture, true);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
      compressor.knee.setValueAtTime(18, this.ctx.currentTime);
      compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
      compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
      compressor.release.setValueAtTime(0.18, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.enabled ? 0.8 : 0, this.ctx.currentTime);

      this.masterGain.connect(compressor);
      compressor.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  public unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    // Play silent 1-sample buffer to unlock audio in strict browsers/iframes
    try {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // Ignore unlock errors
    }
  }

  private withReadyContext(fn: (ctx: AudioContext, dest: AudioNode) => void) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const dest = this.masterGain;

    if (ctx.state === 'running') {
      fn(ctx, dest);
    } else {
      ctx
        .resume()
        .then(() => {
          if (this.enabled && ctx.state === 'running') {
            fn(ctx, dest);
          }
        })
        .catch(() => {});
    }
  }

  // Crisp mechanical wheel tick during slot spin / spotlight jump
  public playTick(pitchFactor = 1) {
    const nowMs = performance.now();
    if (nowMs - this.lastTickTimeMs < 42) return;
    this.lastTickTimeMs = nowMs;

    this.withReadyContext((ctx, dest) => {
      const now = ctx.currentTime;

      // Body click (percussive wood/wheel clack)
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const startFreq = 540 + Math.max(0, Math.min(1, pitchFactor)) * 380;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.048);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.38, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.06);

      // High crisp transient snap
      const snap = ctx.createOscillator();
      const snapGain = ctx.createGain();
      snap.type = 'sine';
      snap.frequency.setValueAtTime(1400 + pitchFactor * 400, now);
      snap.frequency.exponentialRampToValueAtTime(520, now + 0.02);

      snapGain.gain.setValueAtTime(0.18, now);
      snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);

      snap.connect(snapGain);
      snapGain.connect(dest);
      snap.start(now);
      snap.stop(now + 0.025);
    });
  }

  // Dramatic anticipation lock chime when a reel or card settles
  public playLock(index = 0) {
    this.withReadyContext((ctx, dest) => {
      const now = ctx.currentTime;
      const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0];
      const baseFreq = pentatonic[index % pentatonic.length];

      [1, 2].forEach((mult, harmonicIdx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = harmonicIdx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(baseFreq * mult, now);

        const peak = harmonicIdx === 0 ? 0.38 : 0.16;
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(peak, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

        osc.connect(gain);
        gain.connect(dest);

        osc.start(now);
        osc.stop(now + 0.36);
      });
    });
  }

  // Celebratory major fanfare chord on winner reveal
  public playFanfare() {
    this.withReadyContext((ctx, dest) => {
      const now = ctx.currentTime;
      // Triumphant C major arpeggio + octave sustain: C5, E5, G5, C6, E6
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];

      notes.forEach((freq, idx) => {
        const startTime = now + idx * 0.075;
        const duration = idx >= notes.length - 2 ? 1.25 : 0.85;

        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, startTime);

        overtone.type = 'sine';
        overtone.frequency.setValueAtTime(freq * 2, startTime);

        const overtoneGain = ctx.createGain();
        overtoneGain.gain.setValueAtTime(0.25, startTime);

        gain.gain.setValueAtTime(0.001, startTime);
        gain.gain.linearRampToValueAtTime(0.32, startTime + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

        osc.connect(gain);
        overtone.connect(overtoneGain);
        overtoneGain.connect(gain);
        gain.connect(dest);

        osc.start(startTime);
        overtone.start(startTime);
        osc.stop(startTime + duration + 0.04);
        overtone.stop(startTime + duration + 0.04);
      });
    });
  }

  // Energetic start cue
  public playStart() {
    this.unlock();
    this.withReadyContext((ctx, dest) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(780, now + 0.22);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.34, now + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);

      osc.connect(gain);
      gain.connect(dest);

      osc.start(now);
      osc.stop(now + 0.28);
    });
  }
}

export const soundEngine = new RaffleSoundEngine();
