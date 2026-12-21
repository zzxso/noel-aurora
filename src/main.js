import '@fontsource-variable/cormorant-garamond/wght.css';
import '@fontsource-variable/cormorant-garamond/wght-italic.css';
import '@fontsource-variable/manrope/wght.css';
import './styles.css';

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { CameraRig } from './camera.js';
import { Soundtrack } from './audio.js';
import { GalaxyExperience } from './galaxy/index.js';
import { QUALITY, createWorld } from './world/index.js';
import { clamp, easeInOutCubic, formatOrdinal } from './utils.js';
import zzxFaviconUrl from './assets/zzx-favicon.png?inline';

/* -------------------------------------------------------------------------- */
/*  DOM references                                                             */
/* -------------------------------------------------------------------------- */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
$$('link[rel="icon"], link[rel="apple-touch-icon"]').forEach((link) => {
  link.href = zzxFaviconUrl;
});

const canvas = $('#scene');
const loader = $('#loader');
const loaderFill = $('#loader-fill');
const loaderPercent = $('#loader-percent');
const loaderLabel = $('#loader-label');
const fallback = $('#fallback');
const body = document.body;
const html = document.documentElement;
const cursor = $('#cursor');
const toast = $('#toast');
const photoFlash = $('#photo-flash');
const orbTip = $('#orb-tip');
const topProgress = $('#top-progress-fill');
const scrollCue = $('#scroll-cue');
const scrollCopy = $('#scroll-copy');
const scrollEn = $('#scroll-en');
const mobileCurrent = $('#mobile-current');
const soundButton = $('#sound-toggle');
const soundState = $('#sound-state');
const soundCta = $('.sound-cta');
const soundCtaLabel = $('.sound-cta__label');
const wishDialog = $('#wish-dialog');
const wishIndex = $('#wish-dialog-index');
const wishText = $('#wish-dialog-text');
const wishFrom = $('#wish-dialog-from');
const composeDialog = $('#compose-dialog');
const composeForm = $('#wish-form');
const wishInput = $('#wish-input');
const wishName = $('#wish-name');
const wishChars = $('#wish-chars');
const wishError = $('#wish-error');
const wishCount = $('#wish-count');

const panels = $$('.chapter', document).sort(
  (a, b) => Number(a.dataset.chapterPanel) - Number(b.dataset.chapterPanel),
);
const steps = $$('.scroll-step', document).sort(
  (a, b) => Number(a.dataset.chapter) - Number(b.dataset.chapter),
);
const railButtons = $$('.chapter-rail__btn', document).sort(
  (a, b) => Number(a.dataset.goto) - Number(b.dataset.goto),
);

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const coarsePointerQuery = window.matchMedia('(pointer: coarse)');
const finePointerQuery = window.matchMedia('(pointer: fine)');

const APP = {
  world: null,
  rig: null,
  renderer: null,
  camera: null,
  composer: null,
  bloomPass: null,
  gradePass: null,
  sound: null,
  pixelRatio: 1,
  activePixelRatio: 1,
  quality: QUALITY.desktop,
  reducedMotion: reducedMotionQuery.matches,
  mobile: false,
  started: false,
  revealed: false,
  revealTime: 0,
  startTime: performance.now(),
  lastTime: performance.now(),
  rawProgress: 0,
  progress: 0,
  activeChapter: 0,
  energy: 0,
  energyDecay: 0.18,
  finaleAutoShown: false,
  modalOpen: false,
  galaxyOpen: false,
  galaxy: null,
  galaxyRadioWasOn: false,
  toastTimer: 0,
  fpsAccum: 0,
  fpsFrames: 0,
  lowFpsWindows: 0,
  adaptiveChecked: false,
  skipIntro: false,
  drag: null,
  hoverOrb: null,
  pointerX: 0,
  pointerY: 0,
};

const WISH_KEY = 'noel-winter-wishes-v1';
const SOUND_KEY = 'noel-sound-preference';
const MAX_USER_WISHES = 6;

/* -------------------------------------------------------------------------- */
/*  Tiny helpers                                                               */
/* -------------------------------------------------------------------------- */

const wait = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
const pad2 = (value) => String(Math.max(0, Math.min(100, Math.round(value)))).padStart(2, '0');

function setLoader(percent, label) {
  loaderFill.style.width = `${percent}%`;
  loaderPercent.textContent = pad2(percent);
  if (label) loaderLabel.textContent = label;
}

