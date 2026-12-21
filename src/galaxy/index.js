import { GalaxyAudio } from './audio.js';
import { createGalaxyVisuals } from './visuals.js';
import {
  GALAXY_DURATION,
  GALAXY_SONG_DURATION,
  PHASES,
  TITLE_START,
  clamp01,
  impactEnvelope,
  kickEnvelope,
  phaseAt,
} from './timeline.js';

const pad2 = (value) => String(value).padStart(2, '0');

/**
 * 星河篇 —— an isolated, lazily-created second scene.
 * The five-scene NOËL experience stays untouched underneath; entering this
 * chapter pauses its renderer/sound, then places everything exactly as it was
 * when the visitor returns.
 */
export class GalaxyExperience {
  constructor({ onOpen, onClose, onToast } = {}) {
    this.onOpen = onOpen;
    this.onClose = onClose;
    this.onToast = onToast;

    this.root = document.getElementById('galaxy-experience');
    this.canvas = document.getElementById('galaxy-canvas');
    this.copy = document.getElementById('galaxy-copy');
    this.top = this.root.querySelector('.galaxy__top');
    this.hud = this.root.querySelector('.galaxy__hud');
    this.backButton = document.getElementById('galaxy-back');
    this.soundButton = document.getElementById('galaxy-sound');
    this.pauseButton = document.getElementById('galaxy-pause');
    this.replayButton = document.getElementById('galaxy-replay');
    this.phaseNo = document.getElementById('galaxy-phase-no');
    this.phaseName = document.getElementById('galaxy-phase-name');
    this.phaseEn = document.getElementById('galaxy-phase-en');
    this.progressFill = document.getElementById('galaxy-progress-fill');
    this.timeLabel = document.getElementById('galaxy-time');
    this.timeTotal = document.getElementById('galaxy-time-total');
    this.status = document.getElementById('galaxy-status');
    this.pauseIcon = this.pauseButton.querySelector('.g-icon--pause');
    this.playIcon = this.pauseButton.querySelector('.g-icon--play');
    this.pauseLabel = this.pauseButton.querySelector('.g-btn__label');

    this.audio = new GalaxyAudio();
    this.visuals = null;
    this.backgroundNodes = [];
    this.previousFocus = null;
    this.isOpen = false;
    this.isEnded = false;
    this.isPaused = false;
    this.isRestarting = false;
    this.autoPaused = false;
    this.debugTime = null;
    this.debugPaused = false;
    this.rafId = 0;
    this.idleTimer = 0;
    this.closeTimer = 0;
    this.phaseIndex = -1;
    this.titleVisible = false;
    this.dpr = 1;
    this.active = false;
    this.duration = GALAXY_SONG_DURATION;
    this._updateDurationUI();

    this._frame = this._frame.bind(this);
    this._bind();
  }

  /* --------------------------------- events -------------------------------- */

  _updateDurationUI() {
    if (this.timeTotal) this.timeTotal.textContent = `/ ${this.duration.toFixed(1)} s`;
  }

  _bind() {
    this.backButton.addEventListener('click', () => this.close());
    this.soundButton.addEventListener('click', () => this.toggleSound());
    this.pauseButton.addEventListener('click', () => this.togglePause());
    this.replayButton.addEventListener('click', () => this.replay());

    this.root.addEventListener('pointermove', () => this._wakeUI(), { passive: true });
    this.root.addEventListener('pointerdown', () => this._wakeUI(), { passive: true });
    this.root.addEventListener('wheel', (event) => event.preventDefault(), { passive: false });

    window.addEventListener('keydown', (event) => this._onKeyDown(event), true);
    window.addEventListener('resize', () => {
      if (this.isOpen) this._handleResize();
    }, { passive: true });

    document.addEventListener('visibilitychange', () => {
      if (!this.isOpen) return;
      if (document.hidden) {
        if (!this.isPaused && !this.isEnded && this.debugTime == null) {
          this.autoPaused = true;
          this._setPaused(true, true);
        }
      } else if (this.autoPaused) {
        this.autoPaused = false;
        this._setPaused(false, true);
      }
    });
  }

