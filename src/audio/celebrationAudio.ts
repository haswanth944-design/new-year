/**
 * Procedural Web Audio celebration music & fireworks synthesizer.
 * Zero external audio assets — 100% generated in real time via Web Audio API.
 */

const CHORD_PROGRESSION: ReadonlyArray<ReadonlyArray<number>> = [
  [261.63, 329.63, 392.0, 493.88, 587.33], // Cmaj9
  [220.0, 261.63, 329.63, 392.0, 493.88],  // Am9
  [174.61, 220.0, 261.63, 329.63, 392.0],  // Fmaj9
  [196.0, 246.94, 293.66, 349.23, 440.0],  // G13
];

const ARPEGGIO_NOTES = [
  523.25, 659.25, 783.99, 987.77, 1174.66, 1318.51, 987.77, 783.99,
];

class CelebrationAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private reverbNode: ConvolverNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  private musicEnabled = false;
  private sfxEnabled = false;
  private musicTimer: number | null = null;
  private chordIndex = 0;
  private arpStep = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      // Master buses
      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0;
      this.musicGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.72;
      this.sfxGain.connect(this.ctx.destination);

      // Procedural shimmer reverb impulse
      this.reverbNode = this.createShimmerReverb(this.ctx, 2.8);
      const reverbWet = this.ctx.createGain();
      reverbWet.gain.value = 0.42;
      this.reverbNode.connect(reverbWet);
      reverbWet.connect(this.musicGain);

      // Reusable white noise buffer for firework whooshes, booms & crackles
      const sampleRate = this.ctx.sampleRate;
      const len = sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createShimmerReverb(ctx: AudioContext, seconds: number): ConvolverNode {
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const impulse = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const channel = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const env = Math.pow(1 - i / length, 2.4);
        channel[i] = (Math.random() * 2 - 1) * env * 0.55;
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = impulse;
    return convolver;
  }

  public setMusicEnabled(enabled: boolean): void {
    this.musicEnabled = enabled;
    const ctx = this.ensureContext();
    if (!ctx || !this.musicGain) return;

    const now = ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setTargetAtTime(enabled ? 0.34 : 0, now, 0.45);

    if (enabled && this.musicTimer === null) {
      this.playMusicBeat();
      this.musicTimer = window.setInterval(() => this.playMusicBeat(), 650);
    } else if (!enabled && this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  public setSfxEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
    if (enabled) {
      this.ensureContext();
    }
  }

  private playMusicBeat(): void {
    if (!this.musicEnabled || !this.ctx || !this.musicGain || !this.reverbNode) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Swell warm orchestral pad every 8 beats
    if (this.arpStep % 8 === 0) {
      const chord = CHORD_PROGRESSION[this.chordIndex % CHORD_PROGRESSION.length];
      this.chordIndex++;
      chord.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const subFilter = ctx.createBiquadFilter();
        const env = ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(idx === 0 ? freq * 0.5 : freq, now);
        osc.detune.setValueAtTime((idx - 2) * 3.5, now);

        subFilter.type = 'lowpass';
        subFilter.frequency.setValueAtTime(920, now);

        env.gain.setValueAtTime(0.0001, now);
        env.gain.exponentialRampToValueAtTime(idx === 0 ? 0.14 : 0.055, now + 1.4);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 5.6);

        osc.connect(subFilter);
        subFilter.connect(env);
        env.connect(this.musicGain!);
        env.connect(this.reverbNode!);
        osc.start(now);
        osc.stop(now + 5.8);
      });
    }

    // Golden crystalline celesta chime arpeggio
    const note = ARPEGGIO_NOTES[this.arpStep % ARPEGGIO_NOTES.length];
    this.arpStep++;
    const bell = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const bellGain = ctx.createGain();
    bell.type = 'sine';
    bell.frequency.setValueAtTime(note, now);
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(note * 2, now);

    const otGain = ctx.createGain();
    otGain.gain.value = 0.14;

    bellGain.gain.setValueAtTime(0.0001, now);
    bellGain.gain.exponentialRampToValueAtTime(0.095, now + 0.02);
    bellGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);

    bell.connect(bellGain);
    overtone.connect(otGain);
    otGain.connect(bellGain);
    bellGain.connect(this.reverbNode);
    bellGain.connect(this.musicGain);

    bell.start(now);
    overtone.start(now);
    bell.stop(now + 2.3);
    overtone.stop(now + 2.3);
  }

  public playLaunch(pan = 0, scale = 1): void {
    if (!this.sfxEnabled || !this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.6;
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(1650 + scale * 320, now + 0.42);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.065 * scale, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);

    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(this.sfxGain);
    src.start(now);
    src.stop(now + 0.5);
  }

  public playBurst(pan = 0, scale = 1, heavy = false): void {
    if (!this.sfxEnabled || !this.ctx || !this.noiseBuffer || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    panner.connect(this.sfxGain);

    // 1. Deep resonant sub-bass thump
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'sine';
    const startFreq = heavy ? 115 : 135;
    thump.frequency.setValueAtTime(startFreq, now);
    thump.frequency.exponentialRampToValueAtTime(34, now + (heavy ? 0.48 : 0.34));
    thumpGain.gain.setValueAtTime(Math.min(0.42, 0.22 * scale), now);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + (heavy ? 0.58 : 0.4));
    thump.connect(thumpGain);
    thumpGain.connect(panner);
    thump.start(now);
    thump.stop(now + 0.62);

    // 2. Warm low-pass burst noise transient
    const burst = ctx.createBufferSource();
    burst.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1100 + scale * 650, now);
    lp.frequency.exponentialRampToValueAtTime(180, now + 0.72);
    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.0001, now);
    bGain.gain.exponentialRampToValueAtTime(Math.min(0.32, 0.16 * scale), now + 0.015);
    bGain.gain.exponentialRampToValueAtTime(0.0001, now + (heavy ? 1.15 : 0.85));
    burst.connect(lp);
    lp.connect(bGain);
    bGain.connect(panner);
    burst.start(now);
    burst.stop(now + 1.2);

    // 3. Delicate sparkling crackle grains
    const grainCount = heavy ? 9 : 5;
    for (let i = 0; i < grainCount; i++) {
      const offset = 0.08 + Math.random() * 0.55;
      const gSrc = ctx.createBufferSource();
      gSrc.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 3400 + Math.random() * 2600;
      const gGain = ctx.createGain();
      gGain.gain.setValueAtTime(0.0001, now + offset);
      gGain.gain.exponentialRampToValueAtTime(0.04 + Math.random() * 0.04, now + offset + 0.006);
      gGain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.07);
      gSrc.connect(hp);
      hp.connect(gGain);
      gGain.connect(panner);
      gSrc.start(now + offset);
      gSrc.stop(now + offset + 0.09);
    }
  }

  public playRevealFanfare(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxEnabled) return;
    const now = ctx.currentTime;

    // Grand golden boom + ascending crystalline major-9th harp gliss
    this.playBurst(0, 1.55, true);
    const fanfareNotes = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51, 1567.98];
    fanfareNotes.forEach((freq, i) => {
      const t = now + i * 0.068;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.11, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.9);
      osc.connect(g);
      if (this.sfxGain) g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 2.0);
    });
  }

  public dispose(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

export const celebrationAudio = new CelebrationAudioEngine();
