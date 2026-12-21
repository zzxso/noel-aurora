import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));
if (!executablePath) throw new Error('No Chromium browser found');

const baseArgs = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'];
const outDir = resolve('screenshots');
await mkdir(outDir, { recursive: true });
const report = { checks: {}, issues: [] };
const browser = await chromium.launch({ executablePath, headless: true, args: baseArgs });

function attachLogs(page, label) {
  page.on('console', (message) => {
    if (message.type() === 'error') report.issues.push(`[${label}][console] ${message.text()}`);
  });
  page.on('pageerror', (error) => report.issues.push(`[${label}][pageerror] ${error.message}`));
  page.on('requestfailed', (request) => {
    if (!request.url().startsWith('data:')) report.issues.push(`[${label}][request] ${request.url()}`);
  });
}

async function waitReady(page) {
  await page.waitForFunction(
    () => document.body.classList.contains('is-ready') && (!document.querySelector('body').classList.contains('is-loading')),
    null,
    { timeout: 90000 },
  );
}

/* ----------------------------- 1. Desktop QA ----------------------------- */

{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  attachLogs(page, 'desktop');
  await page.goto('http://127.0.0.1:4173/?debug=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__NOEL__), null, { timeout: 90000 });
  await page.waitForTimeout(1400);
  await page.waitForTimeout(2600);

  let metrics = await page.evaluate(() => window.__NOEL__.getMetrics());
  if (metrics.fps <= 25) {
    // A cold shader compile can eat the first measurement window; sample again.
    await page.waitForTimeout(1700);
    metrics = await page.evaluate(() => window.__NOEL__.getMetrics());
  }
  assert.ok(metrics.fps > 25, `Expected GPU fps > 25, got ${metrics.fps}`);
  assert.ok(metrics.pixelRatio >= 1.5, `Unexpected pixel ratio ${metrics.pixelRatio}`);
  report.checks.desktopInitial = metrics;

  // zzx identity: the artwork + wordmark are the site logo everywhere, and
  // the galaxy chapter already has a first-screen direct entry.
  const identity = await page.evaluate(() => {
    const brand = document.querySelector('.brand');
    const logo = brand?.querySelector('.brand__logo');
    const galaxyCta = document.querySelector('.hero__galaxy-cta');
    const ctaBox = galaxyCta?.getBoundingClientRect();
    const favicon = document.querySelector('link[rel="icon"]')?.href || '';
    const loaderLogo = document.querySelector('.loader__logo');
    return {
      brandText: brand?.innerText.replace(/\s+/g, ' '),
      brandAria: brand?.getAttribute('aria-label'),
      logoLoaded: Boolean(logo && logo.complete && logo.naturalWidth > 0),
      logoWidth: logo?.naturalWidth,
      logoSources: ['brand__logo', 'galaxy__brand-logo', 'loader__logo'].map(
        (name) => document.querySelector(`.${name}`)?.getAttribute('src')?.slice(0, 22) || '',
      ),
      loaderLogoLoaded: Boolean(loaderLogo?.complete && loaderLogo.naturalWidth > 0),
      favicon: favicon.slice(0, 22),
      galaxyCtaText: galaxyCta?.innerText.replace(/\s+/g, ' '),
      galaxyCtaInFirstScreen: Boolean(ctaBox && ctaBox.top >= 0 && ctaBox.bottom <= innerHeight && ctaBox.width > 0),
      scrollY: window.scrollY,
    };
  });
  assert.ok(identity.brandText.includes('zzx'), 'The new zzx wordmark is missing from the header');
  assert.ok(identity.brandAria.includes('zzx'));
  assert.equal(identity.logoLoaded, true, 'The zzx artwork logo did not load');
  assert.ok(identity.logoWidth >= 500, 'The zzx logo was not embedded at useful resolution');
  assert.deepEqual(identity.logoSources.map((src) => src.startsWith('data:image/jpeg')), [true, true, true]);
  assert.equal(identity.loaderLogoLoaded, true, 'The loader logo did not load');
  assert.ok(identity.favicon.startsWith('data:image/png;base64'), 'The zzx favicon was not inlined');
  assert.ok(identity.galaxyCtaText.includes('星河篇'), 'The hero does not expose a direct galaxy entry');
  assert.equal(identity.galaxyCtaInFirstScreen, true, 'The galaxy entry is not visible on the first screen');
  assert.equal(identity.scrollY, 0, 'The direct galaxy entry requires prior scrolling');
  report.checks.identity = identity;

  // Wheel scroll changes the story and the camera eases toward the new chapter.
  const beforeWheel = await page.evaluate(() => ({ y: window.scrollY, p: window.__NOEL__.state.progress }));
  await page.mouse.move(1100, 700);
  await page.mouse.wheel(0, 920);
  await page.waitForTimeout(1100);
  const afterWheel = await page.evaluate(() => ({
    y: window.scrollY,
    raw: window.__NOEL__.state.rawProgress,
    smoothed: window.__NOEL__.state.progress,
    active: window.__NOEL__.state.activeChapter,
  }));
  assert.ok(afterWheel.y > beforeWheel.y + 500, 'Wheel did not scroll the storyboard');
  assert.ok(afterWheel.active >= 1, `Chapter did not advance after wheel: ${JSON.stringify(afterWheel)}`);
  assert.ok(afterWheel.smoothed > 0.05, 'Camera smoothing did not move');
  report.checks.wheelScroll = { beforeWheel, afterWheel };

  // Jump to the wish chapter and test pointer orbit + Escape reset.
  await page.evaluate(() => window.__NOEL__.snap(0.5));
  await page.waitForTimeout(850);
  const orbitBefore = await page.evaluate(() => ({
    targetYaw: window.__NOEL__.state.rig.targetYaw,
    yaw: window.__NOEL__.state.rig.orbitYaw,
    scrollY: window.scrollY,
  }));
  await page.mouse.move(900, 420);
  await page.mouse.down();
  await page.mouse.move(1060, 455, { steps: 14 });
  await page.mouse.up();
  await page.waitForTimeout(650);
  const orbitAfter = await page.evaluate(() => ({
    targetYaw: window.__NOEL__.state.rig.targetYaw,
    yaw: window.__NOEL__.state.rig.orbitYaw,
    scrollY: window.scrollY,
  }));
  assert.ok(orbitAfter.targetYaw < -0.3, `Orbit drag did not move yaw: ${JSON.stringify(orbitAfter)}`);
  assert.ok(Math.abs(orbitAfter.scrollY - orbitBefore.scrollY) < 4, 'Dragging orbit scrolled the page');
  await page.screenshot({ path: resolve(outDir, 'qa-orbit.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1300);
  const orbitReset = await page.evaluate(() => window.__NOEL__.state.rig.targetYaw);
  assert.ok(Math.abs(orbitReset) < 0.08, `Escape did not reset orbit: ${orbitReset}`);
  report.checks.orbit = { orbitBefore, orbitAfter, orbitReset };

  // Hover and click an actual wish orb on the WebGL canvas.
  await page.waitForTimeout(800);
  const orbPoint = await page.evaluate(() => {
    const app = window.__NOEL__.state;
    const canvasEl = document.querySelector('#scene');
    for (const orb of app.world.wishOrbs.orbs) {
      const p = orb.position.clone().project(app.camera);
      const x = (p.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-p.y * 0.5 + 0.5) * window.innerHeight;
      if (p.z > -1 && p.z < 1 && x > 30 && x < window.innerWidth - 150 && y > 100 && y < window.innerHeight - 70) {
        if (document.elementFromPoint(x, y) === canvasEl) {
          return { x, y, index: orb.index, text: orb.text };
        }
      }
    }
    return null;
  });
  assert.ok(orbPoint, 'No clickable wish orb was found in the viewport');
  await page.mouse.move(orbPoint.x, orbPoint.y);
  await page.waitForTimeout(300);
  const hoverState = await page.evaluate(() => ({
    pointing: document.querySelector('#scene').classList.contains('is-pointing'),
    tip: document.querySelector('#orb-tip').classList.contains('is-visible'),
    tipText: document.querySelector('#orb-tip').innerText,
  }));
  assert.equal(hoverState.pointing, true, 'Orb hover did not activate');
  assert.equal(hoverState.tip, true, 'Orb tooltip did not appear');
  await page.screenshot({ path: resolve(outDir, 'qa-orb-hover.png') });
  await page.mouse.click(orbPoint.x, orbPoint.y);
  await page.waitForSelector('#wish-dialog[open]');
  const openedText = await page.locator('#wish-dialog-text').innerText();
  assert.equal(openedText, orbPoint.text, 'Wish dialog text does not match the clicked orb');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('dialog[open]').count(), 0, 'Escape did not close the wish dialog');
  report.checks.orbClick = { orbPoint, hoverState, openedText };

  // Header sound button + keyboard shortcut.
  await page.click('#sound-toggle');
  await page.waitForTimeout(800);
  const soundOn = await page.evaluate(() => ({
    pressed: document.querySelector('#sound-toggle').getAttribute('aria-pressed'),
    enabled: window.__NOEL__.state.sound.enabled,
    ctx: window.__NOEL__.state.sound.ctx?.state,
    label: document.querySelector('#sound-state').textContent,
    bgm: (() => {
      const bgm = window.__NOEL__.state.sound.bgm;
      return bgm
        ? {
            loop: bgm.loop,
            paused: bgm.paused,
            time: bgm.currentTime,
            duration: bgm.duration,
            volume: bgm.volume,
            readyState: bgm.readyState,
            error: bgm.error?.message || null,
          }
        : null;
    })(),
  }));
  assert.equal(soundOn.pressed, 'true');
  assert.equal(soundOn.enabled, true);
  assert.equal(soundOn.ctx, 'running');
  assert.ok(soundOn.bgm, 'The supplied 星夜篇 background track was not created');
  assert.equal(soundOn.bgm.loop, true, 'The background track is not looping');
  assert.equal(soundOn.bgm.paused, false, 'The background track did not start');
  assert.ok(soundOn.bgm.time > 0.25, `The background track is not advancing: ${soundOn.bgm.time}`);
  assert.ok(soundOn.bgm.duration > 70 && soundOn.bgm.duration < 80, `Unexpected background track duration: ${soundOn.bgm.duration}`);
  assert.ok(soundOn.bgm.readyState >= 2, 'The background track has not decoded');
  assert.equal(soundOn.bgm.error, null);
  assert.ok(soundOn.bgm.volume > 0.05, 'The background track fade-in did not happen');
  await page.screenshot({ path: resolve(outDir, 'qa-sound-on.png') });
  await page.keyboard.press('m');
  await page.waitForTimeout(350);
  const soundOff = await page.evaluate(() => ({
    pressed: document.querySelector('#sound-toggle').getAttribute('aria-pressed'),
    enabled: window.__NOEL__.state.sound.enabled,
    bgmPaused: window.__NOEL__.state.sound.bgm?.paused,
  }));
  assert.equal(soundOff.enabled, false);
  assert.equal(soundOff.bgmPaused, true, 'The background track kept playing after mute');
  report.checks.sound = { soundOn, soundOff };

  // Compose validation + persistence.
  await page.click('.chapter.is-active [data-open="compose"]');
  await page.waitForSelector('#compose-dialog[open]');
  const inputBox = await page.locator('#wish-input').boundingBox();
  await page.mouse.move(
    Math.round(inputBox.x + inputBox.width / 2),
    Math.round(inputBox.y + inputBox.height / 2),
  );
  await page.waitForTimeout(400);
  const modalCursor = await page.evaluate(() => {
    const dialog = document.querySelector('#compose-dialog');
    const input = document.querySelector('#wish-input');
    const submit = document.querySelector('#wish-form button[type="submit"]');
    const ring = document.querySelector('#cursor');
    return {
      htmlHasCustomCursor: document.documentElement.classList.contains('has-cursor'),
      htmlModalOpen: document.documentElement.classList.contains('is-modal-open'),
      dialogCursor: getComputedStyle(dialog).cursor,
      inputCursor: getComputedStyle(input).cursor,
      submitCursor: getComputedStyle(submit).cursor,
      ringOpacity: getComputedStyle(ring).opacity,
    };
  });
  assert.equal(modalCursor.htmlHasCustomCursor, true);
  assert.equal(modalCursor.htmlModalOpen, true);
  assert.equal(modalCursor.dialogCursor, 'default', 'Dialog backdrop lost its native cursor');
  assert.equal(modalCursor.inputCursor, 'text', 'Textarea did not get a native text cursor');
  assert.equal(modalCursor.submitCursor, 'pointer', 'Dialog button did not get a native pointer cursor');
  assert.ok(
    Number(modalCursor.ringOpacity) < 0.05,
    `Custom cursor should be hidden inside a top-layer dialog: ${modalCursor.ringOpacity}`,
  );
  await page.click('#wish-form button[type="submit"]');
  await page.waitForTimeout(150);
  const emptyError = await page.locator('#wish-error').innerText();
  assert.ok(emptyError.length > 3, 'Empty wish did not show a validation message');
  await page.fill('#wish-input', '好');
  await page.click('#wish-form button[type="submit"]');
  await page.waitForTimeout(150);
  const shortError = await page.locator('#wish-error').innerText();
  assert.ok(shortError.length > 3, 'One-character wish was not rejected');
  await page.fill('#wish-input', '愿所有奔赴，都有星光回应。');
  await page.fill('#wish-name', '冬夜旅人');
  const countBefore = Number(await page.locator('#wish-count').innerText());
  await page.click('#wish-form button[type="submit"]');
  await page.waitForTimeout(900);
  const countAfter = Number(await page.locator('#wish-count').innerText());
  assert.equal(countAfter, countBefore + 1, 'Wish count did not increase');
  assert.equal(await page.locator('dialog[open]').count(), 0, 'Compose dialog stayed open after submit');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('noel-winter-wishes-v1') || '[]'));
  assert.equal(stored.length, 1, 'User wish was not persisted');
  assert.equal(stored[0].text, '愿所有奔赴，都有星光回应。');
  const afterCloseCursor = await page.evaluate(() => {
    const app = window.__NOEL__.state;
    const ring = document.querySelector('#cursor');
    return {
      pointer: [app.pointerX, app.pointerY],
      transform: ring.style.transform,
      opacity: getComputedStyle(ring).opacity,
      htmlModalOpen: document.documentElement.classList.contains('is-modal-open'),
      canvasCursor: getComputedStyle(document.querySelector('#scene')).cursor,
    };
  });
  assert.equal(afterCloseCursor.htmlModalOpen, false);
  assert.equal(afterCloseCursor.opacity, '1', 'Custom cursor did not reappear after closing the dialog');
  const cursorTranslation = afterCloseCursor.transform.match(
    /translate3d\(([-\d.]+)px,\s*([-\d.]+)px,\s*0(?:px)?\)/,
  );
  assert.ok(cursorTranslation, `Unexpected cursor transform: ${afterCloseCursor.transform}`);
  assert.ok(
    Math.abs(Number(cursorTranslation[1]) - afterCloseCursor.pointer[0]) < 0.05 &&
      Math.abs(Number(cursorTranslation[2]) - afterCloseCursor.pointer[1]) < 0.05,
    'Custom cursor did not snap back to the last pointer position after closing the dialog',
  );
  assert.equal(afterCloseCursor.canvasCursor, 'none', 'Native cursor was not hidden again after the dialog closed');
  await page.screenshot({ path: resolve(outDir, 'qa-after-dialog.png') });
  report.checks.compose = {
    emptyError,
    shortError,
    countBefore,
    countAfter,
    stored,
    modalCursor,
    afterCloseCursor,
  };

  // Dynamic viewport height (mobile toolbars) is tracked in px so chapter 5 stays reachable.
  await page.setViewportSize({ width: 1440, height: 760 });
  await page.waitForTimeout(500);
  const resizeInfo = await page.evaluate(() => {
    window.__NOEL__.snap(1);
    return {
      vh: getComputedStyle(document.documentElement).getPropertyValue('--app-height').trim(),
      innerHeight: window.innerHeight,
    };
  });
  await page.waitForTimeout(500);
  const bottom = await page.evaluate(() => ({
    raw: window.__NOEL__.state.rawProgress,
    active: window.__NOEL__.state.activeChapter,
    scrollY: window.scrollY,
    maxScroll: document.documentElement.scrollHeight - window.innerHeight,
    progressTransform: document.querySelector('#top-progress-fill').style.transform,
  }));
  assert.equal(resizeInfo.vh, '760px', '--app-height did not update on resize');
  assert.equal(bottom.active, 4, 'Chapter 5 was not reachable after the viewport resize');
  assert.ok(bottom.raw > 0.999, `Scroll never reached 1 after resize: ${JSON.stringify(bottom)}`);
  report.checks.resizeAndBottom = { resizeInfo, bottom };

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__NOEL__), null, { timeout: 90000 });
  await page.waitForTimeout(800);
  const persistedAfterReload = await page.evaluate(() => ({
    count: document.querySelector('#wish-count').textContent,
    stored: JSON.parse(localStorage.getItem('noel-winter-wishes-v1') || '[]'),
    userOrbs: window.__NOEL__.state.world.wishOrbs.orbs.filter((orb) => orb.user).length,
  }));
  assert.equal(persistedAfterReload.count, '8');
  assert.equal(persistedAfterReload.userOrbs, 1);
  report.checks.persistenceAfterReload = persistedAfterReload;

  metrics = await page.evaluate(() => window.__NOEL__.getMetrics());
  report.checks.desktopFinalMetrics = metrics;
  await context.close();
}

