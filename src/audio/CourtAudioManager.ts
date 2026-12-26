import type { ShotOutcome } from '../core/types';

export interface AudioSettings {
  muted: boolean;
  sfxVolume: number; // 0..1
  ambientVolume: number; // 0..1
}

export interface AudioDebugState {
  supported: boolean;
  unlocked: boolean;
  contextState: string;
  muted: boolean;
  sfxVolume: number;
  ambientVolume: number;
  ambientActive: boolean;
  sfxEvents: number;
  lastEvent: string | null;
}

const STORAGE_KEY = 'sunset-court-audio-v1';

const DEFAULT_SETTINGS: AudioSettings = {
  muted: false,
  sfxVolume: 0.85,
  ambientVolume: 0.55,
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function loadSettings(): AudioSettings {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
      sfxVolume:
        typeof parsed.sfxVolume === 'number' && Number.isFinite(parsed.sfxVolume)
          ? clamp01(parsed.sfxVolume)
          : DEFAULT_SETTINGS.sfxVolume,
      ambientVolume:
        typeof parsed.ambientVolume === 'number' && Number.isFinite(parsed.ambientVolume)
          ? clamp01(parsed.ambientVolume)
          : DEFAULT_SETTINGS.ambientVolume,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings: AudioSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or sandbox errors
  }
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/**
 * Offline-first, zero-dependency Web Audio API engine for Sunset Court.
 * Combines physically-modeled basketball/court SFX with continuous
 * Venice Beach ocean surf, coastal breeze, and distant seagull ambience.
 */
export class CourtAudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private ambientNodes: AudioNode[] = [];
  private ambientActive = false;
  private gullTimerId: number | null = null;

  private settings: AudioSettings;
  private unlocked = false;
  private disposed = false;
  private sfxEvents = 0;
  private lastEvent: string | null = null;
  private readonly lastTriggerMs = new Map<string, number>();

  private readonly onFirstGesture = (): void => {
    this.unlock();
  };

  constructor() {
    this.settings = loadSettings();
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', this.onFirstGesture, { passive: true });
      window.addEventListener('keydown', this.onFirstGesture, { passive: true });
    }
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public getDebugState(): AudioDebugState {
    return {
      supported: getAudioContextConstructor() !== null,
      unlocked: this.unlocked,
      contextState: this.ctx ? this.ctx.state : 'uninitialized',
      muted: this.settings.muted,
      sfxVolume: this.settings.sfxVolume,
      ambientVolume: this.settings.ambientVolume,
      ambientActive: this.ambientActive,
      sfxEvents: this.sfxEvents,
      lastEvent: this.lastEvent,
    };
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed) return null;
    if (this.ctx) return this.ctx;

    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) return null;

    try {
      const ctx = new AudioCtx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -10;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.14;
      compressor.connect(ctx.destination);

      const masterGain = ctx.createGain();
      masterGain.gain.value = this.settings.muted ? 0 : 1;
      masterGain.connect(compressor);

      const sfxGain = ctx.createGain();
      sfxGain.gain.value = this.settings.sfxVolume;
      sfxGain.connect(masterGain);

      const ambientGain = ctx.createGain();
      ambientGain.gain.value = 0; // fades in smoothly on unlock
      ambientGain.connect(masterGain);

      this.ctx = ctx;
      this.compressor = compressor;
      this.masterGain = masterGain;
      this.sfxGain = sfxGain;
      this.ambientGain = ambientGain;

      this.whiteNoiseBuffer = this.createWhiteNoiseBuffer(ctx, 3.0);
      this.pinkNoiseBuffer = this.createPinkNoiseBuffer(ctx, 3.0);

      return ctx;
    } catch {
      return null;
    }
  }

  public unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        if (this.disposed) return;
        this.markUnlockedAndStartAmbience(ctx);
      });
    } else if (ctx.state === 'running') {
      this.markUnlockedAndStartAmbience(ctx);
    }
  }

  private markUnlockedAndStartAmbience(ctx: AudioContext): void {
    if (!this.unlocked) {
      this.unlocked = true;
    }
    if (!this.ambientActive) {
      this.startAmbience(ctx);
    }
    if (this.ambientGain) {
      const now = ctx.currentTime;
      const target = this.settings.muted ? 0 : this.settings.ambientVolume;
      this.ambientGain.gain.cancelScheduledValues(now);
      this.ambientGain.gain.setValueAtTime(this.ambientGain.gain.value, now);
      this.ambientGain.gain.linearRampToValueAtTime(target, now + 1.2);
    }
  }

  private createWhiteNoiseBuffer(ctx: AudioContext, durationS: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationS);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private createPinkNoiseBuffer(ctx: AudioContext, durationS: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationS);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Paul Kellet's economical pink-noise approximation
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
      b6 = white * 0.115926;
    }
    return buf;
  }

  private startAmbience(ctx: AudioContext): void {
    if (!this.ambientGain || !this.pinkNoiseBuffer || !this.whiteNoiseBuffer) return;
    this.ambientActive = true;

    // Two out-of-phase Pacific ocean surf layers (9.5s & 13.9s organic wash cycles)
    const surfLayers = [
      { lfoHz: 0.105, pan: -0.35, baseFreq: 520, freqDepth: 340, baseGain: 0.24, gainDepth: 0.14 },
      { lfoHz: 0.072, pan: 0.35, baseFreq: 610, freqDepth: 380, baseGain: 0.2, gainDepth: 0.13 },
    ];

    for (const layer of surfLayers) {
      const src = ctx.createBufferSource();
      src.buffer = this.pinkNoiseBuffer;
      src.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = layer.baseFreq;
      filter.Q.value = 0.65;

      const layerGain = ctx.createGain();
      layerGain.gain.value = layer.baseGain;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = layer.lfoHz;

      const lfoFreqGain = ctx.createGain();
      lfoFreqGain.gain.value = layer.freqDepth;
      lfo.connect(lfoFreqGain);
      lfoFreqGain.connect(filter.frequency);

      const lfoAmpGain = ctx.createGain();
      lfoAmpGain.gain.value = layer.gainDepth;
      lfo.connect(lfoAmpGain);
      lfoAmpGain.connect(layerGain.gain);

      const panner = this.createPanner(ctx, layer.pan);
      src.connect(filter);
      filter.connect(layerGain);
      layerGain.connect(panner);
      panner.connect(this.ambientGain);

      src.start();
      lfo.start();
      this.ambientNodes.push(src, filter, layerGain, lfo, lfoFreqGain, lfoAmpGain, panner);
    }

    // Ultra-soft warm coastal breeze bed
    const breezeSrc = ctx.createBufferSource();
    breezeSrc.buffer = this.pinkNoiseBuffer;
    breezeSrc.loop = true;
    const breezeFilter = ctx.createBiquadFilter();
    breezeFilter.type = 'bandpass';
    breezeFilter.frequency.value = 520;
    breezeFilter.Q.value = 0.85;
    const breezeGain = ctx.createGain();
    breezeGain.gain.value = 0.045;
    breezeSrc.connect(breezeFilter);
    breezeFilter.connect(breezeGain);
    breezeGain.connect(this.ambientGain);
    breezeSrc.start();
    this.ambientNodes.push(breezeSrc, breezeFilter, breezeGain);

    this.scheduleNextSeagull();
  }

  private scheduleNextSeagull(): void {
    if (this.disposed) return;
    if (this.gullTimerId !== null) {
      window.clearTimeout(this.gullTimerId);
    }
    const delayMs = 14000 + Math.random() * 12000;
    this.gullTimerId = window.setTimeout(() => {
      this.gullTimerId = null;
      if (this.disposed) return;
      if (this.unlocked && !this.settings.muted && this.settings.ambientVolume > 0.02) {
        this.playDistantSeagull();
      }
      this.scheduleNextSeagull();
    }, delayMs);
  }

  private playDistantSeagull(): void {
    const ctx = this.ctx;
    if (!ctx || !this.ambientGain || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const pan = (Math.random() - 0.5) * 1.45; // across left/right sky
    const panner = this.createPanner(ctx, pan);
    panner.connect(this.ambientGain);

    const calls = Math.random() < 0.55 ? 2 : 3;
    const baseFreq = 2350 + Math.random() * 320;
    for (let i = 0; i < calls; i++) {
      const t0 = now + i * (0.28 + Math.random() * 0.11);
      const dur = 0.22 + Math.random() * 0.06;

      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq * (1 + i * 0.03), t0);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.67, t0 + dur);

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(baseFreq * 0.85, t0);
      bp.Q.value = 3.2;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.042, t0 + 0.035);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(bp);
      bp.connect(g);
      g.connect(panner);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    }
  }

  private createPanner(ctx: AudioContext, panX: number): AudioNode {
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.85, Math.min(0.85, panX));
      return p;
    }
    return ctx.createGain();
  }

  private panFromWorldX(ballX: number): number {
    return Math.max(-0.75, Math.min(0.75, ballX * 0.11));
  }

  private canTrigger(key: string, cooldownMs = 55): boolean {
    const now = performance.now();
    const prev = this.lastTriggerMs.get(key) ?? -Infinity;
    if (now - prev < cooldownMs) return false;
    this.lastTriggerMs.set(key, now);
    return true;
  }

  private prepareSfx(eventName: string, ballX = 0, cooldownMs = 55): {
    ctx: AudioContext;
    dest: AudioNode;
    now: number;
  } | null {
    if (this.disposed) return null;
    if (!this.canTrigger(eventName, cooldownMs)) return null;

    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return null;
    if (ctx.state === 'suspended') {
      this.unlock();
    }

    this.sfxEvents += 1;
    this.lastEvent = eventName;

    const panner = this.createPanner(ctx, this.panFromWorldX(ballX));
    panner.connect(this.sfxGain);
    return { ctx, dest: panner, now: ctx.currentTime };
  }

  public setMuted(muted: boolean): void {
    this.settings.muted = muted;
    saveSettings(this.settings);
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, now, 0.03);
    }
    if (this.ctx && this.ambientGain) {
      const now = this.ctx.currentTime;
      this.ambientGain.gain.cancelScheduledValues(now);
      this.ambientGain.gain.setTargetAtTime(
        muted ? 0 : this.settings.ambientVolume,
        now,
        0.05,
      );
    }
  }

  public toggleMute(): boolean {
    this.unlock();
    this.setMuted(!this.settings.muted);
    return this.settings.muted;
  }

  public setSfxVolume(volume: number): void {
    this.settings.sfxVolume = clamp01(volume);
    saveSettings(this.settings);
    if (this.ctx && this.sfxGain) {
      this.sfxGain.gain.setTargetAtTime(this.settings.sfxVolume, this.ctx.currentTime, 0.025);
    }
  }

  public setAmbientVolume(volume: number): void {
    this.settings.ambientVolume = clamp01(volume);
    saveSettings(this.settings);
    if (this.ctx && this.ambientGain && !this.settings.muted) {
      this.ambientGain.gain.setTargetAtTime(
        this.settings.ambientVolume,
        this.ctx.currentTime,
        0.04,
      );
    }
  }

  /** Layered nylon net whip for a clean SWISH. */
  public playSwish(isThreePointer = false): void {
    const s = this.prepareSfx('swish', 0, 120);
    if (!s || !this.whiteNoiseBuffer || !this.pinkNoiseBuffer) return;
    const { ctx, dest, now } = s;

    // 1. Crisp high-bandpass nylon cord catch (2.2kHz -> 4.6kHz, 110ms)
    const catchSrc = ctx.createBufferSource();
    catchSrc.buffer = this.whiteNoiseBuffer;
    const catchBp = ctx.createBiquadFilter();
    catchBp.type = 'bandpass';
    catchBp.frequency.setValueAtTime(2200, now);
    catchBp.frequency.exponentialRampToValueAtTime(4600, now + 0.11);
    catchBp.Q.value = 1.9;
    const catchG = ctx.createGain();
    catchG.gain.setValueAtTime(0.0001, now);
    catchG.gain.linearRampToValueAtTime(isThreePointer ? 0.52 : 0.44, now + 0.02);
    catchG.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
    catchSrc.connect(catchBp);
    catchBp.connect(catchG);
    catchG.connect(dest);
    catchSrc.start(now, Math.random() * 1.5, 0.16);

    // 2. Delayed silky lower-mid net whip (+48ms, 1.0kHz -> 2.7kHz, 165ms)
    const tWhip = now + 0.048;
    const whipSrc = ctx.createBufferSource();
    whipSrc.buffer = this.pinkNoiseBuffer;
    const whipBp = ctx.createBiquadFilter();
    whipBp.type = 'bandpass';
    whipBp.frequency.setValueAtTime(1000, tWhip);
    whipBp.frequency.exponentialRampToValueAtTime(2700, tWhip + 0.14);
    whipBp.Q.value = 1.35;
    const whipG = ctx.createGain();
    whipG.gain.setValueAtTime(0.0001, tWhip);
    whipG.gain.linearRampToValueAtTime(isThreePointer ? 0.65 : 0.55, tWhip + 0.032);
    whipG.gain.exponentialRampToValueAtTime(0.0001, tWhip + 0.185);
    whipSrc.connect(whipBp);
    whipBp.connect(whipG);
    whipG.connect(dest);
    whipSrc.start(tWhip, Math.random() * 1.5, 0.22);

    // 3. Soft hollow air whoosh (420Hz, 130ms)
    const whooshSrc = ctx.createBufferSource();
    whooshSrc.buffer = this.pinkNoiseBuffer;
    const whooshBp = ctx.createBiquadFilter();
    whooshBp.type = 'bandpass';
    whooshBp.frequency.setValueAtTime(420, now);
    whooshBp.frequency.exponentialRampToValueAtTime(280, now + 0.13);
    whooshBp.Q.value = 0.9;
    const whooshG = ctx.createGain();
    whooshG.gain.setValueAtTime(0.0001, now);
    whooshG.gain.linearRampToValueAtTime(0.28, now + 0.03);
    whooshG.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    whooshSrc.connect(whooshBp);
    whooshBp.connect(whooshG);
    whooshG.connect(dest);
    whooshSrc.start(now, Math.random() * 1.5, 0.17);
  }

  /** Velocity-scaled heavy solid-steel rim & pressurized ball clunk ("tok"). */
  public playRimHit(impactSpeed: number, ballX = 0): void {
    const s = this.prepareSfx('rim', ballX, 55);
    if (!s || !this.whiteNoiseBuffer) return;
    const { ctx, dest, now } = s;

    const vel01 = Math.max(0.22, Math.min(1.0, (impactSpeed - 0.5) / 8.0));

    // Warm lowpass bus removes tin-can high harmonics and rounds the steel body
    const bodyLp = ctx.createBiquadFilter();
    bodyLp.type = 'lowpass';
    bodyLp.frequency.setValueAtTime(1050, now);
    bodyLp.frequency.exponentialRampToValueAtTime(360, now + 0.11);
    bodyLp.Q.value = 1.1;
    bodyLp.connect(dest);

    // 3 tight, heavy low-mid solid-steel bar modes (zero tinny upper partials)
    const modes: Array<{ f: number; a: number; d: number; type: OscillatorType }> = [
      { f: 178, a: 0.34, d: 0.12, type: 'triangle' },
      { f: 292, a: 0.22, d: 0.095, type: 'sine' },
      { f: 465, a: 0.12, d: 0.07, type: 'sine' },
    ];
    for (const m of modes) {
      const jitter = 1 + (Math.random() - 0.5) * 0.05;
      const osc = ctx.createOscillator();
      osc.type = m.type;
      osc.frequency.setValueAtTime(m.f * jitter, now);
      const decay = Math.max(0.06, m.d * (0.72 + vel01 * 0.42));
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(m.a * vel01, now + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, now + decay);
      osc.connect(g);
      g.connect(bodyLp);
      osc.start(now);
      osc.stop(now + decay + 0.02);
    }

    // Heavy sub/low-mid steel-plate & ball-bladder "THUNK" (132Hz -> 68Hz, 85ms)
    const thunk = ctx.createOscillator();
    thunk.type = 'sine';
    thunk.frequency.setValueAtTime(132, now);
    thunk.frequency.exponentialRampToValueAtTime(68, now + 0.085);
    const thunkG = ctx.createGain();
    thunkG.gain.setValueAtTime(0.0001, now);
    thunkG.gain.linearRampToValueAtTime(0.62 * vel01, now + 0.003);
    thunkG.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
    thunk.connect(thunkG);
    thunkG.connect(dest);
    thunk.start(now);
    thunk.stop(now + 0.11);

    // Secondary compressed rubber-bladder punch (215Hz -> 148Hz, 58ms)
    const punch = ctx.createOscillator();
    punch.type = 'sine';
    punch.frequency.setValueAtTime(215, now);
    punch.frequency.exponentialRampToValueAtTime(148, now + 0.058);
    const punchG = ctx.createGain();
    punchG.gain.setValueAtTime(0.0001, now);
    punchG.gain.linearRampToValueAtTime(0.26 * vel01, now + 0.003);
    punchG.gain.exponentialRampToValueAtTime(0.0001, now + 0.068);
    punch.connect(punchG);
    punchG.connect(dest);
    punch.start(now);
    punch.stop(now + 0.08);

    // Tight muted steel-on-leather mechanical clack (bandpass 780Hz, 24ms)
    const clack = ctx.createBufferSource();
    clack.buffer = this.whiteNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 780;
    bp.Q.value = 1.3;
    const cG = ctx.createGain();
    cG.gain.setValueAtTime(0.34 * vel01, now);
    cG.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);
    clack.connect(bp);
    bp.connect(cG);
    cG.connect(dest);
    clack.start(now, Math.random() * 1.5, 0.036);
  }

  /** Tempered glass/acrylic backboard panel thud. */
  public playBackboardHit(impactSpeed: number, ballX = 0): void {
    const s = this.prepareSfx('backboard', ballX, 55);
    if (!s || !this.whiteNoiseBuffer) return;
    const { ctx, dest, now } = s;

    const vel01 = Math.max(0.2, Math.min(1.0, (impactSpeed - 0.5) / 8.5));

    // Deep resonant panel thump (95Hz -> 54Hz, 110ms)
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(95, now);
    thump.frequency.exponentialRampToValueAtTime(54, now + 0.11);
    const thumpG = ctx.createGain();
    thumpG.gain.setValueAtTime(0.5 * vel01, now);
    thumpG.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
    thump.connect(thumpG);
    thumpG.connect(dest);
    thump.start(now);
    thump.stop(now + 0.14);

    // Damped glass panel modes (215Hz, 345Hz, 95ms)
    for (const [freq, amp] of [
      [215, 0.18],
      [345, 0.11],
    ] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(amp * vel01, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.11);
    }

    // Crisp leather slap transient (bandpass 1.8kHz, 22ms)
    const slap = ctx.createBufferSource();
    slap.buffer = this.whiteNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 1.4;
    const sG = ctx.createGain();
    sG.gain.setValueAtTime(0.32 * vel01, now);
    sG.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);
    slap.connect(bp);
    bp.connect(sG);
    sG.connect(dest);
    slap.start(now, Math.random() * 1.5, 0.035);
  }

  /** Pressurized basketball bounce on outdoor asphalt court. */
  public playBounce(impactSpeed: number, ballX = 0): void {
    if (impactSpeed < 0.45) return;
    const s = this.prepareSfx('bounce', ballX, 55);
    if (!s || !this.whiteNoiseBuffer) return;
    const { ctx, dest, now } = s;

    const vel01 = Math.max(0.14, Math.min(1.0, (impactSpeed - 0.45) / 7.5));
    // Soft bounces ring slightly higher & brighter
    const softPitch = 1 + (1 - vel01) * 0.12;

    // Signature hollow bladder "pong" (136Hz -> 104Hz)
    const body = ctx.createOscillator();
    body.type = 'sine';
    body.frequency.setValueAtTime(136 * softPitch, now);
    body.frequency.exponentialRampToValueAtTime(104 * softPitch, now + 0.095);
    const bodyG = ctx.createGain();
    bodyG.gain.setValueAtTime(0.46 * vel01, now);
    bodyG.gain.exponentialRampToValueAtTime(0.0001, now + 0.125);
    body.connect(bodyG);
    bodyG.connect(dest);
    body.start(now);
    body.stop(now + 0.14);

    // Internal cavity overtone (295Hz)
    const cavity = ctx.createOscillator();
    cavity.type = 'triangle';
    cavity.frequency.setValueAtTime(295 * softPitch, now);
    cavity.frequency.exponentialRampToValueAtTime(235 * softPitch, now + 0.065);
    const cavG = ctx.createGain();
    cavG.gain.setValueAtTime(0.15 * vel01, now);
    cavG.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    cavity.connect(cavG);
    cavG.connect(dest);
    cavity.start(now);
    cavity.stop(now + 0.09);

    // Gritty asphalt contact transient (bandpass 1.4kHz, 18ms)
    const grit = ctx.createBufferSource();
    grit.buffer = this.whiteNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    bp.Q.value = 1.6;
    const gritG = ctx.createGain();
    gritG.gain.setValueAtTime(0.24 * vel01, now);
    gritG.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);
    grit.connect(bp);
    bp.connect(gritG);
    gritG.connect(dest);
    grit.start(now, Math.random() * 1.5, 0.03);
  }

  /** Heavy steel stanchion hollow clang. */
  public playPoleHit(impactSpeed: number, ballX = 0): void {
    const s = this.prepareSfx('pole', ballX, 65);
    if (!s) return;
    const { ctx, dest, now } = s;

    const vel01 = Math.max(0.22, Math.min(1.0, (impactSpeed - 0.5) / 8.0));
    const modes = [
      { f: 155, a: 0.28, d: 0.19 },
      { f: 390, a: 0.16, d: 0.15 },
      { f: 780, a: 0.1, d: 0.11 },
    ];
    for (const m of modes) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(m.f, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime(m.a * vel01, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + m.d);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + m.d + 0.02);
    }

    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(84, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    const thudG = ctx.createGain();
    thudG.gain.setValueAtTime(0.38 * vel01, now);
    thudG.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    thud.connect(thudG);
    thudG.connect(dest);
    thud.start(now);
    thud.stop(now + 0.12);
  }

  /** Subtle crisp leather palm snap + soft upward air sweep on shot release. */
  public playRelease(power01: number): void {
    const s = this.prepareSfx('release', 0, 80);
    if (!s || !this.pinkNoiseBuffer || !this.whiteNoiseBuffer) return;
    const { ctx, dest, now } = s;

    const p = clamp01(power01);

    // Upward air whoosh (bandpass 380Hz -> 920Hz, 105ms)
    const sweep = ctx.createBufferSource();
    sweep.buffer = this.pinkNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(380, now);
    bp.frequency.exponentialRampToValueAtTime(920 + p * 260, now + 0.105);
    bp.Q.value = 1.1;
    const sG = ctx.createGain();
    sG.gain.setValueAtTime(0.0001, now);
    sG.gain.linearRampToValueAtTime(0.18 + p * 0.12, now + 0.03);
    sG.gain.exponentialRampToValueAtTime(0.0001, now + 0.115);
    sweep.connect(bp);
    bp.connect(sG);
    sG.connect(dest);
    sweep.start(now, Math.random() * 1.5, 0.14);

    // Soft fingertip leather release snap
    const snap = ctx.createBufferSource();
    snap.buffer = this.whiteNoiseBuffer;
    const snapBp = ctx.createBiquadFilter();
    snapBp.type = 'bandpass';
    snapBp.frequency.value = 1750;
    snapBp.Q.value = 2.0;
    const snapG = ctx.createGain();
    snapG.gain.setValueAtTime(0.14 + p * 0.06, now);
    snapG.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);
    snap.connect(snapBp);
    snapBp.connect(snapG);
    snapG.connect(dest);
    snap.start(now, Math.random() * 1.5, 0.035);
  }

  /** Tasteful warm sunset acoustic ping on notable makes. */
  public playMakeChime(outcome: ShotOutcome, streak: number, isThreePointer: boolean): void {
    if (outcome !== 'SWISH' && outcome !== 'BANK_SHOT' && outcome !== 'SCORED') return;
    if (!isThreePointer && outcome !== 'BANK_SHOT' && streak < 3) return;

    const s = this.prepareSfx('make_chime', 0, 120);
    if (!s) return;
    const { ctx, dest, now } = s;

    const notes =
      streak >= 3
        ? [523.25, 659.25, 783.99] // warm C5-E5-G5 shimmer
        : isThreePointer
          ? [587.33, 880.0] // D5-A5 crisp acoustic ping
          : [523.25, 659.25]; // gentle bank-shot harmonic

    notes.forEach((freq, i) => {
      const t0 = now + 0.06 + i * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.085, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
      osc.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.46);
    });
  }

  /** Warm rising ember swell when streak hits 3 ("ON FIRE!"). */
  public playOnFire(): void {
    const s = this.prepareSfx('on_fire', 0, 300);
    if (!s || !this.pinkNoiseBuffer) return;
    const { ctx, dest, now } = s;

    // Low warm resonant swell
    const swell = ctx.createOscillator();
    swell.type = 'sine';
    swell.frequency.setValueAtTime(160, now);
    swell.frequency.exponentialRampToValueAtTime(320, now + 0.38);
    const swellG = ctx.createGain();
    swellG.gain.setValueAtTime(0.0001, now);
    swellG.gain.linearRampToValueAtTime(0.14, now + 0.14);
    swellG.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);
    swell.connect(swellG);
    swellG.connect(dest);
    swell.start(now);
    swell.stop(now + 0.55);

    // Rising ember crackle
    const noise = ctx.createBufferSource();
    noise.buffer = this.pinkNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900, now);
    bp.frequency.exponentialRampToValueAtTime(2800, now + 0.42);
    bp.Q.value = 1.1;
    const nG = ctx.createGain();
    nG.gain.setValueAtTime(0.0001, now);
    nG.gain.linearRampToValueAtTime(0.18, now + 0.12);
    nG.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
    noise.connect(bp);
    bp.connect(nG);
    nG.connect(dest);
    noise.start(now, Math.random() * 1.5, 0.52);
  }

  /** Very subtle muted low wind sigh on AIRBALL. */
  public playAirball(): void {
    const s = this.prepareSfx('airball', 0, 200);
    if (!s || !this.pinkNoiseBuffer) return;
    const { ctx, dest, now } = s;

    const src = ctx.createBufferSource();
    src.buffer = this.pinkNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(260, now);
    bp.frequency.exponentialRampToValueAtTime(140, now + 0.36);
    bp.Q.value = 1.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(now, Math.random() * 1.5, 0.44);
  }

  /** Warm sunset electric-piano / marimba arpeggio at end of 5-shot series. */
  public playRoundComplete(made: number, total: number): void {
    const s = this.prepareSfx('round_complete', 0, 400);
    if (!s) return;
    const { ctx, dest, now } = s;

    const good = made >= Math.max(4, total - 1);
    const notes = good
      ? [392.0, 493.88, 587.33, 739.99, 783.99] // G major 7th resolve
      : [349.23, 440.0, 523.25]; // mellow F major triad

    notes.forEach((freq, i) => {
      const t0 = now + i * 0.095;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1800, t0);
      lp.frequency.exponentialRampToValueAtTime(650, t0 + 0.55);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.13, t0 + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.62);
      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.66);
    });
  }

  /** Ultra-subtle rubber-sole-on-asphalt footstep. */
  public playFootstep(): void {
    const s = this.prepareSfx('footstep', 0, 140);
    if (!s || !this.whiteNoiseBuffer) return;
    const { ctx, dest, now } = s;

    const grit = ctx.createBufferSource();
    grit.buffer = this.whiteNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(590 + Math.random() * 80, now);
    bp.Q.value = 1.4;
    const gG = ctx.createGain();
    gG.gain.setValueAtTime(0.09, now);
    gG.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
    grit.connect(bp);
    bp.connect(gG);
    gG.connect(dest);
    grit.start(now, Math.random() * 1.5, 0.055);

    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(95, now);
    thump.frequency.exponentialRampToValueAtTime(58, now + 0.04);
    const tG = ctx.createGain();
    tG.gain.setValueAtTime(0.06, now);
    tG.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);
    thump.connect(tG);
    tG.connect(dest);
    thump.start(now);
    thump.stop(now + 0.055);
  }

  /** Clean minimalist click/chime for UI interactions. */
  public playUiClick(variant: 'soft' | 'spot' | 'record' = 'soft'): void {
    const s = this.prepareSfx(`ui_${variant}`, 0, 45);
    if (!s) return;
    const { ctx, dest, now } = s;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const g = ctx.createGain();

    if (variant === 'record') {
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.09, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.16);
      return;
    }

    const startF = variant === 'spot' ? 520 : 420;
    const endF = variant === 'spot' ? 620 : 340;
    osc.frequency.setValueAtTime(startF, now);
    osc.frequency.exponentialRampToValueAtTime(endF, now + 0.035);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.065, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public dispose(): void {
    this.disposed = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.onFirstGesture);
      window.removeEventListener('keydown', this.onFirstGesture);
    }
    if (this.gullTimerId !== null) {
      window.clearTimeout(this.gullTimerId);
      this.gullTimerId = null;
    }
    for (const node of this.ambientNodes) {
      try {
        if (node instanceof AudioScheduledSourceNode) {
          node.stop();
        }
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.ambientNodes = [];
    this.ambientActive = false;
    if (this.compressor) {
      this.compressor.disconnect();
      this.compressor = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.sfxGain = null;
    this.ambientGain = null;
  }
}
