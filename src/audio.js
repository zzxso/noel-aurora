/**
 * Snow-night radio: starry-night background music supplied for 星夜篇,
 * layered with procedural bell / firework sound effects and soft winter wind.
 * The track is bundled into the single-file build and only starts on a gesture.
 */

import starryNightBgm from './assets/starry-night-bgm.m4a?url';

const BGM_VOLUME = 0.52;
const TEMPO = 76;
const STEP_DURATION = 60 / TEMPO / 2;
const midiToHz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

// Warm D-major progression: Dmaj7 · Bm7 · Gmaj7 · A6 · F#m7 · Bm7 · Em9 · A
const CHORDS = [
  [50, 57, 61, 66],
  [47, 54, 57, 62],
  [43, 50, 54, 59],
  [45, 52, 57, 61],
  [42, 49, 57, 64],
  [47, 54, 57, 64],
  [40, 47, 55, 62],
  [45, 52, 57, 64],
];
const BASS = [38, 35, 31, 33, 30, 35, 40, 33];

// Original eight-bar music-box melody, written in eighth-notes (0 = breath).
const MELODY = [
  78, 0, 81, 78, 76, 0, 74, 76,
  78, 0, 74, 71, 74, 76, 78, 0,
  83, 0, 81, 78, 76, 0, 74, 71,
  73, 0, 76, 78, 81, 0, 78, 76,
  81, 0, 85, 83, 81, 0, 78, 76,
  74, 0, 78, 81, 83, 0, 81, 78,
  79, 0, 83, 81, 79, 0, 76, 74,
  76, 78, 81, 0, 83, 81, 78, 0,
];

export class Soundtrack {
  constructor({ onChange } = {}) {
    this.onChange = onChange;
    this.ctx = null;
    this.enabled = false;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.reverb = null;
    this.timer = null;
    this.step = 0;
    this.nextStepTime = 0;
    this.scenePaused = false;
    this._suspendTimer = null;
    this._visibilityHandler = () => {
      if (this.enabled && !this.scenePaused && this.ctx && this.nextStepTime < this.ctx.currentTime - 0.5) {
        this.nextStepTime = this.ctx.currentTime + 0.12;
      }
    };
    document.addEventListener('visibilitychange', this._visibilityHandler);
  }

  async enable() {
    if (this.enabled) return true;
    try {
      this.scenePaused = false;
      if (!this.ctx) this._build();
      this.enabled = true;
      // This is the real 星夜篇 background music (bundled as a data URL).
      // Calling play() synchronously inside the click/key gesture keeps the
      // browser's autoplay policy happy.
      this._startBgm(0.8);
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      window.clearTimeout(this._suspendTimer);
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(Math.max(0.0001, this.master.gain.value), now);
      this.master.gain.exponentialRampToValueAtTime(0.7, now + 0.9);
      this.onChange?.(true);
      return true;
    } catch (error) {
      console.warn('Web Audio is unavailable:', error);
      this.enabled = false;
      this._clearBgmFade();
      this.bgm?.pause();
      return false;
    }
  }