function showToast(message, duration = 3200) {
  window.clearTimeout(APP.toastTimer);
  toast.textContent = message;
  toast.classList.add('is-visible');
  APP.toastTimer = window.setTimeout(() => toast.classList.remove('is-visible'), duration);
}

function readProgress() {
  const max = Math.max(1, html.scrollHeight - window.innerHeight);
  APP.rawProgress = clamp(window.scrollY / max, 0, 1);
  return APP.rawProgress;
}

function readSavedWishes() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(WISH_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (item) =>
          item &&
          typeof item.text === 'string' &&
          item.text.trim().length >= 2 &&
          item.text.length <= 36,
      )
      .slice(0, MAX_USER_WISHES)
      .map((item, index) => ({
        id: typeof item.id === 'string' ? item.id : `saved-wish-${index}`,
        text: item.text.trim(),
        from: typeof item.from === 'string' ? item.from.slice(0, 30) : '—— 一位冬夜旅人 · 冬夜留愿',
        user: true,
      }));
  } catch {
    return [];
  }
}

function persistUserWishes() {
  if (!APP.world) return;
  try {
    const userWishes = APP.world.wishOrbs.orbs
      .filter((orb) => orb.user)
      .map((orb) => ({ id: orb.id, text: orb.text, from: orb.from, user: true }));
    window.localStorage.setItem(WISH_KEY, JSON.stringify(userWishes));
  } catch {
    /* Private mode or storage full — the wish still lives on the tree. */
  }
}

function getSavedSoundPreference() {
  try {
    return window.localStorage.getItem(SOUND_KEY) === 'on';
  } catch {
    return false;
  }
}

function saveSoundPreference(on) {
  try {
    window.localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
  } catch {
    /* Ignore unavailable storage. */
  }
}

function showFallback(error) {
  if (error) console.error('[NOËL] Unable to start the scene:', error);
  body.classList.remove('is-loading');
  loader.classList.add('is-done');
  window.setTimeout(() => {
    loader.hidden = true;
  }, 900);
  fallback.hidden = false;
  canvas.style.display = 'none';
  body.classList.add('no-webgl');
  $$('.site-header, .chapter, .chapter-rail, .scroll-cue, .action-dock').forEach((node) => {
    node.setAttribute('aria-hidden', 'true');
  });
}

function detectQuality() {
  const coarse = coarsePointerQuery.matches;
  const small = window.innerWidth <= 820 || (coarse && window.innerWidth < 1100);
  return small ? QUALITY.mobile : QUALITY.desktop;
}

function webglAvailable() {
  try {
    const probe = document.createElement('canvas');
    return Boolean(window.WebGL2RenderingContext && probe.getContext('webgl2'));
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/*  Post-processing                                                            */
/* -------------------------------------------------------------------------- */

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uEnergy: { value: 0 },
    uVignette: { value: 0.34 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uEnergy;
    uniform float uVignette;
    varying vec2 vUv;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);
      float aberration = 0.0007 + 0.0015 * uEnergy;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * aberration).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * aberration).b;

      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.92, 1.02, 1.075);
      vec3 lightTint = vec3(1.045, 1.0, 0.93);
      col *= mix(shadowTint, lightTint, smoothstep(0.12, 0.8, luma));

      float vig = 1.0 - smoothstep(0.24, 0.9, length(c) * 1.25);
      col *= mix(1.0 - uVignette, 1.0, vig);

      // A whisper of dithering keeps the dark gradients silky.
      col += (hash(uv * vec2(1931.0, 1171.0) + fract(uTime) * 17.0) - 0.5) * 0.007;
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

/* -------------------------------------------------------------------------- */
/*  Chapter navigation + scroll storyboard                                     */
/* -------------------------------------------------------------------------- */

function setActiveChapter(index, force = false) {
  const next = clamp(index, 0, panels.length - 1);
  if (!force && APP.activeChapter === next) return;
  APP.activeChapter = next;

  panels.forEach((panel, i) => {
    panel.classList.toggle('is-active', i === next);
    panel.setAttribute('aria-hidden', i === next ? 'false' : 'true');
  });
  railButtons.forEach((button, i) => {
    button.classList.toggle('is-active', i === next);
    if (i === next) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });

  mobileCurrent.textContent = formatOrdinal(next + 1);
  if (scrollCopy) scrollCopy.textContent = next === 0 ? '滚动 · 推进镜头' : '拖动 · 自由环视';
  if (scrollEn) scrollEn.textContent = next === 0 ? 'SCROLL TO DIRECT' : 'DRAG TO ORBIT';
  if (scrollCue) scrollCue.classList.toggle('is-hidden', next === 4);

  if (next === 4 && !APP.finaleAutoShown && !APP.reducedMotion && APP.world) {
    APP.finaleAutoShown = true;
    window.setTimeout(() => {
      if (APP.activeChapter === 4 && !APP.modalOpen) triggerCelebration(true);
    }, 950);
  }
}