/* ------------------------------ 2. Mobile QA ------------------------------ */

{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  attachLogs(page, 'mobile');
  await page.goto('http://127.0.0.1:4173/?debug=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__NOEL__), null, { timeout: 90000 });
  await page.waitForTimeout(3800);
  const mobileInitial = await page.evaluate(() => ({
    ...window.__NOEL__.getMetrics(),
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    canvas: [document.querySelector('#scene').width, document.querySelector('#scene').height],
    mobileQuality: window.__NOEL__.state.mobile,
  }));
  assert.equal(mobileInitial.mobileQuality, true);
  assert.equal(mobileInitial.overflow, false, 'Mobile page has horizontal overflow');
  assert.ok(mobileInitial.fps > 22, `Mobile fps too low: ${mobileInitial.fps}`);
  report.checks.mobileInitial = mobileInitial;

  await page.evaluate(() => window.__NOEL__.snap(0.5));
  await page.waitForTimeout(850);
  const mobileOrb = await page.evaluate(() => {
    const app = window.__NOEL__.state;
    const canvasEl = document.querySelector('#scene');
    for (const orb of app.world.wishOrbs.orbs) {
      const p = orb.position.clone().project(app.camera);
      const x = (p.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-p.y * 0.5 + 0.5) * window.innerHeight;
      if (p.z > -1 && p.z < 1 && x > 20 && x < window.innerWidth - 20 && y > 140 && y < 520) {
        if (document.elementFromPoint(x, y) === canvasEl) return { x, y, text: orb.text };
      }
    }
    return null;
  });
  assert.ok(mobileOrb, 'No tappable wish orb found on mobile');
  await page.touchscreen.tap(mobileOrb.x, mobileOrb.y);
  await page.waitForSelector('#wish-dialog[open]', { timeout: 4000 });
  assert.equal(await page.locator('#wish-dialog-text').innerText(), mobileOrb.text);
  await page.screenshot({ path: resolve(outDir, 'qa-mobile-wish.png') });
  await page.click('#wish-dialog .dialog__ok');
  await page.waitForTimeout(300);

  await page.click('.chapter.is-active [data-open="compose"]');
  await page.waitForSelector('#compose-dialog[open]');
  const dialogBox = await page.evaluate(() => {
    const rect = document.querySelector('#compose-dialog').getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, vh: innerHeight, fits: rect.top >= 0 && rect.bottom <= innerHeight };
  });
  assert.equal(dialogBox.fits, true, 'Compose dialog does not fit the mobile viewport');
  await page.fill('#wish-input', '愿今夜的灯，照亮你明年的路。');
  await page.click('#wish-form button[type="submit"]');
  await page.waitForTimeout(800);
  assert.equal(await page.locator('#wish-count').innerText(), '8');
  await page.screenshot({ path: resolve(outDir, 'qa-mobile-after-wish.png') });
  report.checks.mobileWish = { mobileOrb, dialogBox, count: '8' };

  // Mobile dock button triggers the full celebration.
  await page.tap('.dock-btn[data-action="fireworks"]');
  await page.waitForTimeout(600);
  const mobileEnergy = await page.evaluate(() => window.__NOEL__.state.energy);
  assert.ok(mobileEnergy > 0.4, `Mobile fireworks button did not launch: ${mobileEnergy}`);
  await context.close();
}

