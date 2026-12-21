import {
  GALAXY_DURATION,
  GALAXY_BEAT as BEAT,
  IMPACT_CUES,
  beatTime,
} from './timeline.js';

const midiToHz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const clampGain = (value) => Math.max(0.0001, value);

function makeNoiseBuffer(ctx, seconds = 2.6) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function makeImpulse(ctx, seconds = 3.1, decay = 2.6) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
    }
  }
  return buffer;
}

/**
 * 星河篇 · 原创配乐《鎏金星河》
 * Engineered to the reference clip’s beat grid: 118 BPM, first kick 0.60 s,
 * 16th-note roll at 8.23 s, title hit at 13.31 s, final fade by 18.2 s.
 */
export class GalaxyAudio {
  constructor() {
    this.ctx = null;
    this.comp = null;
    this.master = null;
    this.analyser = null;
    this.timeData = null;
    this.noise = null;
    this.impulse = null;
    this.run = null;
    this.active = [];
    this.started = false;
    this.paused = false;
    this.muted = false;
    this.usingAudioClock = false;
    this.t0 = 0;
    this._wallStart = 0;
    this._pausedElapsed = 0;
    this._suspendTimer = 0;
  }

  get supported() {
    return Boolean(window.AudioContext || window.webkitAudioContext);
  }

  get time() {
    // The wall clock is the master timeline: it stays rock-solid at 60/120 fps
    // even if an OS audio device runs slower in headless / virtual environments.
    // Audio events are scheduled on the same zero using ctx.currentTime + lead.
    if (this.paused) return Math.max(0, this._pausedElapsed);
    return Math.max(0, performance.now() / 1000 - this._wallStart);
  }

  getLevel() {
    if (!this.analyser || !this.timeData) return 0;
    this.analyser.getFloatTimeDomainData(this.timeData);
    let sum = 0;
    for (let i = 0; i < this.timeData.length; i += 1) sum += this.timeData[i] * this.timeData[i];
    return Math.sqrt(sum / this.timeData.length);
  }

  debugState() {
    return {
      started: this.started,
      paused: this.paused,
      muted: this.muted,
      usingAudioClock: this.usingAudioClock,
      ctxState: this.ctx?.state || 'none',
      scheduledNodes: this.active.length,
      time: Number(this.time.toFixed(2)),
      level: Number(this.getLevel().toFixed(4)),
    };
  }

  async _ensureContext() {
    if (this.ctx) return true;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return false;
    const ctx = new AudioCtor({ latencyHint: 'interactive' });
    this.ctx = ctx;

    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -8;
    this.comp.knee.value = 16;
    this.comp.ratio.value = 5;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.16;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0.0001 : 0.82;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.timeData = new Float32Array(this.analyser.fftSize);

    this.comp.connect(this.master);
    this.master.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    this.noise = makeNoiseBuffer(ctx, 2.6);
    this.impulse = makeImpulse(ctx, 3.1, 2.6);
    return true;
  }

  async prepare() {
    try {
      const ready = await this._ensureContext();
      if (ready && this.ctx.state !== 'running') await this.ctx.resume();
      return ready && this.ctx.state === 'running';
    } catch (error) {
      console.warn('[STAR RIVER] Audio could not be prepared:', error);
      return false;
    }
  }

  async start() {
    this.stopSources();
    window.clearTimeout(this._suspendTimer);
    let ready = false;
    try {
      ready = await this.prepare();
    } catch (error) {
      console.warn('[STAR RIVER] Audio could not start:', error);
      ready = false;
    }

    this.started = true;
    this.paused = false;
    this._applyMaster();
    const contextRunning = ready && this.ctx && this.ctx.state === 'running';

    if (contextRunning) {
      this.usingAudioClock = true;
      this.t0 = this.ctx.currentTime + 0.08;
      this._wallStart = performance.now() / 1000 + 0.08;
      this._scheduleRun(this.t0);
    } else {
      this.usingAudioClock = false;
      this._wallStart = performance.now() / 1000 + 0.06;
    }
    this._pausedElapsed = 0;
  }