function goToChapter(index) {
  const target = steps[clamp(index, 0, steps.length - 1)];
  if (!target) return;
  const top = target.getBoundingClientRect().top + window.scrollY;
  window.scrollTo({ top, behavior: APP.reducedMotion ? 'auto' : 'smooth' });
}

/* -------------------------------------------------------------------------- */
/*  Sound                                                                      */
/* -------------------------------------------------------------------------- */

function syncSoundUI(on, persist = true) {
  soundButton.classList.toggle('is-on', on);
  soundButton.setAttribute('aria-pressed', on ? 'true' : 'false');
  soundButton.setAttribute('aria-label', on ? '关闭雪夜环境音乐与音效' : '开启雪夜环境音乐与音效');
  soundState.textContent = on ? 'ON AIR · 正在播放' : 'CLICK TO PLAY';
  soundCta.classList.toggle('is-on', on);
  soundCtaLabel.textContent = on ? '声音已开启' : '聆听雪夜';
  if (persist) saveSoundPreference(on);
}

async function toggleSound() {
  if (!APP.sound) return;
  const enabled = await APP.sound.toggle();
  if (enabled) {
    showToast('雪夜电台已开启 · 星夜篇背景音乐正在播放');
  }
}

/* -------------------------------------------------------------------------- */
/*  Wishes                                                                     */
/* -------------------------------------------------------------------------- */

function setModalOpen(open) {
  APP.modalOpen = open;
  body.classList.toggle('is-modal-open', open);
  html.classList.toggle('is-modal-open', open);
  if (open) {
    clearHover();
    orbTip.classList.remove('is-visible');
    cursor.classList.remove('is-hover');
    return;
  }
  // The custom ring lives in the page layer while <dialog> opens in the top
  // layer, so it is hidden and the native cursor takes over inside a modal.
  // On close, put the ring back under the last known pointer position at once.
  if (html.classList.contains('has-cursor')) {
    cursor.style.transform = `translate3d(${APP.pointerX}px, ${APP.pointerY}px, 0)`;
    const underPointer = document.elementFromPoint(APP.pointerX, APP.pointerY);
    const interactive = Boolean(
      underPointer?.closest?.('button, a, input, textarea, label, dialog'),
    );
    cursor.classList.toggle('is-hover', interactive);
  }
}

function openWish(orb) {
  if (!orb) return;
  orbTip.classList.remove('is-visible');
  wishIndex.textContent = `星愿 · ${formatOrdinal(orb.index)}`;
  wishText.textContent = orb.text;
  wishFrom.textContent = orb.from || '—— 来自冬夜的星愿';
  if (!wishDialog.open) {
    wishDialog.showModal();
    setModalOpen(true);
  }
  if (APP.sound) APP.sound.sfx('open');
}

function openCompose() {
  wishError.textContent = '';
  wishInput.value = '';
  wishName.value = '';
  wishChars.textContent = '0';
  if (!composeDialog.open) {
    composeDialog.showModal();
    setModalOpen(true);
  }
  window.setTimeout(() => wishInput.focus(), 120);
}

function pickVisibleOrb() {
  if (!APP.world || !APP.camera) return null;
  const camera = APP.camera;
  const visible = APP.world.wishOrbs.orbs.filter((orb) => {
    const projected = orb.position.clone().project(camera);
    return projected.z < 1 && projected.z > -1 && Math.abs(projected.x) < 0.88 && Math.abs(projected.y) < 0.86;
  });
  const pool = visible.length ? visible : APP.world.wishOrbs.orbs;
  return pool[Math.floor(Math.random() * pool.length)];
}

function openRandomWish() {
  const orb = pickVisibleOrb();
  if (orb) openWish(orb);
}

