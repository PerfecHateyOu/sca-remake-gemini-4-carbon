import { TerrainSurface } from '../core/atmosphere';
import { getStoneFrequencyHz } from '../core/modes';
import { REGIONS } from '../core/regions';
import { getStoneDef } from '../core/stones';
import {
  AudioSettings,
  InstrumentId,
  MusicalModeId,
  NpcDef,
  RegionId,
  StoneId,
  StoneShape,
  WeatherType,
} from '../core/types';

export interface VisualSoundEvent {
  stoneId?: StoneId;
  shape: StoneShape;
  color: string;
  label: string;
  source: 'player' | 'echo' | 'npc' | 'shrine' | 'world';
  hideStoneSlotFlash?: boolean;
}

/**
 * Pure Web Audio API live synthesizer for Project SCA.
 * Zero external audio files—generates all 5 unlockable instrument voices,
 * 8 modal ambient beds with restoration layering, NPC voices, weather textures,
 * silence-pocket acoustic ducking, UI tones, and true mute.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private muteGate: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private stoneBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Continuous ambient & weather nodes
  private droneFilter: BiquadFilterNode | null = null;
  private droneGain: GainNode | null = null;
  private droneOscRoot: OscillatorNode | null = null;
  private droneOscFifth: OscillatorNode | null = null;
  private droneOscOctave: OscillatorNode | null = null;

  private weatherGain: GainNode | null = null;
  private weatherFilter: BiquadFilterNode | null = null;
  private glideWindGain: GainNode | null = null;
  private silenceHumGain: GainNode | null = null;

  private settings: AudioSettings = {
    masterVolume: 0.8,
    musicVolume: 0.7,
    stoneVolume: 0.9,
    sfxVolume: 0.75,
    muted: false,
  };

  private equippedInstrument: InstrumentId = 'warm_strings';
  private activeRegion: RegionId = 'whispering_grove';
  private nearSilence01 = 0;
  private generativeTimer = 0;
  private generativeStep = 0;

  private visualListeners: Array<(ev: VisualSoundEvent) => void> = [];

  public onVisualSound(cb: (ev: VisualSoundEvent) => void): () => void {
    this.visualListeners.push(cb);
    return () => {
      this.visualListeners = this.visualListeners.filter((fn) => fn !== cb);
    };
  }

  private emitVisual(ev: VisualSoundEvent): void {
    for (const fn of this.visualListeners) {
      fn(ev);
    }
  }

  public unlockAndInit(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();

      this.muteGate = this.ctx.createGain();
      this.masterGain = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      this.stoneBus = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this.createReverbImpulse(2.1, 2.5);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.28;

      this.noiseBuffer = this.createPinkNoiseBuffer(3.0);

      // Routing: buses -> masterGain -> muteGate -> destination
      this.musicBus.connect(this.masterGain);
      this.stoneBus.connect(this.masterGain);
      this.sfxBus.connect(this.masterGain);

      this.stoneBus.connect(this.reverbSend);
      this.musicBus.connect(this.reverbSend);
      this.reverbSend.connect(this.reverbNode);
      this.reverbNode.connect(this.masterGain);

      this.masterGain.connect(this.muteGate);
      this.muteGate.connect(this.ctx.destination);

      this.setupContinuousAmbientGraph();
      this.applySettingsImmediate();
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private createReverbImpulse(durationSeconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * durationSeconds);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        // Soft one-pole lowpass so reverb tail is warm and velvety
        prev = prev * 0.72 + white * 0.28;
        data[i] = prev * env * 0.5;
      }
    }
    return impulse;
  }

  private createPinkNoiseBuffer(durationSeconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * durationSeconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const out = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      out[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
    }
    return buffer;
  }

  private setupContinuousAmbientGraph(): void {
    if (!this.ctx || !this.musicBus || !this.sfxBus || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Modal Drone Bed
    this.droneFilter = ctx.createBiquadFilter();
    this.droneFilter.type = 'lowpass';
    this.droneFilter.frequency.setValueAtTime(340, now);
    this.droneFilter.Q.value = 0.8;

    this.droneGain = ctx.createGain();
    this.droneGain.gain.setValueAtTime(0.08, now);

    const modeId = REGIONS[this.activeRegion].modeId;
    const rootHz = getStoneFrequencyHz(1, modeId) * 0.5;
    const fifthHz = getStoneFrequencyHz(5, modeId) * 0.5;

    this.droneOscRoot = ctx.createOscillator();
    this.droneOscRoot.type = 'sine';
    this.droneOscRoot.frequency.setValueAtTime(rootHz, now);

    this.droneOscFifth = ctx.createOscillator();
    this.droneOscFifth.type = 'triangle';
    this.droneOscFifth.frequency.setValueAtTime(fifthHz, now);

    this.droneOscOctave = ctx.createOscillator();
    this.droneOscOctave.type = 'sine';
    this.droneOscOctave.frequency.setValueAtTime(rootHz * 2, now);

    const fifthSubGain = ctx.createGain();
    fifthSubGain.gain.value = 0.35;
    const octSubGain = ctx.createGain();
    octSubGain.gain.value = 0.22;

    this.droneOscRoot.connect(this.droneFilter);
    this.droneOscFifth.connect(fifthSubGain);
    fifthSubGain.connect(this.droneFilter);
    this.droneOscOctave.connect(octSubGain);
    octSubGain.connect(this.droneFilter);

    this.droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.musicBus);

    this.droneOscRoot.start();
    this.droneOscFifth.start();
    this.droneOscOctave.start();

    // 2. Looping sculpted noise for regional weather (rain, mist, mountain wind, desert sand)
    const weatherSrc = ctx.createBufferSource();
    weatherSrc.buffer = this.noiseBuffer;
    weatherSrc.loop = true;

    this.weatherFilter = ctx.createBiquadFilter();
    this.weatherFilter.type = 'bandpass';
    this.weatherFilter.frequency.setValueAtTime(650, now);
    this.weatherFilter.Q.value = 1.1;

    this.weatherGain = ctx.createGain();
    this.weatherGain.gain.setValueAtTime(0.03, now);

    weatherSrc.connect(this.weatherFilter);
    this.weatherFilter.connect(this.weatherGain);
    this.weatherGain.connect(this.sfxBus);
    weatherSrc.start();

    // 3. Subtle hollow sub-hum when standing close to an unresolved Silence Pocket
    const silenceOsc = ctx.createOscillator();
    silenceOsc.type = 'sine';
    silenceOsc.frequency.setValueAtTime(68, now);
    this.silenceHumGain = ctx.createGain();
    this.silenceHumGain.gain.setValueAtTime(0, now);

    silenceOsc.connect(this.silenceHumGain);
    this.silenceHumGain.connect(this.sfxBus);
    silenceOsc.start();

    // 4. Airy wind rush layer that swells when gliding or riding thermal updrafts
    const glideSrc = ctx.createBufferSource();
    glideSrc.buffer = this.noiseBuffer;
    glideSrc.loop = true;
    const glideFilter = ctx.createBiquadFilter();
    glideFilter.type = 'bandpass';
    glideFilter.frequency.setValueAtTime(1100, now);
    glideFilter.Q.value = 1.4;
    this.glideWindGain = ctx.createGain();
    this.glideWindGain.gain.setValueAtTime(0, now);
    glideSrc.connect(glideFilter);
    glideFilter.connect(this.glideWindGain);
    this.glideWindGain.connect(this.sfxBus);
    glideSrc.start();
  }

  public setSettings(next: AudioSettings): void {
    this.settings = { ...next };
    this.applySettingsImmediate();
  }

  public getSettings(): AudioSettings {
    return this.settings;
  }

  public setEquippedInstrument(instrument: InstrumentId): void {
    this.equippedInstrument = instrument;
  }

  private applySettingsImmediate(): void {
    if (!this.ctx || !this.muteGate || !this.masterGain || !this.musicBus || !this.stoneBus || !this.sfxBus) {
      return;
    }
    const now = this.ctx.currentTime;
    const trulyMuted = this.settings.muted || this.settings.masterVolume <= 0.001;

    this.muteGate.gain.cancelScheduledValues(now);
    this.muteGate.gain.setTargetAtTime(trulyMuted ? 0 : 1, now, 0.012);
    if (trulyMuted) {
      this.muteGate.gain.setValueAtTime(0, now + 0.04);
    }

    this.masterGain.gain.setTargetAtTime(
      trulyMuted ? 0 : Math.max(0, Math.min(1, this.settings.masterVolume)),
      now,
      0.02
    );
    this.musicBus.gain.setTargetAtTime(Math.max(0, Math.min(1, this.settings.musicVolume)), now, 0.03);
    this.stoneBus.gain.setTargetAtTime(Math.max(0, Math.min(1, this.settings.stoneVolume)), now, 0.02);
    this.sfxBus.gain.setTargetAtTime(Math.max(0, Math.min(1, this.settings.sfxVolume)), now, 0.03);
  }

  private isSoundAudible(): boolean {
    return Boolean(this.ctx && !this.settings.muted && this.settings.masterVolume > 0.001);
  }

  /**
   * Plays one of the Seven Resonance Stones using the player's currently equipped instrument voice,
   * and ALWAYS emits a shaped visual ripple event (even when muted!).
   */
  public playStone(
    stoneId: StoneId,
    modeId: MusicalModeId,
    options: {
      source?: 'player' | 'echo' | 'shrine';
      instrumentOverride?: InstrumentId;
      durationSec?: number;
      hideStoneSlotFlash?: boolean;
    } = {}
  ): void {
    const stone = getStoneDef(stoneId);
    const source = options.source ?? 'player';

    this.emitVisual({
      stoneId,
      shape: stone.shape,
      color: stone.color,
      label: options.hideStoneSlotFlash ? 'Listening Tone' : `Stone ${stoneId}`,
      source,
      hideStoneSlotFlash: options.hideStoneSlotFlash,
    });

    this.unlockAndInit();
    if (!this.isSoundAudible() || !this.ctx || !this.stoneBus) return;

    const freq = getStoneFrequencyHz(stoneId, modeId);
    const duration = options.durationSec ?? 0.68;

    if (source === 'echo' || source === 'shrine') {
      this.synthesizeEchoBell(freq, duration, source === 'shrine' ? 0.28 : 0.24);
      return;
    }

    const voice = options.instrumentOverride ?? this.equippedInstrument;
    switch (voice) {
      case 'warm_strings':
        this.synthesizeWarmStrings(freq, duration);
        break;
      case 'ocarina':
        this.synthesizeOcarina(freq, duration);
        break;
      case 'celesta':
        this.synthesizeCelesta(freq, duration);
        break;
      case 'crystal_harp':
        this.synthesizeCrystalHarp(freq, duration);
        break;
      case 'starlight_reed':
        this.synthesizeStarlightReed(freq, duration);
        break;
    }
  }

  private synthesizeWarmStrings(freq: number, duration: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.24, now + 0.065);
    env.gain.exponentialRampToValueAtTime(0.15, now + duration * 0.6);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration + 0.35);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.linearRampToValueAtTime(1550, now + 0.12);
    filter.frequency.exponentialRampToValueAtTime(750, now + duration + 0.3);
    filter.Q.value = 1.2;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(freq, now);
    osc1.detune.setValueAtTime(-6, now);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(freq, now);
    osc2.detune.setValueAtTime(6, now);

    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(freq, now);

    // Subtle warm vibrato
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.1;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 2.2;
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);
    lfoGain.connect(osc2.frequency);

    osc1.connect(filter);
    osc2.connect(filter);
    sub.connect(filter);
    filter.connect(env);
    env.connect(this.stoneBus!);

    const stopAt = now + duration + 0.4;
    osc1.start(now);
    osc2.start(now);
    sub.start(now);
    lfo.start(now);
    osc1.stop(stopAt);
    osc2.stop(stopAt);
    sub.stop(stopAt);
    lfo.stop(stopAt);
  }

  private synthesizeOcarina(freq: number, duration: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.32, now + 0.028);
    env.gain.setValueAtTime(0.27, now + duration * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration + 0.22);

    const main = ctx.createOscillator();
    main.type = 'sine';
    main.frequency.setValueAtTime(freq * 0.992, now);
    main.frequency.exponentialRampToValueAtTime(freq, now + 0.022);

    const harm = ctx.createOscillator();
    harm.type = 'triangle';
    harm.frequency.setValueAtTime(freq * 2, now);
    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.08;

    main.connect(env);
    harm.connect(harmGain);
    harmGain.connect(env);
    env.connect(this.stoneBus!);

    // Soft breath chiff on onset
    if (this.noiseBuffer) {
      const breath = ctx.createBufferSource();
      breath.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq * 2.5;
      bp.Q.value = 3.5;
      const bEnv = ctx.createGain();
      bEnv.gain.setValueAtTime(0.08, now);
      bEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      breath.connect(bp);
      bp.connect(bEnv);
      bEnv.connect(this.stoneBus!);
      breath.start(now);
      breath.stop(now + 0.08);
    }

    const stopAt = now + duration + 0.26;
    main.start(now);
    harm.start(now);
    main.stop(stopAt);
    harm.stop(stopAt);
  }

  private synthesizeCelesta(freq: number, duration: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.3, now + 0.007);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration + 0.55);

    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, now);

    // Bell FM modulator
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 3.0, now);
    const modGain = ctx.createGain();
    modGain.gain.setValueAtTime(freq * 1.15, now);
    modGain.gain.exponentialRampToValueAtTime(0.5, now + 0.16);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    const octaveShimmer = ctx.createOscillator();
    octaveShimmer.type = 'sine';
    octaveShimmer.frequency.setValueAtTime(freq * 2, now);
    const shimGain = ctx.createGain();
    shimGain.gain.setValueAtTime(0.09, now);
    shimGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

    carrier.connect(env);
    octaveShimmer.connect(shimGain);
    shimGain.connect(env);
    env.connect(this.stoneBus!);

    const stopAt = now + duration + 0.6;
    carrier.start(now);
    mod.start(now);
    octaveShimmer.start(now);
    carrier.stop(stopAt);
    mod.stop(stopAt);
    octaveShimmer.stop(stopAt);
  }

  private synthesizeCrystalHarp(freq: number, duration: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.28, now + 0.009);
    env.gain.exponentialRampToValueAtTime(0.07, now + 0.32);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration + 0.95);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(4200, now);
    lp.frequency.exponentialRampToValueAtTime(1200, now + duration + 0.8);

    const pluck = ctx.createOscillator();
    pluck.type = 'triangle';
    pluck.frequency.setValueAtTime(freq * 1.004, now);
    pluck.frequency.exponentialRampToValueAtTime(freq, now + 0.018);

    const fifthHarm = ctx.createOscillator();
    fifthHarm.type = 'sine';
    fifthHarm.frequency.setValueAtTime(freq * 2.998, now);
    const hGain = ctx.createGain();
    hGain.gain.setValueAtTime(0.11, now);
    hGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);

    pluck.connect(lp);
    fifthHarm.connect(hGain);
    hGain.connect(lp);
    lp.connect(env);
    env.connect(this.stoneBus!);

    const stopAt = now + duration + 1.0;
    pluck.start(now);
    fifthHarm.start(now);
    pluck.stop(stopAt);
    fifthHarm.stop(stopAt);
  }

  private synthesizeStarlightReed(freq: number, duration: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.26, now + 0.045);
    env.gain.setValueAtTime(0.22, now + duration * 0.7);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration + 0.45);

    const formant = ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.frequency.setValueAtTime(Math.min(2200, freq * 2.4), now);
    formant.Q.value = 1.8;

    const reed = ctx.createOscillator();
    reed.type = 'sawtooth';
    reed.frequency.setValueAtTime(freq, now);

    const choir = ctx.createOscillator();
    choir.type = 'sine';
    choir.frequency.setValueAtTime(freq * 1.5, now); // Gentle fifth overtone
    const choirGain = ctx.createGain();
    choirGain.gain.value = 0.06;

    reed.connect(formant);
    formant.connect(env);
    choir.connect(choirGain);
    choirGain.connect(env);
    env.connect(this.stoneBus!);

    const stopAt = now + duration + 0.5;
    reed.start(now);
    choir.start(now);
    reed.stop(stopAt);
    choir.stop(stopAt);
  }

  private synthesizeEchoBell(freq: number, duration: number, peak: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration + 0.45);

    const o1 = ctx.createOscillator();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(freq, now);

    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2.0, now);
    const g2 = ctx.createGain();
    g2.gain.value = 0.18;

    o1.connect(env);
    o2.connect(g2);
    g2.connect(env);
    env.connect(this.stoneBus!);

    const stopAt = now + duration + 0.5;
    o1.start(now);
    o2.start(now);
    o1.stop(stopAt);
    o2.stop(stopAt);
  }

  /**
   * Plays a sequence of stones sequentially with spacing (used for Replay Melody, Echo demos, Shrine songs).
   * Returns a cancel callback if interrupted.
   */
  public playMelodySequence(
    notes: readonly StoneId[],
    modeId: MusicalModeId,
    options: {
      source?: 'echo' | 'shrine' | 'player';
      stepMs?: number;
      hideStoneSlotFlash?: boolean;
      onNote?: (stoneId: StoneId, index: number) => void;
      onComplete?: () => void;
    } = {}
  ): () => void {
    const stepMs = options.stepMs ?? 380;
    const timers: number[] = [];
    let cancelled = false;

    notes.forEach((stoneId, idx) => {
      const id = window.setTimeout(() => {
        if (cancelled) return;
        this.playStone(stoneId, modeId, {
          source: options.source ?? 'echo',
          durationSec: 0.48,
          hideStoneSlotFlash: options.hideStoneSlotFlash,
        });
        options.onNote?.(stoneId, idx);
      }, idx * stepMs);
      timers.push(id);
    });

    const endId = window.setTimeout(() => {
      if (!cancelled) options.onComplete?.();
    }, notes.length * stepMs + 160);
    timers.push(endId);

    return () => {
      cancelled = true;
      for (const t of timers) clearTimeout(t);
    };
  }

  /**
   * Synthesizes a characterful nonverbal NPC musical voice reply and emits visual ripples.
   */
  public playNpcReply(npc: NpcDef, notes: readonly StoneId[], modeId: MusicalModeId): void {
    this.unlockAndInit();

    notes.forEach((stoneId, idx) => {
      window.setTimeout(() => {
        const stone = getStoneDef(stoneId);
        this.emitVisual({
          stoneId,
          shape: stone.shape,
          color: npc.accentColor,
          label: `${npc.name.split(' ')[0]} · ♪`,
          source: 'npc',
        });

        if (!this.isSoundAudible() || !this.ctx || !this.stoneBus) return;
        const ctx = this.ctx;
        const now = ctx.currentTime;
        const baseFreq = getStoneFrequencyHz(stoneId, modeId);
        const registerScale = npc.voicePitchHz < 235 ? 0.5 : npc.voicePitchHz > 460 ? 1.5 : 1.0;
        const freq = baseFreq * registerScale;

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(0.2, now + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

        const osc = ctx.createOscillator();
        osc.type =
          npc.voiceTimbre === 'cello' || npc.voiceTimbre === 'reed'
            ? 'sawtooth'
            : npc.voiceTimbre === 'marimba'
            ? 'triangle'
            : 'sine';
        osc.frequency.setValueAtTime(freq, now);

        const filt = ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.value = npc.voiceTimbre === 'bell' ? 3200 : 1250;

        osc.connect(filt);
        filt.connect(env);
        env.connect(this.stoneBus);

        osc.start(now);
        osc.stop(now + 0.45);
      }, idx * 230);
    });
  }

  public playUiSound(
    kind: 'open' | 'close' | 'tab' | 'confirm' | 'gentle_miss' | 'restore_bloom' | 'pulse'
  ): void {
    if (kind === 'restore_bloom' || kind === 'pulse') {
      this.emitVisual({
        shape: kind === 'restore_bloom' ? 'star' : 'circle',
        color: kind === 'restore_bloom' ? '#ffd166' : '#7ee8e2',
        label: kind === 'restore_bloom' ? 'Harmony Restored' : 'Harmonic Pulse',
        source: 'world',
      });
    }

    this.unlockAndInit();
    if (!this.isSoundAudible() || !this.ctx || !this.sfxBus) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (kind === 'restore_bloom') {
      const modeId = REGIONS[this.activeRegion].modeId;
      const chord: StoneId[] = [1, 3, 5, 7];
      chord.forEach((s, i) => {
        window.setTimeout(() => {
          if (this.isSoundAudible()) {
            this.synthesizeEchoBell(getStoneFrequencyHz(s, modeId), 1.1, 0.22);
          }
        }, i * 110);
      });
      return;
    }

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.connect(env);
    env.connect(this.sfxBus);

    switch (kind) {
      case 'open':
        osc.type = 'sine';
        osc.frequency.setValueAtTime(392, now);
        osc.frequency.exponentialRampToValueAtTime(523.25, now + 0.09);
        env.gain.setValueAtTime(0.11, now);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        osc.start(now);
        osc.stop(now + 0.15);
        break;
      case 'close':
        osc.type = 'sine';
        osc.frequency.setValueAtTime(493.88, now);
        osc.frequency.exponentialRampToValueAtTime(349.23, now + 0.09);
        env.gain.setValueAtTime(0.09, now);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
        osc.start(now);
        osc.stop(now + 0.14);
        break;
      case 'tab':
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(587.33, now);
        env.gain.setValueAtTime(0.07, now);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
        osc.start(now);
        osc.stop(now + 0.08);
        break;
      case 'confirm':
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.06);
        env.gain.setValueAtTime(0.14, now);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.24);
        break;
      case 'gentle_miss':
        // Soft damped wooden marimba tap—never harsh or punishing
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(215, now);
        osc.frequency.exponentialRampToValueAtTime(175, now + 0.12);
        env.gain.setValueAtTime(0.11, now);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        osc.start(now);
        osc.stop(now + 0.17);
        break;
      case 'pulse':
        osc.type = 'sine';
        osc.frequency.setValueAtTime(261.63, now);
        osc.frequency.exponentialRampToValueAtTime(523.25, now + 0.45);
        env.gain.setValueAtTime(0.18, now);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
        osc.start(now);
        osc.stop(now + 0.68);
        break;
    }
  }

  /**
   * Subtle, organic terrain-aware procedural footsteps with ±10% pitch variation.
   */
  public playFootstep(surface: TerrainSurface, isSprinting: boolean): void {
    if (!this.isSoundAudible() || !this.ctx || !this.sfxBus || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const jitter = 0.9 + Math.random() * 0.2;
    const volScale = isSprinting ? 1.25 : 0.85;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    if (surface === 'water') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1650 * jitter, now);
      filter.frequency.exponentialRampToValueAtTime(920 * jitter, now + 0.11);
      filter.Q.value = 2.4;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.075 * volScale, now + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      src.connect(filter);
      filter.connect(env);
      env.connect(this.sfxBus);
      src.start(now, Math.random() * 1.5, 0.14);
      return;
    }

    if (surface === 'sand') {
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1950 * jitter, now);
      filter.Q.value = 1.2;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.055 * volScale, now + 0.018);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);
      src.connect(filter);
      filter.connect(env);
      env.connect(this.sfxBus);
      src.start(now, Math.random() * 1.5, 0.11);
      return;
    }

    if (surface === 'stone' || surface === 'crystal') {
      const tap = ctx.createOscillator();
      tap.type = 'triangle';
      tap.frequency.setValueAtTime((surface === 'crystal' ? 320 : 210) * jitter, now);
      tap.frequency.exponentialRampToValueAtTime(92 * jitter, now + 0.045);
      const tEnv = ctx.createGain();
      tEnv.gain.setValueAtTime(0.055 * volScale, now);
      tEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
      tap.connect(tEnv);
      tEnv.connect(this.sfxBus);
      tap.start(now);
      tap.stop(now + 0.055);

      if (surface === 'crystal') {
        const ping = ctx.createOscillator();
        ping.type = 'sine';
        ping.frequency.setValueAtTime(2100 * jitter, now);
        const pEnv = ctx.createGain();
        pEnv.gain.setValueAtTime(0.018 * volScale, now);
        pEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
        ping.connect(pEnv);
        pEnv.connect(this.sfxBus);
        ping.start(now);
        ping.stop(now + 0.13);
      }
      return;
    }

    // Soft meadow grass brush
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1150 * jitter, now);
    filter.Q.value = 1.3;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.048 * volScale, now + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.sfxBus);
    src.start(now, Math.random() * 1.5, 0.09);
  }

  public playLanding(surface: TerrainSurface, impactSpeed: number): void {
    if (!this.isSoundAudible() || !this.ctx || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const strength = Math.min(1.4, Math.max(0.4, impactSpeed / 12));

    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(surface === 'crystal' ? 170 : 125, now);
    thud.frequency.exponentialRampToValueAtTime(48, now + 0.11);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.095 * strength, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    thud.connect(env);
    env.connect(this.sfxBus);
    thud.start(now);
    thud.stop(now + 0.14);

    this.playFootstep(surface, true);
  }

  /**
   * Gossamer two-note modal arrival swell played when seamlessly entering a new land.
   */
  public playRegionWelcomeChord(modeId: MusicalModeId): void {
    if (!this.isSoundAudible() || !this.ctx || !this.musicBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const tones: StoneId[] = [1, 5, 3];
    tones.forEach((deg, idx) => {
      const freq = getStoneFrequencyHz(deg, modeId) * (idx === 1 ? 1 : 0.5);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now + idx * 0.14);
      env.gain.linearRampToValueAtTime(0.06, now + idx * 0.14 + 0.35);
      env.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 2.2);

      osc.connect(env);
      env.connect(this.musicBus!);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 2.3);
    });
  }

  /**
   * Called each frame by the main game loop to evolve the live regional modal ambient bed,
   * restoration layers, weather sculpture, glide wind wash, and silence-pocket acoustic ducking.
   */
  public updateWorldAudio(
    dt: number,
    params: {
      regionId: RegionId;
      restorationPercent: number;
      nearSilence01: number;
      weather: WeatherType;
      isGliding?: boolean;
      inUpdraft?: boolean;
    }
  ): void {
    if (!this.ctx || !this.droneFilter || !this.droneGain || !this.droneOscRoot || !this.droneOscFifth || !this.droneOscOctave) {
      return;
    }

    const regionChanged = params.regionId !== this.activeRegion;
    this.activeRegion = params.regionId;
    this.nearSilence01 = params.nearSilence01;

    const now = this.ctx.currentTime;
    const modeId = REGIONS[this.activeRegion].modeId;

    if (regionChanged) {
      const rootHz = getStoneFrequencyHz(1, modeId) * 0.5;
      const fifthHz = getStoneFrequencyHz(5, modeId) * 0.5;
      this.droneOscRoot.frequency.setTargetAtTime(rootHz, now, 0.8);
      this.droneOscFifth.frequency.setTargetAtTime(fifthHz, now, 0.8);
      this.droneOscOctave.frequency.setTargetAtTime(rootHz * 2, now, 0.8);
    }

    // Restoration brightens and warms the ambient drone; approaching a Silence pocket ducks it!
    const rest01 = params.restorationPercent / 100;
    const hushDuck = 1 - params.nearSilence01 * 0.78;
    const targetCutoff = (260 + rest01 * 680) * hushDuck;
    const targetDroneGain = (0.055 + rest01 * 0.085) * hushDuck;

    this.droneFilter.frequency.setTargetAtTime(Math.max(95, targetCutoff), now, 0.25);
    this.droneGain.gain.setTargetAtTime(targetDroneGain, now, 0.25);

    if (this.silenceHumGain) {
      this.silenceHumGain.gain.setTargetAtTime(params.nearSilence01 * 0.075, now, 0.18);
    }

    // Sculpt regional weather soundscape
    if (this.weatherFilter && this.weatherGain) {
      let wFreq = 500;
      let wGain = 0.015;
      switch (params.weather) {
        case 'gentle_rain':
          wFreq = 1350;
          wGain = 0.068;
          break;
        case 'lake_mist':
          wFreq = 420;
          wGain = 0.032;
          break;
        case 'ember_wind':
          wFreq = 310;
          wGain = 0.048;
          break;
        case 'sand_shimmer':
          wFreq = 880;
          wGain = 0.038;
          break;
        default:
          wFreq = 560;
          wGain = 0.016 + rest01 * 0.012;
          break;
      }
      this.weatherFilter.frequency.setTargetAtTime(wFreq, now, 0.4);
      this.weatherGain.gain.setTargetAtTime(wGain * hushDuck, now, 0.4);
    }

    if (this.glideWindGain) {
      const targetGlide = params.isGliding || params.inUpdraft ? 0.085 : 0;
      this.glideWindGain.gain.setTargetAtTime(targetGlide, now, 0.22);
    }

    // Generative modal notes layer: sparse when unrestored, rich & blossoming as region restores!
    if (!this.isSoundAudible() || params.nearSilence01 > 0.65) return;

    const intervalSec = rest01 >= 0.75 ? 1.85 : rest01 >= 0.25 ? 2.9 : 5.2;
    this.generativeTimer += dt;
    if (this.generativeTimer >= intervalSec) {
      this.generativeTimer = 0;
      this.triggerGenerativeAmbientNote(modeId, rest01);
    }
  }

  private triggerGenerativeAmbientNote(modeId: MusicalModeId, rest01: number): void {
    if (!this.ctx || !this.musicBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const pattern: StoneId[] =
      rest01 >= 0.5 ? [1, 3, 5, 6, 5, 4, 3, 2] : [1, 5, 3, 5];
    const deg = pattern[this.generativeStep % pattern.length];
    this.generativeStep += 1;

    const freq = getStoneFrequencyHz(deg, modeId) * (rest01 >= 0.75 && this.generativeStep % 3 === 0 ? 2 : 1);
    const peak = (0.03 + rest01 * 0.055) * (1 - this.nearSilence01 * 0.75);

    const osc = ctx.createOscillator();
    osc.type = rest01 >= 0.75 ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 800 + rest01 * 1400;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peak, now + 0.18);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.75);

    osc.connect(lp);
    lp.connect(env);

    // Subtle stereo spatial drift so restored regional chimes shimmer around the listener
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.sin(this.generativeStep * 1.45) * 0.65;
      env.connect(panner);
      panner.connect(this.musicBus);
    } else {
      env.connect(this.musicBus);
    }

    osc.start(now);
    osc.stop(now + 1.8);
  }
}