  disable() {
    if (!this.ctx || !this.enabled) return;
    this.enabled = false;
    this.scenePaused = false;
    this._pauseBgm(true);
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(0.0001, now, 0.14);
    window.clearTimeout(this._suspendTimer);
    this._suspendTimer = window.setTimeout(() => {
      if (!this.enabled && this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    }, 800);
    this.onChange?.(false);
  }

  async toggle() {
    if (this.enabled) {
      this.disable();
      return false;
    }
    return this.enable();
  }

  /** Temporarily hush the radio when the separate 星河篇 scene takes the stage. */
  async pauseForScene() {
    if (!this.ctx || !this.enabled || this.scenePaused) return;
    this.scenePaused = true;
    this._pauseBgm(true);
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(Math.max(0.0001, this.master.gain.value), now);
    this.master.gain.setTargetAtTime(0.0001, now, 0.035);
    window.clearTimeout(this._suspendTimer);
    this._suspendTimer = window.setTimeout(() => {
      if (this.scenePaused && this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    }, 240);
  }

  /** Pick the radio back up exactly as the visitor left it. */
  async resumeForScene() {
    if (!this.ctx || !this.enabled || !this.scenePaused) return;
    this.scenePaused = false;
    window.clearTimeout(this._suspendTimer);
    try {
      if (this.ctx.state !== 'running') await this.ctx.resume();
    } catch {
      /* ignore */
    }
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(Math.max(0.0001, this.master.gain.value), now);
    this.master.gain.exponentialRampToValueAtTime(0.7, now + 0.55);
    this._startBgm(0.55);
  }

  _clearBgmFade() {
    if (this._bgmFadeTimer) {
      window.clearInterval(this._bgmFadeTimer);
      this._bgmFadeTimer = null;
    }
  }

  _fadeBgm(target, seconds = 0.4, pauseAtEnd = false) {
    this._clearBgmFade();
    const bgm = this.bgm;
    if (!bgm) return;
    const from = bgm.volume;
    const duration = Math.max(24, seconds * 1000);
    const startedAt = performance.now();
    this._bgmFadeTimer = window.setInterval(() => {
      const p = Math.min(1, (performance.now() - startedAt) / duration);
      bgm.volume = Math.max(0.0001, Math.min(1, from + (target - from) * p));
      if (p >= 1) {
        this._clearBgmFade();
        if (pauseAtEnd) bgm.pause();
      }
    }, 30);
  }

  _startBgm(fade = 0.7) {
    if (!this.bgm) {
      this.bgm = new Audio(starryNightBgm);
      this.bgm.loop = true;
      this.bgm.preload = 'auto';
      this.bgm.playsInline = true;
      this.bgm.volume = 0.0001;
      this.bgm.setAttribute('aria-hidden', 'true');
    }
    const promise = this.bgm.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch((error) => {
        console.warn('Starry-night BGM could not start:', error);
      });
    }
    this._fadeBgm(BGM_VOLUME, fade, false);
  }

  _pauseBgm(pause = true) {
    if (!this.bgm) return;
    this._fadeBgm(0.0001, 0.22, pause);
  }

  _build() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error('AudioContext unsupported');
    const ctx = new AudioCtx();
    this.ctx = ctx;

    this.master = ctx.createGain();
    this.master.gain.value = 0.0001;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 18;
    limiter.ratio.value = 3;
    limiter.attack.value = 0.01;
    limiter.release.value = 0.35;
    this.master.connect(limiter);
    limiter.connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.86;
    this.musicBus.connect(this.master);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.9;
    this.sfxBus.connect(this.master);

    const reverb = ctx.createConvolver();
    reverb.buffer = this._makeImpulse(3.8, 2.8);
    const reverbGain = ctx.createGain();
    reverbGain.gain.value = 0.34;
    reverb.connect(reverbGain);
    reverbGain.connect(this.master);
    this.reverb = reverb;

    this.noiseBuffer = this._makeNoise(4);
    this._startWind();
  }