function handleComposeSubmit(event) {
  event.preventDefault();
  if (!APP.world) return;
  const text = wishInput.value.trim().replace(/\s+/g, ' ');
  if (text.length < 2) {
    wishError.textContent = '至少写下两个字，让心愿有处安放。';
    wishInput.focus();
    return;
  }
  if (text.length > 36) {
    wishError.textContent = '心愿最多 36 个字，试着把最重要的留下。';
    wishInput.focus();
    return;
  }
  const userCount = APP.world.wishOrbs.orbs.filter((orb) => orb.user).length;
  if (userCount >= MAX_USER_WISHES) {
    wishError.textContent = '星树已挂满你的六颗心愿，愿它们都被听见。';
    return;
  }

  const name = wishName.value.trim().replace(/\s+/g, ' ').slice(0, 12);
  const wish = {
    id: `wish-${Date.now()}`,
    text,
    from: name ? `—— ${name} · 冬夜留愿` : '—— 一位冬夜旅人 · 冬夜留愿',
    user: true,
  };
  const orb = APP.world.addWish(wish);
  persistUserWishes();
  updateWishCount();
  composeDialog.close();
  setModalOpen(wishDialog.open || composeDialog.open);
  showToast('你的心愿，已被今夜的星光收下');
  if (APP.sound) APP.sound.sfx('add');
  APP.world.burstAt(orb.position.toArray(), 'gold', 46, 2.15, {
    life: 1.45,
    gravity: 0.7,
    drag: 1.1,
    size: 0.095,
    upBias: 0.45,
  });
  APP.energy = Math.max(APP.energy, 0.3);
  APP.energyDecay = 0.45;
}

function updateWishCount() {
  if (!APP.world) return;
  wishCount.textContent = String(APP.world.wishOrbs.orbs.length);
}

/* -------------------------------------------------------------------------- */
/*  Celebration + snapshot                                                     */
/* -------------------------------------------------------------------------- */

function triggerCelebration(soft = false) {
  if (!APP.world) return;
  if (soft) {
    APP.energy = Math.max(APP.energy, 0.42);
    APP.energyDecay = 0.125;
    APP.world.launchShow({ soft: true });
    return;
  }
  APP.energy = 0.88;
  APP.energyDecay = 0.14;
  APP.world.launchShow({ soft: false });
  showToast('圣诞快乐 · 愿这一刻的星光为你停留', 4200);
}

/* -------------------------------------------------------------------------- */
/*  Separate sixth scene · 星河篇                                              */
/* -------------------------------------------------------------------------- */

function openGalaxyExperience() {
  if (!APP.galaxy || APP.galaxy.isOpen) return;
  if (APP.drag) {
    APP.drag = null;
    canvas.classList.remove('is-dragging');
  }
  clearHover();
  orbTip.classList.remove('is-visible');
  cursor.classList.remove('is-hover');
  APP.galaxy.open();
}

function handleGalaxyOpen() {
  APP.galaxyOpen = true;
  APP.galaxyRadioWasOn = Boolean(APP.sound?.enabled);
  if (APP.galaxyRadioWasOn) APP.sound.pauseForScene();
}

function handleGalaxyClose() {
  APP.galaxyOpen = false;
  APP.lastTime = performance.now();
  APP.fpsStamp = APP.lastTime;
  APP.frameCount = 0;
  APP.lastFps = 0;
  APP.rig?.resetPointer();
  if (APP.galaxyRadioWasOn && APP.sound?.enabled) APP.sound.resumeForScene();
  APP.galaxyRadioWasOn = false;
}

function takeSnapshot() {
  if (!APP.world) return;

  // The renderer preserves the drawing buffer, so capture immediately after a
  // fresh frame. The UI is DOM, so the saved wallpaper contains only the 3D scene.
  APP.composer.render();
  photoFlash.classList.remove('is-flashing');
  void photoFlash.offsetWidth;
  photoFlash.classList.add('is-flashing');
  if (APP.sound) APP.sound.sfx('snapshot');

  canvas.toBlob((blob) => {
    if (!blob) {
      showToast('留影失败，请再试一次');
      return;
    }
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'NOEL-星夜颂歌.png';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast('这一刻，已定格为你的冬夜壁纸');
  }, 'image/png');
}

/* -------------------------------------------------------------------------- */
/*  Pointer, orbit, raycasting                                                 */
/* -------------------------------------------------------------------------- */