  async pause() {
    if (!this.started || this.paused) return;
    this._pausedElapsed = Math.max(0, performance.now() / 1000 - this._wallStart);
    this.paused = true;
    if (this.usingAudioClock && this.ctx?.state === 'running') {
      try {
        await this.ctx.suspend();
      } catch {
        /* ignore */
      }
    }
  }

  async resume() {
    if (!this.started || !this.paused) return;
    this.paused = false;
    this._wallStart = performance.now() / 1000 - this._pausedElapsed;
    if (this.usingAudioClock && this.ctx) {
      try {
        await this.ctx.resume();
      } catch {
        /* ignore */
      }
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    this._applyMaster();
    return this.muted;
  }

  _applyMaster() {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const target = this.muted ? 0.0001 : 0.82;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(target, now, 0.035);
  }

  stopSources() {
    const ctx = this.ctx;
    for (const node of this.active) {
      try {
        node.stop(0);
      } catch {
        /* already stopped */
      }
    }
    this.active = [];
    if (ctx && this.run) {
      const now = ctx.currentTime;
      for (const gain of [this.run.dry.gain, this.run.wet.gain]) {
        try {
          gain.cancelScheduledValues(now);
          gain.setTargetAtTime(0.0001, now, 0.02);
        } catch {
          /* ignore */
        }
      }
      try {
        this.run.send.disconnect();
      } catch {
        /* ignore */
      }
      this.run = null;
    }
  }

  stop() {
    this.stopSources();
    this.started = false;
    this.paused = false;
    if (this.ctx) {
      window.clearTimeout(this._suspendTimer);
      this._suspendTimer = window.setTimeout(() => {
        if (!this.started && this.ctx?.state === 'running') this.ctx.suspend().catch(() => {});
      }, 160);
    }
  }

  /** Gently silence the tail when the 18.2 s film ends on the master clock. */
  finish() {
    if (!this.ctx || !this.run) {
      this.started = false;
      return;
    }
    const ctx = this.ctx;
    const run = this.run;
    const nodes = this.active;
    this.run = null;
    this.active = [];
    this.started = false;
    this.paused = false;
    const now = ctx.currentTime;
    for (const gain of [run.dry.gain, run.wet.gain]) {
      try {
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(Math.max(0.0001, gain.value), now);
        gain.setTargetAtTime(0.0001, now, 0.06);
      } catch {
        /* ignore */
      }
    }
    window.setTimeout(() => {
      for (const node of nodes) {
        try {
          node.stop(0);
        } catch {
          /* already stopped */
        }
      }
      try {
        run.send.disconnect();
      } catch {
        /* ignore */
      }
    }, 280);
  }

  _track(node) {
    this.active.push(node);
    return node;
  }

  /* ----------------------------- graph helpers ----------------------------- */

  _bus(pan = 0, reverb = true, dry = true) {
    const ctx = this.ctx;
    const run = this.run;
    let output;
    if (ctx.createStereoPanner && pan) {
      output = ctx.createStereoPanner();
      output.pan.value = pan;
    } else {
      output = ctx.createGain();
      output.gain.value = 1;
    }
    if (dry) output.connect(run.dry);
    if (reverb) output.connect(run.send);
    return output;
  }

  _gainEnvelope(when, peak, attack, decay, destination, hold = 0) {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(clampGain(peak), when + Math.max(0.004, attack));
    if (hold > 0) gain.gain.setValueAtTime(clampGain(peak), when + attack + hold);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + attack + hold + decay);
    gain.connect(destination);
    return gain;
  }