  _makeNoise(seconds) {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      data[i] = last * 2.6 + white * 0.18;
    }
    return buffer;
  }

  _makeImpulse(seconds, decay) {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * seconds);
    const buffer = this.ctx.createBuffer(2, length, rate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < length; i += 1) {
        const t = i / length;
        const early = i < rate * 0.035 && Math.random() > 0.97 ? 0.6 : 0;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay) * 0.8 + early;
      }
    }
    return buffer;
  }

  _startWind() {
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    filter.Q.value = 0.45;
    const gain = ctx.createGain();
    gain.gain.value = 0.014;

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.065;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 170;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const gainLfo = ctx.createOscillator();
    gainLfo.frequency.value = 0.09;
    const gainLfoAmount = ctx.createGain();
    gainLfoAmount.gain.value = 0.006;
    gainLfo.connect(gainLfoAmount);
    gainLfoAmount.connect(gain.gain);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start();
    lfo.start();
    gainLfo.start();
  }

  _panned(pan) {
    if (!this.ctx.createStereoPanner) return null;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = pan;
    return panner;
  }

  _bell(midi, when, velocity = 0.085, pan = 0, destination = this.musicBus, duration = 1.9) {
    const ctx = this.ctx;
    const freq = midiToHz(midi);
    const panner = this._panned(pan);
    const output = ctx.createGain();
    output.gain.value = 1;
    if (panner) {
      output.connect(panner);
      panner.connect(destination);
      panner.connect(this.reverb);
    } else {
      output.connect(destination);
      output.connect(this.reverb);
    }

    const partials = [
      { ratio: 1, amp: 1, decay: 1 },
      { ratio: 2.005, amp: 0.25, decay: 0.62 },
      { ratio: 3.99, amp: 0.065, decay: 0.38 },
    ];
    for (const partial of partials) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * partial.ratio;
      const env = ctx.createGain();
      const peak = Math.max(0.0002, velocity * partial.amp);
      env.gain.setValueAtTime(0.0001, when);
      env.gain.exponentialRampToValueAtTime(peak, when + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, when + duration * partial.decay);
      osc.connect(env);
      env.connect(output);
      osc.start(when);
      osc.stop(when + duration * partial.decay + 0.05);
    }
  }

  _pad(chord, when, duration) {
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    filter.Q.value = 0.3;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(0.026, when + 1.0);
    env.gain.setValueAtTime(0.026, when + duration - 0.7);
    env.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    filter.connect(env);
    env.connect(this.musicBus);
    env.connect(this.reverb);

    chord.forEach((midi, index) => {
      const freq = midiToHz(midi);
      const voices = [
        { ratio: 1.001, type: 'triangle', gain: 0.5 },
        { ratio: 0.999, type: 'sine', gain: 0.5 },
        { ratio: 2, type: 'sine', gain: 0.1 },
      ];
      for (const voice of voices) {
        const osc = ctx.createOscillator();
        osc.type = voice.type;
        osc.frequency.value = freq * voice.ratio;
        const gain = ctx.createGain();
        gain.gain.value = voice.gain;
        osc.connect(gain);
        gain.connect(filter);
        osc.start(when + index * 0.04);
        osc.stop(when + duration + 0.15);
      }
    });
  }

  _bass(midi, when, duration) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = midiToHz(midi);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(0.06, when + 0.3);
    env.gain.setValueAtTime(0.06, when + duration * 0.55);
    env.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    osc.connect(env);
    env.connect(this.musicBus);
    osc.start(when);
    osc.stop(when + duration + 0.05);
  }

  _schedule() {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    if (this.nextStepTime < ctx.currentTime - 0.8) this.nextStepTime = ctx.currentTime + 0.12;
    const horizon = ctx.currentTime + 0.38;
    let safety = 0;
    while (this.nextStepTime < horizon && safety < 12) {
      this._scheduleStep(this.step, this.nextStepTime);
      this.step = (this.step + 1) % MELODY.length;
      this.nextStepTime += STEP_DURATION;
      safety += 1;
    }
  }

  _scheduleStep(step, when) {
    const bar = Math.floor(step / 8);
    const beat = step % 8;
    if (beat === 0) {
      this._pad(CHORDS[bar], when, STEP_DURATION * 8);
      this._bass(BASS[bar], when, STEP_DURATION * 8 * 0.96);
    }
    const note = MELODY[step];
    if (note) {
      const accent = beat === 0 || beat === 4 ? 1.08 : 0.9;
      const human = 0.88 + Math.random() * 0.2;
      this._bell(note, when + (beat === 0 ? 0.014 : 0), 0.086 * accent * human, Math.sin(step * 1.63) * 0.3);
    }
    if ((beat === 2 || beat === 6) && (step * 7 + bar) % 5 < 2) {
      this._bell(88 + ((step + bar) % 4), when + 0.11, 0.024, step % 2 ? 0.55 : -0.55, this.musicBus, 2.4);
    }
  }

  _noiseBurst(when, duration, filterType, frequency, gainAmount) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = frequency;
    filter.Q.value = filterType === 'bandpass' ? 1.2 : 0.6;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(gainAmount, when + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxBus);
    gain.connect(this.reverb);
    source.start(when, Math.random() * 2, duration + 0.08);
  }

  sfx(kind) {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + 0.01;
    if (kind === 'wish') {
      [86, 90, 93, 98].forEach((midi, i) => {
        this._bell(midi, now + i * 0.075, 0.072, i % 2 ? 0.36 : -0.36, this.sfxBus, 1.9);
      });
    } else if (kind === 'add') {
      [81, 86, 90, 93, 98, 102].forEach((midi, i) => {
        this._bell(midi, now + i * 0.06, 0.06, Math.sin(i * 1.7) * 0.5, this.sfxBus, 2.1);
      });
    } else if (kind === 'burst') {
      this._noiseBurst(now, 0.85, 'bandpass', 520 + Math.random() * 420, 0.2);
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.45);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.exponentialRampToValueAtTime(0.18, now + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
      osc.connect(env);
      env.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + 0.6);
    } else if (kind === 'snapshot') {
      this._noiseBurst(now, 0.045, 'highpass', 1200, 0.16);
      this._noiseBurst(now + 0.075, 0.075, 'bandpass', 760, 0.12);
    } else if (kind === 'open') {
      this._bell(90, now, 0.035, 0, this.sfxBus, 1.1);
    }
  }
}