function pickOrb(clientX, clientY) {
  if (!APP.world || !APP.camera) return null;
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1,
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, APP.camera);
  const hits = raycaster.intersectObjects(APP.world.wishOrbs.meshes, false);
  return hits.length ? hits[0].object.userData.orb : null;
}

function updateHover(clientX, clientY) {
  if (!APP.world || APP.modalOpen) return;
  const orb = pickOrb(clientX, clientY);
  APP.hoverOrb = orb;
  APP.world.setHovered(orb);
  canvas.classList.toggle('is-pointing', Boolean(orb));
}

function clearHover() {
  APP.hoverOrb = null;
  if (APP.world) APP.world.setHovered(null);
  canvas.classList.remove('is-pointing');
}

function bindPointerEvents() {
  window.addEventListener(
    'pointermove',
    (event) => {
      if (!APP.rig) return;
      APP.pointerX = event.clientX;
      APP.pointerY = event.clientY;
      APP.rig.setPointer(event.clientX, event.clientY, window.innerWidth, window.innerHeight);
      if (event.pointerType === 'mouse' && html.classList.contains('has-cursor') && !APP.modalOpen) {
        cursor.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
        const interactive = Boolean(
          event.target.closest?.('button, a, input, textarea, label, dialog') ||
            canvas.classList.contains('is-pointing'),
        );
        cursor.classList.toggle('is-hover', interactive);
      }
      if (event.pointerType === 'mouse' && !APP.modalOpen) {
        const overOrb = canvas.classList.contains('is-pointing');
        orbTip.classList.toggle('is-visible', overOrb);
        if (overOrb) {
          const x = Math.min(event.clientX + 18, window.innerWidth - 190);
          const y = Math.min(event.clientY + 20, window.innerHeight - 52);
          orbTip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
        }
      } else {
        orbTip.classList.remove('is-visible');
      }
    },
    { passive: true },
  );

  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (APP.modalOpen) return;

    APP.drag = {
      id: event.pointerId,
      type: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: 0,
      locked: event.pointerType === 'mouse',
      startTime: performance.now(),
    };

    if (APP.drag.locked) {
      canvas.classList.add('is-dragging');
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* pointer capture is best-effort */
      }
      clearHover();
    }
  });

  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (!APP.drag || APP.drag.id !== event.pointerId) {
        if (event.pointerType === 'mouse') updateHover(event.clientX, event.clientY);
        return;
      }
      const dx = event.clientX - APP.drag.lastX;
      const dy = event.clientY - APP.drag.lastY;
      APP.drag.lastX = event.clientX;
      APP.drag.lastY = event.clientY;

      if (!APP.drag.locked && event.pointerType === 'touch') {
        const totalX = Math.abs(event.clientX - APP.drag.startX);
        const totalY = Math.abs(event.clientY - APP.drag.startY);
        if (totalY > 7 && totalY > totalX * 1.1) {
          APP.drag = null;
          return;
        }
        if (totalX > 8 && totalX > totalY) {
          APP.drag.locked = true;
          canvas.classList.add('is-dragging');
          try {
            canvas.setPointerCapture(event.pointerId);
          } catch {
            /* ignore */
          }
        }
      }

      if (APP.drag && APP.drag.locked) {
        APP.rig.addDrag(dx, dy);
        APP.drag.moved += Math.abs(dx) + Math.abs(dy);
        if (APP.drag.moved > 6) clearHover();
        event.preventDefault();
      }
    },
    { passive: false },
  );

  const finishDrag = (event) => {
    if (!APP.drag || APP.drag.id !== event.pointerId) return;
    const drag = APP.drag;
    APP.drag = null;
    canvas.classList.remove('is-dragging');
    try {
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    if (
      event.type === 'pointerup' &&
      drag.moved < 7 &&
      performance.now() - drag.startTime < 650
    ) {
      const orb = pickOrb(event.clientX, event.clientY);
      if (orb) openWish(orb);
    }
    if (event.pointerType === 'mouse') updateHover(event.clientX, event.clientY);
  };

  canvas.addEventListener('pointerup', finishDrag);
  canvas.addEventListener('pointercancel', finishDrag);
  canvas.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse' && !APP.drag) clearHover();
  });

  window.addEventListener('blur', () => {
    APP.drag = null;
    canvas.classList.remove('is-dragging');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && APP.rig) APP.rig.resetPointer();
  });
}

/* -------------------------------------------------------------------------- */
/*  UI bindings                                                                */
/* -------------------------------------------------------------------------- */