/* -------------------------- 3. Reduced motion QA -------------------------- */

{
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  attachLogs(page, 'reduced');
  await page.goto('http://127.0.0.1:4173/?debug=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.__NOEL__), null, { timeout: 90000 });
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight - window.innerHeight);
  });
  await page.waitForTimeout(1500);
  const reduced = await page.evaluate(() => ({
    flag: window.__NOEL__.state.reducedMotion,
    active: window.__NOEL__.state.activeChapter,
    raw: window.__NOEL__.state.rawProgress,
    energy: window.__NOEL__.state.energy,
    autoShown: window.__NOEL__.state.finaleAutoShown,
    queue: window.__NOEL__.state.world.fireworks.queue.length,
    alive: window.__NOEL__.state.world.fireworks.alive,
  }));
  assert.equal(reduced.flag, true);
  assert.equal(reduced.active, 4);
  assert.ok(reduced.raw > 0.99, 'Reduced-motion scroll did not reach the end');
  assert.equal(reduced.autoShown, false, 'Reduced-motion mode auto-launched fireworks');
  assert.equal(reduced.energy, 0, 'Reduced-motion mode added celebration energy automatically');
  report.checks.reducedMotion = reduced;
  await page.screenshot({ path: resolve(outDir, 'qa-reduced-motion.png') });
  await context.close();
}

