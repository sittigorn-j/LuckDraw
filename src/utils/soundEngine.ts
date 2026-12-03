// Synthesized Web Audio API sound effects for live stage raffle excitement

class RaffleSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private ambienceSend: GainNode | null = null;
  private tensionBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = true;
  private lastTickTimeMs = 0;
  private gestureListenerAttached = false;

  // Tension drumroll / pulse scheduler state
  private tensionIntervalId: number | null = null;
  private tensionProgress = 0;
  private tensionStep = 0;
  private tensionStartMs = 0;
  private tensionDurationMs: number | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      this.attachUnlockListeners();
    }
  }

  public setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) {
      this.stopTension();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.85 : 0, this.ctx.currentTime, 0.02);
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
      compressor.threshold.setValueAtTime(-12, this.ctx.currentTime);
      compressor.knee.setValueAtTime(16, this.ctx.currentTime);
      compressor.ratio.setValueAtTime(7, this.ctx.currentTime);
      compressor.attack.setValueAtTime(0.002, this.ctx.currentTime);
      compressor.release.setValueAtTime(0.16, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.enabled ? 0.85 : 0, this.ctx.currentTime);

      this.masterGain.connect(compressor);
      compressor.connect(this.ctx.destination);

      // Subtle auditorium slapback ambience bus
      const wetGain = this.ctx.createGain();
      wetGain.gain.setValueAtTime(0.2, this.ctx.currentTime);

      const wetFilter = this.ctx.createBiquadFilter();
      wetFilter.type = 'lowpass';
      wetFilter.frequency.setValueAtTime(2600, this.ctx.currentTime);

      const delayA = this.ctx.createDelay(0.5);
      delayA.delayTime.setValueAtTime(0.055, this.ctx.currentTime);

      const delayB = this.ctx.createDelay(0.5);
      delayB.delayTime.setValueAtTime(0.115, this.ctx.currentTime);

      this.ambienceSend = this.ctx.createGain();
      this.ambienceSend.gain.setValueAtTime(1, this.ctx.currentTime);

      this.ambienceSend.connect(delayA);
      this.ambienceSend.connect(delayB);
      delayA.connect(wetFilter);
      delayB.connect(wetFilter);
      wetFilter.connect(wetGain);
      wetGain.connect(this.masterGain);

      // Dedicated tension bus so stopTension() can mute smoothly and instantly
      this.tensionBus = this.ctx.createGain();
      this.tensionBus.gain.setValueAtTime(1, this.ctx.currentTime);
      this.tensionBus.connect(this.masterGain);

      // Pre-generate 1.5s white noise buffer for snares, crashes, and whooshes
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 1.5);
      const buffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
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

  private triggerNoiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    options: {
      startTime: number;
      duration: number;
      filterType: BiquadFilterType;
      startFreq: number;
      endFreq?: number;
      q?: number;
      peakGain: number;
      attack?: number;
    }
  ) {
    if (!this.noiseBuffer) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = options.filterType;
    filter.Q.setValueAtTime(options.q ?? 1.2, options.startTime);
    filter.frequency.setValueAtTime(options.startFreq, options.startTime);
    if (options.endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(40, options.endFreq),
        options.startTime + options.duration
      );
    }

    const gain = ctx.createGain();
    const atk = options.attack ?? 0.005;
    gain.gain.setValueAtTime(0.0001, options.startTime);
    gain.gain.linearRampToValueAtTime(options.peakGain, options.startTime + atk);
    gain.gain.exponentialRampToValueAtTime(0.0001, options.startTime + options.duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    src.start(options.startTime);
    src.stop(options.startTime + options.duration + 0.02);
  }

  // Energetic game-show start ignition: sub drop + rising whoosh + ascending chord stab
  public playStart() {
    this.unlock();
    this.withReadyContext((ctx, dest) => {
      const now = ctx.currentTime;

      // Sub kick impact
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(145, now);
      sub.frequency.exponentialRampToValueAtTime(42, now + 0.22);
      subGain.gain.setValueAtTime(0.001, now);
      subGain.gain.linearRampToValueAtTime(0.45, now + 0.008);
      subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      sub.connect(subGain);
      subGain.connect(dest);
      sub.start(now);
      sub.stop(now + 0.26);

      // Rising stage whoosh
      this.triggerNoiseBurst(ctx, dest, {
        startTime: now,
        duration: 0.34,
        filterType: 'bandpass',
        startFreq: 320,
        endFreq: 3400,
        q: 1.8,
        peakGain: 0.24,
        attack: 0.04,
      });

      // Ascending hype synth arpeggio (C4 -> G4 -> C5 -> G5)
      const stabs = [261.63, 392.0, 523.25, 783.99];
      stabs.forEach((freq, idx) => {
        const t = now + idx * 0.045;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, t);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2800, t);
        filter.frequency.exponentialRampToValueAtTime(900, t + 0.16);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.16, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(dest);
        if (this.ambienceSend) gain.connect(this.ambienceSend);

        osc.start(t);
        osc.stop(t + 0.2);
      });
    });
  }

  // Background snare drumroll + pulsing bass tension bed while drawing
  public startTension(expectedDurationSec?: number) {
    this.stopTension();
    if (!this.enabled) return;

    this.tensionProgress = 0;
    this.tensionStep = 0;
    this.tensionStartMs = performance.now();
    this.tensionDurationMs =
      expectedDurationSec && expectedDurationSec > 0 ? expectedDurationSec * 1000 : null;

    this.withReadyContext((ctx) => {
      if (this.tensionBus) {
        this.tensionBus.gain.cancelScheduledValues(ctx.currentTime);
        this.tensionBus.gain.setValueAtTime(1, ctx.currentTime);
      }

      const schedulePulse = () => {
        if (!this.enabled || !this.ctx || !this.tensionBus || this.ctx.state !== 'running') return;
        const now = this.ctx.currentTime;
        const dest = this.tensionBus;

        // If auto-progress wasn't updated manually, advance smoothly by elapsed time
        if (this.tensionDurationMs) {
          const elapsed = performance.now() - this.tensionStartMs;
          this.tensionProgress = Math.max(
            this.tensionProgress,
            Math.min(1, elapsed / this.tensionDurationMs)
          );
        } else {
          // Manual mode: smoothly escalate over 5.5s up to 0.85 excitement
          const elapsed = performance.now() - this.tensionStartMs;
          this.tensionProgress = Math.min(0.85, elapsed / 5500);
        }

        const p = this.tensionProgress;
        const step = this.tensionStep++;

        // Two crisp 16th-note snare drumroll hits inside each 110ms beat
        [0, 0.055].forEach((offset, subIdx) => {
          const accent = subIdx === 0 && step % 2 === 0 ? 1.25 : 0.85;
          const cutoff = 1100 + p * 2400 + subIdx * 250;
          const level = (0.065 + p * 0.085) * accent;
          this.triggerNoiseBurst(this.ctx!, dest, {
            startTime: now + offset,
            duration: 0.048,
            filterType: 'bandpass',
            startFreq: cutoff,
            q: 2.2,
            peakGain: level,
            attack: 0.003,
          });
        });

        // Driving heartbeat bass pulse every 2nd step (220ms) — builds speed feel
        if (step % 2 === 0) {
          const bass = this.ctx.createOscillator();
          const bassGain = this.ctx.createGain();
          bass.type = 'triangle';
          // Pitch subtly rises as climax approaches
          const root = 65.41 * Math.pow(2, (p * 5) / 12); // C2 climbing toward F2
          bass.frequency.setValueAtTime(root * 1.4, now);
          bass.frequency.exponentialRampToValueAtTime(root, now + 0.09);

          bassGain.gain.setValueAtTime(0.001, now);
          bassGain.gain.linearRampToValueAtTime(0.14 + p * 0.08, now + 0.01);
          bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

          bass.connect(bassGain);
          bassGain.connect(dest);
          bass.start(now);
          bass.stop(now + 0.17);
        }
      };

      schedulePulse();
      this.tensionIntervalId = window.setInterval(schedulePulse, 110);
    });
  }

  public updateTension(progress: number) {
    const clamped = Math.max(0, Math.min(1, progress));
    if (clamped > this.tensionProgress) {
      this.tensionProgress = clamped;
    }
  }

  public stopTension() {
    if (this.tensionIntervalId !== null) {
      window.clearInterval(this.tensionIntervalId);
      this.tensionIntervalId = null;
    }
    this.tensionProgress = 0;
    if (this.tensionBus && this.ctx) {
      const now = this.ctx.currentTime;
      this.tensionBus.gain.cancelScheduledValues(now);
      this.tensionBus.gain.setTargetAtTime(0.0001, now, 0.018);
    }
  }

  // Snappy game-show wheel clack + dramatic slow-down heartbeat thump
  public playTick(pitchFactor = 1) {
    const nowMs = performance.now();
    if (nowMs - this.lastTickTimeMs < 34) return;
    this.lastTickTimeMs = nowMs;

    const pf = Math.max(0, Math.min(1, pitchFactor));

    this.withReadyContext((ctx, dest) => {
      const now = ctx.currentTime;

      // 1. Punchy mechanical clack
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const startFreq = 620 + pf * 480;
      osc.frequency.setValueAtTime(startFreq, now);
      osc.frequency.exponentialRampToValueAtTime(155, now + 0.048);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.36, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.052);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.056);

      // 2. Crisp rim/flap transient burst
      this.triggerNoiseBurst(ctx, dest, {
        startTime: now,
        duration: 0.024,
        filterType: 'bandpass',
        startFreq: 2100 + pf * 900,
        q: 2.0,
        peakGain: 0.18,
        attack: 0.002,
      });

      // 3. Dramatic low heartbeat punch as spin slows down (pf < 0.72)
      if (pf < 0.72) {
        const thumpStrength = 0.14 + (0.72 - pf) * 0.28;
        const thump = ctx.createOscillator();
        const thumpGain = ctx.createGain();
        thump.type = 'sine';
        thump.frequency.setValueAtTime(120, now);
        thump.frequency.exponentialRampToValueAtTime(48, now + 0.09);

        thumpGain.gain.setValueAtTime(0.001, now);
        thumpGain.gain.linearRampToValueAtTime(thumpStrength, now + 0.006);
        thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

        thump.connect(thumpGain);
        thumpGain.connect(dest);
        thump.start(now);
        thump.stop(now + 0.11);
      }
    });
  }

  // Weighty lock slam + ascending celebratory chime when each winner locks in
  public playLock(index = 0) {
    this.withReadyContext((ctx, dest) => {
      const now = ctx.currentTime;
      const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
      const baseFreq = scale[index % scale.length];

      // Low impact punch
      const punch = ctx.createOscillator();
      const punchGain = ctx.createGain();
      punch.type = 'sine';
      punch.frequency.setValueAtTime(135, now);
      punch.frequency.exponentialRampToValueAtTime(44, now + 0.16);
      punchGain.gain.setValueAtTime(0.001, now);
      punchGain.gain.linearRampToValueAtTime(0.42, now + 0.006);
      punchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      punch.connect(punchGain);
      punchGain.connect(dest);
      punch.start(now);
      punch.stop(now + 0.2);

      // Crisp metallic snap
      this.triggerNoiseBurst(ctx, dest, {
        startTime: now,
        duration: 0.08,
        filterType: 'highpass',
        startFreq: 2800,
        peakGain: 0.2,
        attack: 0.002,
      });

      // Harmonic brass + bell chord lock
      [
        { mult: 1, type: 'sawtooth' as OscillatorType, peak: 0.22 },
        { mult: 1.5, type: 'triangle' as OscillatorType, peak: 0.16 },
        { mult: 2, type: 'sine' as OscillatorType, peak: 0.22 },
      ].forEach(({ mult, type, peak }) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(baseFreq * mult, now);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(3800, now);
        filter.frequency.exponentialRampToValueAtTime(1400, now + 0.36);

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(peak, now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(dest);
        if (this.ambienceSend) gain.connect(this.ambienceSend);

        osc.start(now);
        osc.stop(now + 0.45);
      });
    });
  }

  // Explosive award-show brass fanfare + cymbal crash + confetti sparkle shimmer
  public playFanfare() {
    this.stopTension();
    this.withReadyContext((ctx, dest) => {
      const now = ctx.currentTime;

      // 1. Stadium bass drop + crash cymbal on hit
      const drop = ctx.createOscillator();
      const dropGain = ctx.createGain();
      drop.type = 'sine';
      drop.frequency.setValueAtTime(140, now);
      drop.frequency.exponentialRampToValueAtTime(36, now + 0.5);
      dropGain.gain.setValueAtTime(0.001, now);
      dropGain.gain.linearRampToValueAtTime(0.55, now + 0.01);
      dropGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      drop.connect(dropGain);
      dropGain.connect(dest);
      drop.start(now);
      drop.stop(now + 0.58);

      this.triggerNoiseBurst(ctx, dest, {
        startTime: now,
        duration: 1.25,
        filterType: 'highpass',
        startFreq: 3200,
        endFreq: 1800,
        q: 0.7,
        peakGain: 0.28,
        attack: 0.015,
      });

      // 2. Rapid celebratory brass pickup (G4 -> C5 -> E5)
      const pickup = [
        { freq: 392.0, offset: 0, dur: 0.14 },
        { freq: 523.25, offset: 0.075, dur: 0.14 },
        { freq: 659.25, offset: 0.15, dur: 0.15 },
      ];

      pickup.forEach(({ freq, offset, dur }) => {
        const t = now + offset;
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, t);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(3200, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.2, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(dest);
        if (this.ambienceSend) gain.connect(this.ambienceSend);

        osc.start(t);
        osc.stop(t + dur + 0.03);
      });

      // 3. Grand sustained Major Victory Brass Chord at t = 0.23s
      const chordTime = now + 0.23;
      const chordNotes = [
        { freq: 130.81, peak: 0.22 }, // C3 bass
        { freq: 261.63, peak: 0.2 }, // C4
        { freq: 392.0, peak: 0.18 }, // G4
        { freq: 523.25, peak: 0.22 }, // C5
        { freq: 659.25, peak: 0.2 }, // E5
        { freq: 783.99, peak: 0.18 }, // G5
        { freq: 1046.5, peak: 0.16 }, // C6
      ];

      chordNotes.forEach(({ freq, peak }) => {
        // Pair of slightly detuned sawtooth oscillators for lush stadium brass thickness
        [-6, 6].forEach((detuneCents) => {
          const osc = ctx.createOscillator();
          const filter = ctx.createBiquadFilter();
          const gain = ctx.createGain();

          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, chordTime);
          osc.detune.setValueAtTime(detuneCents, chordTime);

          filter.type = 'lowpass';
          filter.frequency.setValueAtTime(4200, chordTime);
          filter.frequency.exponentialRampToValueAtTime(1450, chordTime + 1.35);

          gain.gain.setValueAtTime(0.001, chordTime);
          gain.gain.linearRampToValueAtTime(peak * 0.55, chordTime + 0.03);
          gain.gain.setValueAtTime(peak * 0.45, chordTime + 0.35);
          gain.gain.exponentialRampToValueAtTime(0.0008, chordTime + 1.45);

          osc.connect(filter);
          filter.connect(gain);
          gain.connect(dest);
          if (this.ambienceSend) gain.connect(this.ambienceSend);

          osc.start(chordTime);
          osc.stop(chordTime + 1.5);
        });
      });

      // 4. Sparkling confetti crystal bell shimmer
      const shimmer = [1046.5, 1318.51, 1567.98, 1975.53, 2093.0, 2637.02];
      shimmer.forEach((freq, idx) => {
        const t = chordTime + 0.16 + idx * 0.075;
        const bell = ctx.createOscillator();
        const bellGain = ctx.createGain();
        bell.type = 'sine';
        bell.frequency.setValueAtTime(freq, t);

        bellGain.gain.setValueAtTime(0.001, t);
        bellGain.gain.linearRampToValueAtTime(0.11, t + 0.008);
        bellGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.48);

        bell.connect(bellGain);
        bellGain.connect(dest);
        if (this.ambienceSend) bellGain.connect(this.ambienceSend);

        bell.start(t);
        bell.stop(t + 0.5);
      });
    });
  }
}

export const soundEngine = new RaffleSoundEngine();