function bindUI() {
  APP.sound = new Soundtrack({ onChange: syncSoundUI });
  syncSoundUI(false, false);
  if (APP.world?.fireworks) {
    APP.world.fireworks.onBurst = (strength) => {
      if (strength > 0.74 && APP.sound?.enabled) APP.sound.sfx('burst');
    };
  }

  document.addEventListener('click', (event) => {
    const goto = event.target.closest('[data-goto]');
    if (goto) {
      goToChapter(Number(goto.dataset.goto));
      return;
    }
    const action = event.target.closest('[data-action]');
    if (action) {
      const name = action.dataset.action;
      if (name === 'sound') toggleSound();
      else if (name === 'fireworks') triggerCelebration(false);
      else if (name === 'snapshot') takeSnapshot();
      else if (name === 'open-galaxy') openGalaxyExperience();
      else if (name === 'random-wish') openRandomWish();
      return;
    }
    const opener = event.target.closest('[data-open]');
    if (opener && opener.dataset.open === 'compose') {
      openCompose();
      return;
    }
    if (event.target.closest('[data-close-dialog]')) {
      const dialog = event.target.closest('dialog');
      if (dialog) dialog.close();
    }
  });

  [wishDialog, composeDialog].forEach((dialog) => {
    dialog.addEventListener('close', () => {
      setModalOpen(wishDialog.open || composeDialog.open);
    });
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  });

  wishInput.addEventListener('input', () => {
    wishChars.textContent = String(wishInput.value.length);
    wishError.textContent = '';
  });
  composeForm.addEventListener('submit', handleComposeSubmit);

  window.addEventListener('keydown', (event) => {
    if (APP.galaxyOpen) return;
    const target = event.target;
    const typing = target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
    if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key.toLowerCase() === 'm') {
      event.preventDefault();
      toggleSound();
    } else if (event.key === 'Escape' && !wishDialog.open && !composeDialog.open) {
      APP.rig?.resetOrbit();
    }
  });

  // Resume the radio after the first gesture if the visitor left it on.
  if (getSavedSoundPreference()) {
    const firstGesture = (event) => {
      window.removeEventListener('pointerdown', firstGesture, true);
      window.removeEventListener('keydown', firstGesture, true);
      if (event.target.closest?.('[data-action="sound"], #sound-toggle')) return;
      APP.sound.enable().then((enabled) => {
        if (enabled) showToast('雪夜电台继续为你播放');
      });
    };
    window.addEventListener('pointerdown', firstGesture, true);
    window.addEventListener('keydown', firstGesture, true);
  }

  window.addEventListener('scroll', readProgress, { passive: true });
  let resizeFrame = 0;
  window.addEventListener(
    'resize',
    () => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(handleResize);
    },
    { passive: true },
  );
  window.addEventListener('orientationchange', () => window.setTimeout(handleResize, 80));

  if (finePointerQuery.matches && !APP.reducedMotion) {
    html.classList.add('has-cursor');
  }
  reducedMotionQuery.addEventListener?.('change', (event) => {
    APP.reducedMotion = event.matches;
    if (APP.rig) APP.rig.reducedMotion = event.matches;
    html.classList.toggle('has-cursor', finePointerQuery.matches && !event.matches);
  });
}

/* -------------------------------------------------------------------------- */
/*  Resize + adaptive resolution                                               */
/* -------------------------------------------------------------------------- */

function handleResize() {
  if (!APP.renderer || !APP.camera || !APP.composer || !APP.world) return;
  const width = window.innerWidth;
  const height = window.innerHeight;
  html.style.setProperty('--app-height', `${height}px`);
  const dpr = APP.activePixelRatio;

  APP.renderer.setPixelRatio(dpr);
  APP.renderer.setSize(width, height, false);
  APP.camera.aspect = width / Math.max(1, height);
  APP.camera.updateProjectionMatrix();
  APP.composer.setPixelRatio(dpr);
  APP.composer.setSize(width, height);
  APP.rig.setViewport(width, height);
  APP.world.resize(width, height, dpr);
  readProgress();
  APP.progress = APP.reducedMotion ? APP.rawProgress : APP.progress;
}

/* -------------------------------------------------------------------------- */
/*  Main render loop                                                           */
/* -------------------------------------------------------------------------- */