  _noise(when, duration, { gain = 0.1, attack = 0.005, pan = 0, filterType = 'highpass', frequency = 6000, q = 0.7, reverb = false, sweepTo = null, loop = false, hold = 0, destination = null } = {}) {
    const ctx = this.ctx;
    const bus = destination || this._bus(pan, reverb, true);
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(frequency, when);
    if (sweepTo) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, sweepTo), when + duration * 0.92);
    }
    filter.Q.value = q;
    const envelope = this._gainEnvelope(when, gain, attack, Math.max(0.02, duration - attack - hold), bus, hold);
    source.connect(filter);
    filter.connect(envelope);
    const offset = Math.random() * 1.6;
    source.start(when, offset);
    source.stop(when + duration + 0.08);
    this._track(source);
    return source;
  }

  /* ------------------------------- instruments ------------------------------ */

  _kick(when, strength = 1, tone = 1) {
    const ctx = this.ctx;
    const out = this._bus(0, false, true);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165 * tone, when);
    osc.frequency.exponentialRampToValueAtTime(46 * tone, when + 0.13);
    const env = this._gainEnvelope(when, 0.9 * strength, 0.008, 0.4, out);
    osc.connect(env);
    osc.start(when);
    osc.stop(when + 0.46);
    this._track(osc);
    this._noise(when, 0.035, {
      gain: 0.11 * strength,
      attack: 0.002,
      filterType: 'highpass',
      frequency: 1600,
      destination: out,
    });
  }

  _hat(when, gain = 0.075, open = false, pan = 0) {
    this._noise(when, open ? 0.19 : 0.05, {
      gain,
      attack: 0.003,
      pan,
      filterType: 'highpass',
      frequency: open ? 6800 : 7800,
      reverb: true,
    });
  }

  _clap(when, gain = 0.18, pan = 0) {
    const bus = this._bus(pan, true, true);
    for (const [offset, scale] of [
      [0, 0.65],
      [0.014, 0.45],
      [0.028, 0.35],
    ]) {
      this._noise(when + offset, 0.045, {
        gain: gain * scale,
        attack: 0.002,
        filterType: 'bandpass',
        frequency: 1550,
        q: 0.85,
        destination: bus,
      });
    }
    this._noise(when, 0.2, {
      gain: gain * 0.6,
      attack: 0.004,
      filterType: 'bandpass',
      frequency: 1300,
      q: 0.7,
      destination: bus,
    });
  }

  _bass(when, midi, duration, gain = 0.13) {
    const ctx = this.ctx;
    const out = this._bus(0, false, true);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(midiToHz(midi), when);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(gain, when + 0.025);
    env.gain.setValueAtTime(gain, when + Math.max(0.04, duration * 0.62));
    env.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    osc.connect(filter);
    filter.connect(env);
    env.connect(out);
    osc.start(when);
    osc.stop(when + duration + 0.04);
    this._track(osc);
  }

  _pluck(when, midi, gain = 0.035, pan = 0, duration = 0.55) {
    const ctx = this.ctx;
    const out = this._bus(pan, true, true);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, when);
    filter.frequency.exponentialRampToValueAtTime(900, when + duration);
    filter.Q.value = 1.2;
    filter.connect(out);
    for (const [ratio, amp, type] of [
      [1, 1, 'triangle'],
      [2.005, 0.24, 'sine'],
    ]) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = midiToHz(midi) * ratio;
      const env = this._gainEnvelope(when, gain * amp, 0.006, duration, filter);
      osc.connect(env);
      osc.start(when);
      osc.stop(when + duration + 0.05);
      this._track(osc);
    }
  }

  _bell(when, midi, gain = 0.055, pan = 0, duration = 1.8) {
    const ctx = this.ctx;
    const out = this._bus(pan, true, true);
    const freq = midiToHz(midi);
    for (const [ratio, amp, decay] of [
      [1, 1, 1],
      [2.004, 0.27, 0.6],
      [3.99, 0.07, 0.36],
    ]) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq * ratio;
      const env = this._gainEnvelope(when, gain * amp, 0.008, duration * decay, out);
      osc.connect(env);
      osc.start(when);
      osc.stop(when + duration * decay + 0.06);
      this._track(osc);
    }
  }

  _pad(when, notes, duration, gain = 0.045, cutoff = 950) {
    const ctx = this.ctx;
    const out = this._bus(0, true, true);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff * 0.65, when);
    filter.frequency.linearRampToValueAtTime(cutoff, when + Math.min(1.0, duration * 0.45));
    filter.Q.value = 0.45;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(gain, when + Math.min(0.65, duration * 0.32));
    env.gain.setValueAtTime(gain, when + Math.max(0.7, duration - 0.62));
    env.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    filter.connect(env);
    env.connect(out);

    notes.forEach((midi, index) => {
      for (const [ratio, type, amp] of [
        [1.001, 'triangle', 0.5],
        [0.999, 'sine', 0.55],
        [2.003, 'sine', 0.1],
      ]) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = midiToHz(midi) * ratio;
        const voiceGain = ctx.createGain();
        voiceGain.gain.value = amp;
        osc.connect(voiceGain);
        voiceGain.connect(filter);
        const start = when + index * 0.035;
        osc.start(start);
        osc.stop(when + duration + 0.1);
        this._track(osc);
      }
    });
  }

  _impact(when, strength = 1, lowMidi = 38) {
    const ctx = this.ctx;
    const dry = this._bus(0, false, true);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, when);
    osc.frequency.exponentialRampToValueAtTime(27, when + 0.68);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(0.72 * strength, when + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, when + 1.25);
    osc.connect(env);
    env.connect(dry);
    osc.start(when);
    osc.stop(when + 1.3);
    this._track(osc);

    this._noise(when, 1.05, {
      gain: 0.34 * strength,
      attack: 0.008,
      filterType: 'lowpass',
      frequency: 420,
      sweepTo: 90,
      q: 0.5,
      destination: dry,
    });
    const tail = this._bass(when + 0.02, lowMidi, 1.0, 0.16 * strength);

    // A soft uplift chord gives each hit a warm halo rather than only a thud.
    const bus = this._bus(0, true, true);
    const shimmer = ctx.createBiquadFilter();
    shimmer.type = 'bandpass';
    shimmer.frequency.value = 620;
    shimmer.Q.value = 0.5;
    const shEnv = this._gainEnvelope(when, 0.055 * strength, 0.035, 0.7, bus);
    shimmer.connect(shEnv);
    for (const midi of [lowMidi + 12, lowMidi + 19]) {
      const tone = ctx.createOscillator();
      tone.type = 'triangle';
      tone.frequency.value = midiToHz(midi);
      tone.connect(shimmer);
      tone.start(when);
      tone.stop(when + 0.9);
      this._track(tone);
    }
    return tail;
  }

  _crash(when, gain = 0.22, duration = 2.0, pan = 0) {
    this._noise(when, duration, {
      gain,
      attack: 0.006,
      pan,
      filterType: 'highpass',
      frequency: 4300,
      q: 0.5,
      reverb: true,
    });
  }

  _riser(when, duration, gain = 0.2) {
    this._noise(when, duration + 0.07, {
      gain,
      attack: duration * 0.92,
      hold: 0.01,
      filterType: 'bandpass',
      frequency: 380,
      sweepTo: 5200,
      q: 1.15,
      reverb: true,
    });
    const ctx = this.ctx;
    const out = this._bus(0, true, true);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(170, when);
    osc.frequency.exponentialRampToValueAtTime(680, when + duration);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(500, when);
    filter.frequency.exponentialRampToValueAtTime(2600, when + duration);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.exponentialRampToValueAtTime(gain * 0.17, when + duration * 0.95);
    env.gain.exponentialRampToValueAtTime(0.0001, when + duration + 0.09);
    osc.connect(filter);
    filter.connect(env);
    env.connect(out);
    osc.start(when);
    osc.stop(when + duration + 0.12);
    this._track(osc);
  }

  _whoosh(when, duration, gain = 0.16, down = false) {
    this._noise(when, duration, {
      gain,
      attack: down ? 0.04 : duration * 0.55,
      hold: down ? 0.04 : 0.03,
      filterType: 'bandpass',
      frequency: down ? 4200 : 420,
      sweepTo: down ? 320 : 4600,
      q: 0.9,
      reverb: true,
    });
  }

  /* -------------------------------- score --------------------------------- */

  _chordAt(t) {
    const chords = [
      { start: 0.5, end: 2.2, root: 38, notes: [50, 57, 62, 65, 69] },
      { start: 2.2, end: 4.15, root: 34, notes: [46, 53, 58, 62, 65] },
      { start: 4.15, end: 5.85, root: 41, notes: [41, 53, 57, 60, 65] },
      { start: 5.85, end: 8.2, root: 36, notes: [48, 55, 60, 64, 67] },
      { start: 8.2, end: 10.45, root: 38, notes: [50, 57, 62, 65, 69] },
      { start: 10.45, end: 12.0, root: 34, notes: [46, 53, 58, 62, 65] },
      { start: 12.0, end: 13.3, root: 36, notes: [48, 55, 60, 64, 67, 72] },
      { start: 13.3, end: 15.45, root: 41, notes: [53, 57, 60, 65, 69, 72] },
      { start: 15.45, end: 16.87, root: 36, notes: [48, 55, 60, 64, 67, 72] },
      { start: 16.87, end: 18.2, root: 38, notes: [50, 57, 62, 64, 65, 69] },
    ];
    return chords.find((chord) => t >= chord.start && t < chord.end) || chords[chords.length - 1];
  }

  _scheduleRun(t0) {
    const ctx = this.ctx;
    const when = (offset) => t0 + offset;

    // Per-run bus so replay cleanly kills every scheduled voice and tail.
    const dry = ctx.createGain();
    dry.gain.value = 1;
    dry.connect(this.comp);
    const convolver = ctx.createConvolver();
    convolver.buffer = this.impulse;
    const wet = ctx.createGain();
    wet.gain.value = 0.36;
    convolver.connect(wet);
    wet.connect(this.comp);
    const send = ctx.createGain();
    send.gain.value = 1;
    send.connect(convolver);
    this.run = { dry, wet, send, reverb: convolver };

    // End fade — matched to the reference clip’s 17.5 → 18.1 s audio decay.
    dry.gain.setValueAtTime(1, when(17.55));
    dry.gain.linearRampToValueAtTime(0.0001, when(GALAXY_DURATION));
    wet.gain.setValueAtTime(0.36, when(17.6));
    wet.gain.linearRampToValueAtTime(0.0001, when(GALAXY_DURATION + 0.08));

    /* ------------------------------- pads -------------------------------- */
    const chords = [
      { start: 0.5, dur: 1.75, notes: [50, 57, 62, 65, 69], gain: 0.026, cutoff: 700 },
      { start: 2.2, dur: 1.95, notes: [46, 53, 58, 62, 65], gain: 0.03, cutoff: 780 },
      { start: 4.15, dur: 1.7, notes: [41, 53, 57, 60, 65], gain: 0.028, cutoff: 820 },
      { start: 5.85, dur: 2.35, notes: [48, 55, 60, 64, 67], gain: 0.04, cutoff: 900 },
      { start: 8.2, dur: 2.25, notes: [50, 57, 62, 65, 69, 74], gain: 0.037, cutoff: 1450 },
      { start: 10.45, dur: 1.55, notes: [46, 53, 58, 62, 65, 70], gain: 0.034, cutoff: 1350 },
      { start: 12.0, dur: 1.3, notes: [48, 55, 60, 64, 67, 72], gain: 0.046, cutoff: 1650 },
      { start: 13.3, dur: 2.15, notes: [53, 57, 60, 65, 69, 72, 77], gain: 0.052, cutoff: 1850 },
      { start: 15.45, dur: 1.42, notes: [48, 55, 60, 64, 67, 72], gain: 0.044, cutoff: 1650 },
      { start: 16.87, dur: 1.35, notes: [50, 57, 62, 64, 65, 69, 74], gain: 0.047, cutoff: 1500 },
    ];
    chords.forEach((chord) => this._pad(when(chord.start), chord.notes, chord.dur, chord.gain, chord.cutoff));

    // Warm sub notes anchored to the chord bed.
    this._bass(when(0.55), 38, 1.5, 0.085);
    this._bass(when(2.2), 34, 1.8, 0.08);
    this._bass(when(4.15), 41, 1.55, 0.08);
    this._bass(when(5.85), 36, 2.15, 0.085);
    this._bass(when(8.2), 38, 2.05, 0.12);
    this._bass(when(10.45), 34, 1.45, 0.11);
    this._bass(when(12.0), 36, 1.15, 0.12);
    this._bass(when(13.3), 41, 2.0, 0.13);
    this._bass(when(15.45), 36, 1.3, 0.115);
    this._bass(when(16.87), 38, 1.25, 0.115);

    /* --------------------------- intro sparkles --------------------------- */
    this._whoosh(when(0.02), 0.55, 0.1, false);
    this._bell(when(0.14), 86, 0.06, 0.1, 2.0);
    this._bell(when(0.38), 93, 0.04, -0.25, 1.7);
    this._bell(when(0.62), 98, 0.035, 0.3, 2.2);
    this._whoosh(when(0.82), 0.62, 0.14, false);
    this._whoosh(when(1.92), 0.58, 0.13, false);
    this._riser(when(0.12), 0.45, 0.08);
    this._riser(when(6.12), 2.08, 0.23);
    this._riser(when(12.12), 1.17, 0.17);
    this._whoosh(when(4.45), 1.35, 0.16, true);
    this._whoosh(when(7.72), 0.5, 0.13, false);

    // Dotted arpeggio during the portal → gold-cone launch scene (8th notes).
    const introNotes = [86, 89, 93, 91, 88, 86, 84, 81, 84, 86, 89, 93, 96, 93, 91, 88];
    for (let i = 0; i < 21; i += 1) {
      const t = 0.24 + i * 0.255;
      if (t > 5.6) break;
      this._bell(when(t), introNotes[i % introNotes.length], 0.022 + (i % 4 === 0 ? 0.01 : 0), i % 2 ? 0.36 : -0.36, 1.5);
    }

    /* ----------------------- kicks, claps, hats, bass ---------------------- */
    for (let k = 0; k <= 10; k += 1) {
      const t = beatTime(k);
      this._kick(when(t), 0.76 - k * 0.012);
      if (k >= 2 && (k % 4 === 1 || k % 4 === 3)) this._clap(when(t), 0.14, k % 2 ? 0.12 : -0.12);
      this._hat(when(t + BEAT * 0.5), 0.066, k % 4 === 3, k % 2 ? 0.18 : -0.18);
      this._hat(when(t + BEAT * 0.75), 0.032, false, k % 2 ? -0.25 : 0.25);
      this._bass(when(t), this._chordAt(t).root, BEAT * 0.82, 0.12);
    }

    // Quiet breakdown heartbeat while the tree is being woven.
    for (const k of [11.5, 12.5, 13.5, 14.5]) {
      const t = beatTime(k);
      this._kick(when(t), 0.25, 0.82);
      this._hat(when(t + BEAT * 0.5), 0.028, false, 0);
    }
    this._whoosh(when(5.6), 2.4, 0.07, false);

    // Drop roll: 16th-note snare/kick build from beat 15.0 to 16.75.
    for (let s = 0; s < 8; s += 1) {
      const t = beatTime(15 + s * 0.25);
      const strength = 0.66 + s * 0.035;
      this._kick(when(t), strength);
      this._hat(when(t + 0.02), 0.04, false, s % 2 ? 0.2 : -0.2);
    }

    for (let k = 17; k <= 33; k += 1) {
      const t = beatTime(k);
      const late = k >= 29;
      this._kick(when(t), late ? 0.86 : 0.94);
      if (k % 4 === 1 || k % 4 === 3) this._clap(when(t), late ? 0.11 : 0.18, k % 2 ? 0.12 : -0.12);
      this._hat(when(t + BEAT * 0.5), late ? 0.07 : 0.09, k % 4 === 3, k % 2 ? 0.18 : -0.18);
      this._hat(when(t + BEAT * 0.75), late ? 0.038 : 0.05, false, k % 2 ? -0.25 : 0.25);
      if (k % 4 === 2 || k % 4 === 0) this._hat(when(t + BEAT * 0.25), 0.035, false, 0.3);
      const chord = this._chordAt(t);
      this._bass(when(t), chord.root, BEAT * 0.56, 0.14);
      this._bass(when(t + BEAT * 0.5), chord.root + (k % 2 ? 7 : 12), BEAT * 0.36, 0.076);
    }

    // 16th-note plucks — the shimmering “star rain” after the drop.
    const arpPattern = [0, 2, 1, 3, 2, 4, 3, 1, 4, 2, 3, 5, 4, 2, 1, 3];
    for (let s = 0; s < 76; s += 1) {
      const t = beatTime(15) + s * (BEAT * 0.25);
      if (t >= 17.92) break;
      const chord = this._chordAt(t);
      const tones = chord.notes;
      const index = arpPattern[s % arpPattern.length] % tones.length;
      let midi = tones[index] + 24;
      if (midi > 96) midi -= 12;
      if (s % 8 === 0) midi += 12;
      const taper = t > 17.35 ? 0.55 : 1;
      this._pluck(when(t), midi, 0.028 * taper, Math.sin(s * 1.9) * 0.48, 0.46);
    }

    // Celestial answer motif once the hero title arrives.
    const motif = [89, 93, 96, 93, 91, 89, 86, 89, 93, 96, 98, 96, 93, 91, 89, 93];
    for (let i = 0; i < 16; i += 1) {
      const t = 13.83 + i * 0.255;
      if (t > 17.85) break;
      const fade = t > 17.35 ? 0.6 : 1;
      this._bell(when(t), motif[i], 0.034 * fade, i % 2 ? 0.35 : -0.35, 1.65);
    }

    // Crystal chandelier accent around the first drop’s airy lift.
    for (const [offset, midis] of [
      [9.752, [96, 100, 103]],
      [10.0, [98, 103, 108]],
      [13.82, [101, 96, 93]],
    ]) {
      midis.forEach((midi, i) => this._bell(when(offset + i * 0.055), midi, 0.025, i === 0 ? -0.3 : 0.3, 2.1));
    }

    /* ------------------------------ impacts ------------------------------- */
    const lowByCue = [38, 38, 41, 36, 36, 38];
    IMPACT_CUES.forEach((cue, index) => {
      this._impact(when(cue.t), cue.strength, lowByCue[index] ?? 38);
      if (index === 0) this._crash(when(cue.t), 0.11, 1.25, 0.15);
      if (index === 1) this._crash(when(cue.t), 0.23, 2.1, 0);
      if (index === 2) {
        this._crash(when(cue.t), 0.21, 2.25, 0);
        this._crash(when(cue.t + 0.08), 0.08, 1.6, 0.45);
      }
      if (index >= 3) this._crash(when(cue.t), 0.09, 1.15, index % 2 ? 0.3 : -0.3);
    });

    // Final sparkle ribbon into the fade.
    for (let i = 0; i < 6; i += 1) {
      this._bell(when(17.43 + i * 0.09), [93, 96, 98, 101, 105, 110][i], 0.038 - i * 0.003, i % 2 ? 0.4 : -0.4, 1.9);
    }
  }
}