  _onKeyDown(event) {
    if (!this.isOpen) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      event.stopPropagation();
      this.togglePause();
      return;
    }
    if (key === 'm') {
      event.preventDefault();
      event.stopPropagation();
      this.toggleSound();
    } else if (key === 'r') {
      event.preventDefault();
      event.stopPropagation();
      this.replay();
    } else if (key === 'p') {
      event.preventDefault();
      event.stopPropagation();
      this.togglePause();
    }
  }

  /* ------------------------------- lifecycle ------------------------------- */

  _setBackgroundInert(inert) {
    if (inert) {
      this.backgroundNodes = Array.from(
        document.querySelectorAll('.site-header, #story, .chapter-rail, .scroll-cue, .action-dock'),
      );
      this._inertState = this.backgroundNodes.map((node) => ({
        node,
        inert: node.inert,
        ariaHidden: node.getAttribute('aria-hidden'),
      }));
      this.backgroundNodes.forEach((node) => {
        node.inert = true;
        node.setAttribute('aria-hidden', 'true');
      });
    } else if (this._inertState) {
      this._inertState.forEach(({ node, inert, ariaHidden }) => {
        node.inert = inert;
        if (ariaHidden == null) node.removeAttribute('aria-hidden');
        else node.setAttribute('aria-hidden', ariaHidden);
      });
      this._inertState = null;
      this.backgroundNodes = [];
    }
  }

  async open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.isEnded = false;
    this.isPaused = false;
    this.isRestarting = true;
    this.debugTime = null;
    this.debugPaused = false;
    this.autoPaused = false;
    this.previousFocus = document.activeElement;
    window.clearTimeout(this.closeTimer);

    document.body.classList.add('is-galaxy-mode');
    document.documentElement.classList.add('is-galaxy-mode');
    this.root.hidden = false;
    this.root.classList.remove('is-idle', 'is-ended', 'is-paused', 'is-open');
    this.root.classList.add('is-entering');
    this.root.setAttribute('aria-busy', 'true');
    this.copy.classList.remove('is-visible');
    this.copy.setAttribute('aria-hidden', 'true');
    this.titleVisible = false;
    this.phaseIndex = -1;
    this._setBackgroundInert(true);
    this.onOpen?.();

    // Kick off the AudioContext unlock synchronously inside the click gesture,
    // before awaiting the lazy WebGL scene build.
    const audioPrepare = this.audio.prepare();

    try {
      await this._ensureVisuals();
      if (!this.isOpen) return;
      this._handleResize();
      await audioPrepare;
      if (!this.isOpen) return;
      await this.audio.start();
      if (!this.isOpen) return;
      this.duration = Math.max(GALAXY_DURATION, this.audio.duration || GALAXY_SONG_DURATION);
      this._updateDurationUI();
    } catch (error) {
      console.error('[STAR RIVER] Failed to open:', error);
      this.onToast?.('星河篇启动失败，请再试一次');
      this.close();
      return;
    }

    this.isRestarting = false;
    this.soundButton.classList.toggle('is-off', this.audio.muted);
    this.soundButton.setAttribute('aria-pressed', this.audio.muted ? 'false' : 'true');
    this.soundButton.setAttribute('aria-label', this.audio.muted ? '开启星河篇声音' : '关闭星河篇声音');
    this._updatePauseUI();
    this.root.setAttribute('aria-busy', 'false');
    this.root.classList.remove('is-entering');
    // Force a style flush so the opacity transition starts from zero.
    void this.root.offsetWidth;
    this.root.classList.add('is-open');
    this._writeUI(0);
    this._wakeUI();
    this.backButton.focus({ preventScroll: true });
    this.onToast?.('星河篇开演 · 建议佩戴耳机，圣诞乐章正在响起', 3600);
    if (this.audio.usingAudioClock) {
      this.status.textContent = '星河篇开始，声音已开启。按空格暂停，R 键重播，Esc 返回。';
    } else {
      this.status.textContent = '星河篇开始，当前为静音播放。点击声音按钮可重试开启配乐。';
    }
    if (!this.rafId) this.rafId = requestAnimationFrame(this._frame);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.isEnded = false;
    this.isPaused = false;
    this.isRestarting = false;
    this.autoPaused = false;
    this.debugTime = null;
    this.debugPaused = false;
    window.clearTimeout(this.idleTimer);
    window.clearTimeout(this.closeTimer);
    this.audio.stop();
    this.root.classList.remove('is-open', 'is-idle', 'is-ended', 'is-paused');
    this.root.setAttribute('aria-hidden', 'false');
    this.root.setAttribute('aria-busy', 'false');
    document.body.classList.remove('is-galaxy-mode');
    document.documentElement.classList.remove('is-galaxy-mode');
    const cursorEl = document.getElementById('cursor');
    if (cursorEl) cursorEl.style.visibility = '';
    this._setBackgroundInert(false);
    this.onClose?.();
    const previous = this.previousFocus;
    if (previous && typeof previous.focus === 'function' && previous.isConnected) {
      previous.focus({ preventScroll: true });
    }
    this.closeTimer = window.setTimeout(() => {
      if (!this.isOpen) this.root.hidden = true;
    }, 680);
  }

  async replay() {
    if (!this.isOpen) return;
    window.clearTimeout(this.idleTimer);
    this.isRestarting = true;
    this.isEnded = false;
    this.isPaused = false;
    this.autoPaused = false;
    this.debugTime = null;
    this.debugPaused = false;
    this.root.classList.remove('is-ended', 'is-paused', 'is-idle');
    this.copy.classList.remove('is-visible');
    this.copy.setAttribute('aria-hidden', 'true');
    this.titleVisible = false;
    this.phaseIndex = -1;
    this._updatePauseUI();
    try {
      await this.audio.start();
      this.duration = Math.max(GALAXY_DURATION, this.audio.duration || GALAXY_SONG_DURATION);
      this._updateDurationUI();
    } catch (error) {
      console.warn('[STAR RIVER] Replay audio failed:', error);
    }
    this.isRestarting = false;
    this.soundButton.classList.toggle('is-off', this.audio.muted);
    this._writeUI(0);
    this._wakeUI();
    this.status.textContent = '星河重演。';
    if (!this.rafId) this.rafId = requestAnimationFrame(this._frame);
  }

  async _setPaused(paused, silent = false) {
    if (!this.isOpen || this.isEnded) return;
    if (this.isPaused === paused) return;
    this.isPaused = paused;
    this.root.classList.toggle('is-paused', paused);
    this._wakeUI();
    if (paused) await this.audio.pause();
    else await this.audio.resume();
    this._updatePauseUI();
    if (!paused) this._resetIdleTimer();
    if (!silent) {
      this.status.textContent = paused ? '已暂停。按空格或继续按钮恢复。' : '继续播放。';
    }
  }

  async togglePause() {
    if (!this.isOpen) return;
    if (this.isEnded) {
      await this.replay();
      return;
    }
    if (this.debugTime != null) {
      this.debugTime = null;
      this.debugPaused = false;
      await this.audio.resume();
      this.isPaused = false;
      this._updatePauseUI();
      this._wakeUI();
      return;
    }
    await this._setPaused(!this.isPaused);
  }

  toggleSound() {
    if (!this.isOpen) return;
    // If the browser blocked the first unlock, a click is a new gesture: retry
    // from the top with sound instead of silently toggling nothing.
    if (!this.audio.usingAudioClock) {
      this.audio.muted = false;
      this.replay();
      return;
    }
    const muted = this.audio.toggleMute();
    this.soundButton.classList.toggle('is-off', muted);
    this.soundButton.setAttribute('aria-pressed', muted ? 'false' : 'true');
    this.soundButton.setAttribute('aria-label', muted ? '开启星河篇声音' : '关闭星河篇声音');
    this._wakeUI();
    this.status.textContent = muted ? '声音已关闭。' : '声音已开启。';
  }

  /* ------------------------------- rendering ------------------------------- */

  _computeDpr(width, height) {
    const small = width <= 820;
    const budget = small ? 2_400_000 : 4_400_000;
    const cap = small ? 1.5 : 1.75;
    return Math.min(cap, Math.max(0.85, Math.sqrt(budget / Math.max(1, width * height))));
  }

  async _ensureVisuals() {
    if (this.visuals) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.dpr = this._computeDpr(width, height);
    const mobile = width <= 820 || (window.matchMedia('(pointer: coarse)').matches && width < 1024);
    this.visuals = createGalaxyVisuals({
      canvas: this.canvas,
      pixelRatio: this.dpr,
      mobile,
    });
    this.visuals.resize(width, height, this.dpr);
  }

  _handleResize() {
    if (!this.visuals) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.dpr = this._computeDpr(width, height);
    this.visuals.resize(width, height, this.dpr);
  }

  _frame(now) {
    if (!this.isOpen) {
      this.rafId = 0;
      return;
    }
    this.rafId = requestAnimationFrame(this._frame);
    if (this.isRestarting || !this.visuals) return;

    const rawTime =
      this.debugTime != null ? this.debugTime : this.isEnded ? this.duration : this.audio.time;
    if (
      this.debugTime == null &&
      !this.isEnded &&
      rawTime >= this.duration - 0.005
    ) {
      this.isEnded = true;
      this.isPaused = false;
      this.audio.finish();
      this.root.classList.add('is-ended');
      this.root.classList.remove('is-idle', 'is-paused');
      window.clearTimeout(this.idleTimer);
      this._updatePauseUI();
      this.status.textContent = '星河篇演出结束。按 R 重播，或按 Esc 返回星夜。';
    }

    const t = Math.max(0, rawTime);
    const holdPulse = t > GALAXY_DURATION ? 0.15 + 0.09 * Math.sin((t - GALAXY_DURATION) * 0.85) : 0;
    const pulse = Math.max(kickEnvelope(t), holdPulse);
    const impact = impactEnvelope(t);
    this.visuals.update(t, pulse, impact);
    this.visuals.render();
    this._writeUI(t);
  }

  _writeUI(t) {
    const clamped = Math.min(this.duration, Math.max(0, t));
    this.progressFill.style.transform = `scaleX(${(clamped / this.duration).toFixed(4)})`;
    this.timeLabel.textContent = clamped.toFixed(1).padStart(4, '0');

    const phase = phaseAt(clamped);
    if (phase.index !== this.phaseIndex) {
      this.phaseIndex = phase.index;
      this.phaseNo.textContent = pad2(phase.index + 1);
      this.phaseName.textContent = phase.name;
      this.phaseEn.textContent = phase.label;
    }

    const titleVisible = clamped >= TITLE_START;
    if (titleVisible !== this.titleVisible) {
      this.titleVisible = titleVisible;
      this.copy.classList.toggle('is-visible', titleVisible);
      this.copy.setAttribute('aria-hidden', titleVisible ? 'false' : 'true');
    }
  }

  _updatePauseUI() {
    const showPlay = this.isPaused || this.isEnded;
    this.pauseButton.classList.toggle('is-paused', showPlay);
    this.pauseButton.setAttribute('aria-pressed', showPlay ? 'true' : 'false');
    this.pauseButton.setAttribute('aria-label', showPlay ? '继续星河篇演出' : '暂停星河篇演出');
    this.pauseLabel.textContent = showPlay ? '继续' : '暂停';
    if (this.pauseIcon) this.pauseIcon.style.display = showPlay ? 'none' : '';
    if (this.playIcon) this.playIcon.style.display = showPlay ? '' : 'none';
  }

  /* ------------------------------- idle chrome ------------------------------ */

  _wakeUI() {
    if (!this.isOpen) return;
    this.root.classList.remove('is-idle');
    this._resetIdleTimer();
  }

  _resetIdleTimer() {
    window.clearTimeout(this.idleTimer);
    if (!this.isOpen || this.isPaused || this.isEnded || this.debugTime != null) return;
    this.idleTimer = window.setTimeout(() => {
      if (this.isOpen && !this.isPaused && !this.isEnded && this.debugTime == null) {
        this.root.classList.add('is-idle');
      }
    }, 3000);
  }

  /* --------------------------------- debug --------------------------------- */

  /** Used only by the automated screenshot/QA harness through ?debug=1. */
  debugSeek(seconds, { hideChrome = false } = {}) {
    if (!this.isOpen || !this.visuals) return false;
    this.debugTime = Math.min(this.duration, Math.max(0, seconds));
    this.debugPaused = true;
    this.isEnded = false;
    window.clearTimeout(this.idleTimer);
    this.audio.pause();
    this.audio.seek(this.debugTime);
    this.root.classList.remove('is-ended', 'is-paused');
    this.root.classList.toggle('is-idle', hideChrome);
    const cursorEl = document.getElementById('cursor');
    if (cursorEl) cursorEl.style.visibility = hideChrome ? 'hidden' : '';
    document.getElementById('toast')?.classList.remove('is-visible');
    if (hideChrome) {
      this.backButton.blur();
    }
    this._writeUI(this.debugTime);
    return true;
  }

  debugState() {
    return {
      isOpen: this.isOpen,
      isEnded: this.isEnded,
      isPaused: this.isPaused,
      debugTime: this.debugTime,
      titleVisible: this.titleVisible,
      phase: this.phaseIndex + 1,
      duration: this.duration,
      audio: this.audio.debugState(),
      viewport: [window.innerWidth, window.innerHeight],
      hidden: this.root.hidden,
    };
  }
}

export { GALAXY_DURATION, PHASES };