/* ------------------------- 4. Standalone file QA -------------------------- */

{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  attachLogs(page, 'file');
  const fileUrl = `file:///${resolve('noel.html').replaceAll('\\', '/')}?debug=1`;
  await page.goto(fileUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitReady(page);
  await page.waitForTimeout(3600);
  const fileInfo = await page.evaluate(() => ({
    title: document.title,
    fallbackHidden: document.querySelector('#fallback').hidden,
    loaderHidden: document.querySelector('#loader').hidden,
    canvas: [document.querySelector('#scene').width, document.querySelector('#scene').height],
    resources: performance.getEntriesByType('resource').map((item) => item.name.slice(0, 36)),
  }));
  assert.equal(fileInfo.title, 'zzx · NOËL · 星夜颂歌 — 一场会发光的圣诞电影');
  assert.equal(fileInfo.fallbackHidden, true);
  assert.equal(fileInfo.loaderHidden, true);
  await page.click('#sound-toggle');
  await page.waitForTimeout(700);
  assert.equal(await page.locator('#sound-toggle').getAttribute('aria-pressed'), 'true');
  const fileBgm = await page.evaluate(() => {
    const bgm = window.__NOEL__.state.sound.bgm;
    return bgm ? { paused: bgm.paused, loop: bgm.loop, time: bgm.currentTime, duration: bgm.duration } : null;
  });
  assert.ok(fileBgm && !fileBgm.paused && fileBgm.loop && fileBgm.time > 0.2 && fileBgm.duration > 70, 'The standalone file did not play the supplied background music');
  await page.screenshot({ path: resolve(outDir, 'qa-standalone-file.png') });
  report.checks.standalone = { ...fileInfo, bgm: fileBgm };
  await context.close();
}

await browser.close();

/* ------------------------- 5. No-WebGL fallback QA ------------------------ */

{
  const fallbackBrowser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--disable-webgl', '--disable-webgl2', '--disable-3d-apis'],
  });
  try {
    const page = await fallbackBrowser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto('http://127.0.0.1:4173/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(2600);
    const fallbackInfo = await page.evaluate(() => ({
      fallbackHidden: document.querySelector('#fallback').hidden,
      bodyClass: document.body.className,
      fallbackText: document.querySelector('#fallback').innerText.slice(0, 80),
    }));
    assert.equal(fallbackInfo.fallbackHidden, false, 'Fallback was not shown without WebGL');
    assert.ok(fallbackInfo.bodyClass.includes('no-webgl'));
    report.checks.fallback = fallbackInfo;
    await page.screenshot({ path: resolve(outDir, 'qa-fallback.png') });
    await page.close();
  } finally {
    await fallbackBrowser.close();
  }
}

report.issues = [...new Set(report.issues)];
await writeFile(resolve(outDir, 'qa-report.json'), JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify(report, null, 2));
if (report.issues.length) process.exitCode = 1;
