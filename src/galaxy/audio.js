/**
 * 星河篇 · 圣诞背景音乐
 *
 * The chapter now plays the supplied Mariah Carey track instead of a
 * beat-synthesised score.  It is bundled as a data URL so the single-file
 * build stays offline, and the visual timeline is intentionally NOT beat
 * matched — it simply runs alongside the complete song and finishes with it.
 */

import galaxySongUrl from '../assets/galaxy-christmas-bgm.mp3?url';

const VOLUME = 0.62;
const FALLBACK_DURATION = 50.273;

export class GalaxyAudio {
  constructor() {
    this.audio = null;
    this.started = false;
    this.paused = false;
    this.muted = false;
    this.usingAudioClock = false;
    this._fallbackStart = 0;
    this._fallbackElapsed = 0;
    this._fadeTimer = 0;
  }

  get duration() {
    const value = this.audio?.duration;
    return Number.isFinite(value) && value > 0 ? value : FALLBACK_DURATION;
  }

  get time() {
    if (!this.started) return 0;
    if (this.usingAudioClock && this.audio) {
      return Math.min(this.duration, Math.max(0, this.audio.currentTime || 0));
    }
    if (this.paused) return Math.min(this.duration, Math.max(0, this._fallbackElapsed));
    return Math.min(this.duration, Math.max(0, performance.now() / 1000 - this._fallbackStart));
  }

  _ensure() {
    if (this.audio) return;
    const audio = new Audio(galaxySongUrl);
    audio.preload = 'auto';
    audio.playsInline = true;
    audio.loop = false;
    audio.volume = 0.0001;
    audio.setAttribute('aria-hidden', 'true');
    this.audio = audio;
  }

  _clearFade() {
    if (this._fadeTimer) {
      window.clearInterval(this._fadeTimer);
      this._fadeTimer = 0;
    }
  }

  _fadeTo(target, seconds, stopAtEnd = false) {
    this._clearFade();
    const audio = this.audio;
    if (!audio) return;
    const from = audio.volume;
    const startedAt = performance.now();
    const duration = Math.max(24, seconds * 1000);
    this._fadeTimer = window.setInterval(() => {
      const p = Math.min(1, (performance.now() - startedAt) / duration);
      audio.volume = Math.max(0.0001, Math.min(1, from + (target - from) * p));
      if (p >= 1) {
        this._clearFade();
        if (stopAtEnd) audio.pause();
      }
    }, 30);
  }

  /** Called synchronously inside the click gesture that opens 星河篇. */
  async prepare() {
    this._ensure();
    try {
      this.audio.load();
    } catch {
      /* ignore */
    }
    return true;
  }

  async start() {
    this._ensure();
    this._clearFade();
    this.started = true;
    this.paused = false;
    this.usingAudioClock = false;
    this._fallbackElapsed = 0;
    const audio = this.audio;
    audio.pause();
    try {
      audio.currentTime = 0;
    } catch {
      /* metadata may still be loading */
    }
    audio.volume = 0.0001;
    audio.muted = this.muted;
    try {
      await audio.play();
      this.usingAudioClock = true;
      this._fallbackStart = performance.now() / 1000;
      this._fadeTo(VOLUME, 0.8);
    } catch (error) {
      // Autoplay refusal: keep the visual show moving on a wall clock.  The
      // sound button calls replay(), which is a fresh user gesture and retries.
      this.usingAudioClock = false;
      this._fallbackStart = performance.now() / 1000;
      console.warn('[STAR RIVER] Background music could not start:', error);
    }
  }

  async pause() {
    if (!this.started || this.paused) return;
    const elapsed = this.time;
    this.paused = true;
    this._fallbackElapsed = elapsed;
    this._clearFade();
    if (this.audio && this.usingAudioClock) {
      this.audio.pause();
    }
  }

  async resume() {
    if (!this.started || !this.paused) return;
    this.paused = false;
    if (this.usingAudioClock && this.audio) {
      try {
        await this.audio.play();
      } catch (error) {
        console.warn('[STAR RIVER] Background music could not resume:', error);
      }
    } else {
      this._fallbackStart = performance.now() / 1000 - this._fallbackElapsed;
    }
  }

  /** Jump the paused/playing track to a specific second (used by debug seek). */
  seek(seconds) {
    if (!this.audio) return;
    const target = Math.max(0, Math.min(this.duration, seconds));
    try {
      this.audio.currentTime = target;
    } catch {
      /* ignore */
    }
    this._fallbackElapsed = target;
    this._fallbackStart = performance.now() / 1000 - target;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.audio) this.audio.muted = this.muted;
    return this.muted;
  }

  /** Used only by QA to check the element state without reaching into private fields. */
  getState() {
    const audio = this.audio;
    return {
      started: this.started,
      paused: this.paused,
      muted: this.muted,
      usingAudioClock: this.usingAudioClock,
      ctxState: !this.started ? 'none' : this.paused ? 'suspended' : 'running',
      time: Number(this.time.toFixed(3)),
      duration: Number(this.duration.toFixed(3)),
      currentTime: audio ? Number((audio.currentTime || 0).toFixed(3)) : 0,
      volume: audio ? Number((audio.volume || 0).toFixed(3)) : 0,
      readyState: audio?.readyState ?? 0,
      elementPaused: audio?.paused ?? true,
      elementMuted: audio?.muted ?? false,
      error: audio?.error?.message || null,
    };
  }

  debugState() {
    return this.getState();
  }

  /** Gently end the track when the chapter finishes (or when the stage closes). */
  finish() {
    this._clearFade();
    this.started = false;
    this.paused = false;
    this.usingAudioClock = false;
    if (this.audio) {
      this.audio.volume = 0.0001;
      this.audio.pause();
    }
  }

  stop() {
    this._clearFade();
    this.started = false;
    this.paused = false;
    this.usingAudioClock = false;
    this._fallbackElapsed = 0;
    if (this.audio) {
      this.audio.pause();
      this.audio.volume = 0.0001;
      try {
        this.audio.currentTime = 0;
      } catch {
        /* ignore */
      }
    }
  }
}