function animate(now) {
  requestAnimationFrame(animate);
  if (!APP.world || !APP.rig || !APP.composer) return;
  if (APP.galaxyOpen) {
    APP.lastTime = now;
    return;
  }

  const dt = clamp((now - APP.lastTime) / 1000, 0, 0.05);
  APP.lastTime = now;
  const elapsed = (now - APP.startTime) / 1000;
  const raw = readProgress();
  const nextActive = Math.round(raw * (panels.length - 1));
  setActiveChapter(nextActive);

  const smoothing = APP.reducedMotion ? 1 : 1 - Math.exp(-dt * 4.7);
  APP.progress += (raw - APP.progress) * smoothing;
  if (Math.abs(raw - APP.progress) < 0.00005) APP.progress = raw;

  topProgress.style.transform = `scaleX(${raw.toFixed(4)})`;
  topProgress.style.opacity = '1';

  // Decaying celebration energy drives bloom, lights, aurora and snow wind.
  APP.energy = Math.max(0, APP.energy - dt * APP.energyDecay);

  const introRaw = APP.revealed && !APP.reducedMotion && !APP.skipIntro
    ? clamp((now - APP.revealTime) / 3500, 0, 1)
    : 1;
  const intro = easeInOutCubic(introRaw);
  APP.rig.update(dt, elapsed, APP.progress, intro);

  if (APP.world.state) APP.world.state.windHint = APP.rig.pointerSmooth.x * 1.15;
  APP.world.update(elapsed, dt, { energy: APP.energy });

  APP.bloomPass.strength = 0.34 + APP.energy * 0.2 + 0.015 * Math.sin(elapsed * 0.9);
  APP.gradePass.uniforms.uTime.value = elapsed;
  APP.gradePass.uniforms.uEnergy.value = APP.energy;
  APP.composer.render(dt);
  APP.frameCount = (APP.frameCount || 0) + 1;
  if (!APP.fpsStamp) APP.fpsStamp = now;
  if (now - APP.fpsStamp >= 1000) {
    APP.lastFps = (APP.frameCount * 1000) / (now - APP.fpsStamp);
    APP.frameCount = 0;
    APP.fpsStamp = now;
  }

  // If a device is visibly struggling for two consecutive one-second windows,
  // step the internal resolution down. A single warm-up hiccup is ignored.
  if (
    APP.revealed &&
    !APP.adaptiveChecked &&
    !document.hidden &&
    APP.activePixelRatio > 0.86 &&
    now - APP.revealTime > 2400 &&
    APP.lastFps > 0
  ) {
    if (APP.lastFps < 27) {
      APP.lowFpsWindows += 1;
    } else {
      APP.lowFpsWindows = 0;
    }
    if (APP.lowFpsWindows >= 2) {
      APP.activePixelRatio = Math.max(0.82, APP.activePixelRatio - 0.3);
      APP.lowFpsWindows = 0;
      APP.lastFps = 0;
      APP.fpsStamp = now;
      APP.frameCount = 0;
      handleResize();
    }
    if (now - APP.revealTime > 8500) APP.adaptiveChecked = true;
  }
}

/* -------------------------------------------------------------------------- */
/*  Boot                                                                       */
/* -------------------------------------------------------------------------- */

async function boot() {
  body.classList.add('is-loading');
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);

  try {
    if (document.fonts?.ready) {
      await Promise.race([document.fonts.ready, wait(1800)]);
    }
  } catch {
    /* Continue with system fonts. */
  }

  setLoader(8, 'WARMING THE AURORA');
  await nextFrame();

  if (!webglAvailable()) {
    showFallback(new Error('WebGL2 is not available'));
    return;
  }

  const quality = detectQuality();
  APP.quality = quality;
  APP.mobile = quality.mobile;
  APP.reducedMotion = reducedMotionQuery.matches;

  const width = window.innerWidth;
  const height = window.innerHeight;
  html.style.setProperty('--app-height', `${height}px`);
  const baseCap = quality.maxPixelRatio;
  const pixelBudget = quality.mobile ? 2_600_000 : 4_400_000;
  const ratio = clamp(Math.sqrt(pixelBudget / Math.max(1, width * height)), 0.8, baseCap);
  APP.pixelRatio = quality.mobile ? Math.min(ratio, baseCap) : Math.min(ratio, baseCap);
  APP.activePixelRatio = APP.pixelRatio;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !quality.mobile,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
      stencil: false,
    });
  } catch (error) {
    showFallback(error);
    return;
  }
  APP.renderer = renderer;

  renderer.setPixelRatio(APP.pixelRatio);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36.5, width / Math.max(1, height), 0.1, 260);
  camera.position.set(-29, 11, 41);
  camera.lookAt(-3, 7, 0);
  APP.camera = camera;

  const rig = new CameraRig(camera, { reducedMotion: APP.reducedMotion });
  rig.setViewport(width, height);
  APP.rig = rig;

  setLoader(24, 'RAISING THE MOUNTAIN RIDGES');
  await nextFrame();
  setLoader(42, 'GROWING A FOREST OF LIGHT');

  let world;
  try {
    world = createWorld({
      renderer,
      scene,
      camera,
      quality,
      reducedMotion: APP.reducedMotion,
      pixelRatio: APP.pixelRatio,
    });
  } catch (error) {
    showFallback(error);
    return;
  }
  APP.world = world;

  // Re-apply pixel ratio after world creation repopulated its uniforms.
  world.resize(width, height, APP.pixelRatio);
  setLoader(62, 'HANGING SEVEN WISHES ON THE BOUGHS');

  // Compose the saved-wish list after the tree has its seven starter wishes.
  const savedWishes = readSavedWishes();
  savedWishes.forEach((wish) => world.addWish(wish));
  updateWishCount();

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(APP.pixelRatio);
  composer.setSize(width, height);
  composer.addPass(new RenderPass(scene, camera));

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    0.38,
    0.5,
    0.84,
  );
  composer.addPass(bloomPass);

  const gradePass = new ShaderPass(GradeShader);
  composer.addPass(gradePass);
  composer.addPass(new OutputPass());

  APP.composer = composer;
  APP.bloomPass = bloomPass;
  APP.gradePass = gradePass;

  setLoader(78, 'TEACHING THE WIND TO SING');
  await nextFrame();

  const compilePromise = renderer.extensions.has('KHR_parallel_shader_compile')
    ? renderer.compileAsync(scene, camera).catch((error) => {
        console.warn('[NOËL] Shader precompile was skipped:', error);
      })
    : Promise.resolve(renderer.compile(scene, camera));
  await Promise.all([compilePromise, wait(360)]);
  setLoader(92, 'POLISHING EVERY BAUBLE');
  composer.render(0.016);
  await wait(420);
  setLoader(100, 'THE NIGHT IS YOURS');

  bindUI();
  bindPointerEvents();
  APP.galaxy = new GalaxyExperience({
    onOpen: handleGalaxyOpen,
    onClose: handleGalaxyClose,
    onToast: showToast,
  });
  handleResize();
  setActiveChapter(0, true);
  if (new URLSearchParams(window.location.search).has('debug')) {
    window.__NOEL__ = {
      state: APP,
      galaxy: APP.galaxy,
      openGalaxy: openGalaxyExperience,
      snap(progress, { resetEnergy = true } = {}) {
        const p = clamp(progress, 0, 1);
        const max = Math.max(1, html.scrollHeight - window.innerHeight);
        window.scrollTo(0, p * max);
        APP.rawProgress = p;
        APP.progress = p;
        APP.finaleAutoShown = true;
        if (resetEnergy) APP.energy = 0;
        APP.skipIntro = true;
        setActiveChapter(Math.round(p * 4), true);
      },
      getMetrics() {
        const gl = APP.renderer?.getContext();
        return {
          fps: APP.lastFps || 0,
          progress: APP.progress,
          activeChapter: APP.activeChapter,
          pixelRatio: APP.activePixelRatio,
          energy: APP.energy,
          renderer: gl ? gl.getParameter(gl.RENDERER) : 'n/a',
        };
      },
    };
  }
  window.scrollTo(0, 0);
  APP.progress = 0;
  readProgress();

  APP.started = true;
  APP.lastTime = performance.now();
  requestAnimationFrame(animate);
  await wait(460);

  APP.revealed = true;
  APP.revealTime = performance.now();
  APP.lastTime = APP.revealTime;
  APP.fpsAccum = 0;
  APP.fpsFrames = 0;
  APP.fpsStamp = APP.revealTime;
  APP.frameCount = 0;
  body.classList.remove('is-loading');
  body.classList.add('is-ready');
  loader.classList.add('is-done');
  window.setTimeout(() => {
    loader.hidden = true;
  }, 1600);
}

boot().catch((error) => {
  showFallback(error);
});
