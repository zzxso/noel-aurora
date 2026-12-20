import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const executablePath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find((item) => existsSync(item));
if (!executablePath) throw new Error('No Chromium browser found');

const launchArgs = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'];
const browser = await chromium.launch({ executablePath, headless: true, args: launchArgs });
const outDir = resolve('screenshots');
await mkdir(outDir, { recursive: true });
const report = { checks: {}, issues: [] };

function wire(page, label) {
  page.on('console', (message) => {
    if (message.type() === 'error') report.issues.push(`[${label}][console] ${message.text().slice(0, 1000)}`);
  });
  page.on('pageerror', (error) => report.issues.push(`[${label}][pageerror] ${error.message}`));
  page.on('requestfailed', (request) => {
    if (!request.url().startsWith('data:')) report.issues.push(`[${label}][request] ${request.url()}`);
  });
}

async function loadDebug(page) {
  await page.goto('http://127.0.0.1:4173/?debug=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => window.__NOEL__ && document.body.classList.contains('is-ready'), null, {
    timeout: 90000,
  });
  await page.waitForTimeout(600);
}

async function openGalaxy(page, viaTouch = false) {
  if (viaTouch) await page.tap('.dock-btn--galaxy');
  else await page.click('.dock-btn--galaxy');
  await page.waitForFunction(
    () => window.__NOEL__.galaxy.isOpen && !window.__NOEL__.galaxy.isRestarting,
    null,
    { timeout: 30000 },
  );
  await page.waitForTimeout(250);
}

/* ----------------------------- 1. Desktop flow ---------------------------- */

{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  wire(page, 'desktop-galaxy');
  await loadDebug(page);

  // Existing five-scene state before entering.
  const before = await page.evaluate(() => ({
    active: window.__NOEL__.state.activeChapter,
    scrollY: window.scrollY,
    mainSound: window.__NOEL__.state.sound.enabled,
    mainFps: window.__NOEL__.getMetrics().fps,
  }));

  await openGalaxy(page);
  await page.waitForTimeout(800);

  const opened = await page.evaluate(() => ({
    open: window.__NOEL__.galaxy.isOpen,
    mainFlag: window.__NOEL__.state.galaxyOpen,
    hidden: document.querySelector('#galaxy-experience').hidden,
    display: getComputedStyle(document.querySelector('#galaxy-experience')).display,
    bodyClass: document.body.className,
    htmlClass: document.documentElement.className,
    storyInert: document.querySelector('#story').inert,
    headerInert: document.querySelector('.site-header').inert,
    historyState: window.__NOEL__.galaxy.debugState(),
    canvas: [
      document.querySelector('#galaxy-canvas').width,
      document.querySelector('#galaxy-canvas').height,
    ],
    title: document.querySelector('#galaxy-title').innerText,
    titleAriaHidden: document.querySelector('#galaxy-copy').getAttribute('aria-hidden'),
    focus: document.activeElement?.id,
  }));
  assert.equal(opened.open, true);
  assert.equal(opened.mainFlag, true);
  assert.equal(opened.hidden, false);
  assert.equal(opened.display, 'block');
  assert.ok(opened.bodyClass.includes('is-galaxy-mode'));
  assert.ok(opened.htmlClass.includes('is-galaxy-mode'));
  assert.equal(opened.storyInert, true, 'Main story is not inert behind the new scene');
  assert.equal(opened.headerInert, true, 'Main header is not inert behind the new scene');
  assert.equal(opened.historyState.audio.usingAudioClock, true, 'Audio clock is not driving the show');
  assert.equal(opened.historyState.audio.ctxState, 'running');
  assert.ok(opened.historyState.audio.scheduledNodes > 500, 'Score was not scheduled');
  assert.ok(opened.historyState.audio.level > 0.004, `Audio silent after open: ${opened.historyState.audio.level}`);
  assert.equal(opened.title.replace(/\s+/g, ''), '鎏金星河圣夜织梦');
  assert.equal(opened.titleAriaHidden, 'true', 'Title should still be hidden at the opening');
  assert.equal(opened.focus, 'galaxy-back');
  assert.ok(opened.canvas[0] >= 2500 && opened.canvas[1] >= 1500, 'Galaxy canvas is unexpectedly small');
  await page.screenshot({ path: resolve(outDir, 'galaxy-desktop-opening.png') });
  report.checks.opened = { before, opened };

  // Audio clock is master: elapsed clock time and media time move together.
  const tA = await page.evaluate(() => ({ t: window.__NOEL__.galaxy.audio.time, wall: performance.now() }));
  await page.waitForTimeout(700);
  const tB = await page.evaluate(() => ({ t: window.__NOEL__.galaxy.audio.time, wall: performance.now() }));
  const mediaDelta = tB.t - tA.t;
  const wallDelta = (tB.wall - tA.wall) / 1000;
  assert.ok(Math.abs(mediaDelta - wallDelta) < 0.09, `Clock drift too large: media=${mediaDelta} wall=${wallDelta}`);

  // Frame cadence during playback.
  const fps = await page.evaluate(
    () =>
      new Promise((resolve) => {
        let frames = 0;
        const start = performance.now();
        function tick(now) {
          frames += 1;
          if (now - start >= 1000) resolve((frames * 1000) / (now - start));
          else requestAnimationFrame(tick);
        }
        requestAnimationFrame(tick);
      }),
  );
  assert.ok(fps > 25, `Galaxy animation fps too low: ${fps}`);
  report.checks.playback = { mediaDelta, wallDelta, fps };

  // Idle chrome fades away, then returns with any mouse movement.
  await page.waitForTimeout(2700);
  const idle = await page.evaluate(() => document.querySelector('#galaxy-experience').classList.contains('is-idle'));
  assert.equal(idle, true, 'Controls did not auto-hide after idling');
  await page.mouse.move(720, 430);
  await page.waitForTimeout(120);
  const awake = await page.evaluate(() => !document.querySelector('#galaxy-experience').classList.contains('is-idle'));
  assert.equal(awake, true, 'Pointer movement did not bring controls back');

  // Pause via the UI, verify media time freezes, resume via Space.
  await page.click('#galaxy-pause');
  await page.waitForTimeout(200);
  const pausedA = await page.evaluate(() => ({
    paused: window.__NOEL__.galaxy.audio.paused,
    time: window.__NOEL__.galaxy.audio.time,
    state: window.__NOEL__.galaxy.debugState(),
  }));
  await page.waitForTimeout(450);
  const pausedB = await page.evaluate(() => window.__NOEL__.galaxy.audio.time);
  assert.equal(pausedA.paused, true);
  assert.ok(Math.abs(pausedB - pausedA.time) < 0.04, 'Visual clock kept moving while paused');
  assert.equal(pausedA.state.isPaused, true);
  assert.equal(await page.locator('#galaxy-pause').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#galaxy-pause .g-btn__label').innerText(), '继续');
  await page.keyboard.press('Space');
  await page.waitForTimeout(550);
  const resumed = await page.evaluate(() => ({
    paused: window.__NOEL__.galaxy.audio.paused,
    time: window.__NOEL__.galaxy.audio.time,
    label: document.querySelector('#galaxy-pause .g-btn__label').textContent,
  }));
  assert.equal(resumed.paused, false);
  assert.ok(resumed.time > pausedB + 0.3, 'Playback did not resume');
  assert.equal(resumed.label, '暂停');
  report.checks.pauseResume = { pausedA, pausedB, resumed };

  // Mute/unmute.
  await page.click('#galaxy-sound');
  await page.waitForTimeout(350);
  const muted = await page.evaluate(() => ({
    muted: window.__NOEL__.galaxy.audio.muted,
    level: window.__NOEL__.galaxy.audio.getLevel(),
    pressed: document.querySelector('#galaxy-sound').getAttribute('aria-pressed'),
    offClass: document.querySelector('#galaxy-sound').classList.contains('is-off'),
  }));
  assert.equal(muted.muted, true);
  assert.equal(muted.pressed, 'false');
  assert.equal(muted.offClass, true);
  assert.ok(muted.level < 0.015, `Audio was still audible after mute: ${muted.level}`);
  await page.click('#galaxy-sound');
  await page.waitForTimeout(500);
  const unmuted = await page.evaluate(() => ({
    muted: window.__NOEL__.galaxy.audio.muted,
    level: window.__NOEL__.galaxy.audio.getLevel(),
    pressed: document.querySelector('#galaxy-sound').getAttribute('aria-pressed'),
  }));
  assert.equal(unmuted.muted, false);
  assert.equal(unmuted.pressed, 'true');
  assert.ok(unmuted.level > 0.003, `Audio did not return after unmute: ${unmuted.level}`);
  report.checks.mute = { muted, unmuted };

  // Replay restarts both the audio clock and visuals.
  await page.click('#galaxy-replay');
  await page.waitForTimeout(120);
  const replaying = await page.evaluate(() => ({
    time: window.__NOEL__.galaxy.audio.time,
    ended: window.__NOEL__.galaxy.isEnded,
    nodes: window.__NOEL__.galaxy.audio.active.length,
    usingAudioClock: window.__NOEL__.galaxy.audio.usingAudioClock,
  }));
  assert.ok(replaying.time < 0.8, `Replay did not reset media time: ${replaying.time}`);
  assert.equal(replaying.ended, false);
  assert.equal(replaying.usingAudioClock, true);
  await page.waitForTimeout(950);
  const replayingLater = await page.evaluate(() => window.__NOEL__.galaxy.audio.time);
  assert.ok(replayingLater > replaying.time + 0.6, 'Replay did not keep playing');
  report.checks.replay = { replaying, replayingLater };

  // Fast-forward to the end of the 18.2s film; title and final controls must settle.
  await page.evaluate(() => {
    const g = window.__NOEL__.galaxy;
    g.audio._wallStart -= 16.6 - g.audio.time;
  });
  await page.waitForFunction(() => window.__NOEL__.galaxy.isEnded, null, { timeout: 8000 });
  await page.waitForTimeout(900);
  const ended = await page.evaluate(() => ({
    ended: window.__NOEL__.galaxy.isEnded,
    idle: document.querySelector('#galaxy-experience').classList.contains('is-idle'),
    endedClass: document.querySelector('#galaxy-experience').classList.contains('is-ended'),
    titleVisible: document.querySelector('#galaxy-copy').classList.contains('is-visible'),
    titleAriaHidden: document.querySelector('#galaxy-copy').getAttribute('aria-hidden'),
    titleOpacity: getComputedStyle(document.querySelector('#galaxy-title')).opacity,
    progress: document.querySelector('#galaxy-progress-fill').style.transform,
    time: document.querySelector('#galaxy-time').textContent,
    pauseLabel: document.querySelector('#galaxy-pause .g-btn__label').textContent,
    phase: document.querySelector('#galaxy-phase-name').textContent,
    topOpacity: getComputedStyle(document.querySelector('.galaxy__top')).opacity,
  }));
  assert.equal(ended.ended, true);
  assert.equal(ended.idle, false, 'Controls should stay visible after the film ends');
  assert.equal(ended.endedClass, true);
  assert.equal(ended.titleVisible, true);
  assert.equal(ended.titleAriaHidden, 'false');
  assert.ok(Number(ended.titleOpacity) > 0.9, 'Title was not visible at the end');
  assert.equal(ended.time, '18.2');
  assert.equal(ended.phase, '圣夜定格');
  assert.equal(ended.pauseLabel, '继续');
  await page.screenshot({ path: resolve(outDir, 'galaxy-desktop-final.png') });
  report.checks.ended = ended;

  // R replays from the end screen, then Esc exits.
  await page.keyboard.press('r');
  await page.waitForFunction(() => !window.__NOEL__.galaxy.isRestarting, null, { timeout: 8000 });
  await page.waitForTimeout(350);
  const afterR = await page.evaluate(() => ({
    ended: window.__NOEL__.galaxy.isEnded,
    time: window.__NOEL__.galaxy.audio.time,
    endedClass: document.querySelector('#galaxy-experience').classList.contains('is-ended'),
  }));
  assert.equal(afterR.ended, false);
  assert.ok(afterR.time < 1.3);
  assert.equal(afterR.endedClass, false);

  await page.keyboard.press('Escape');
  await page.waitForTimeout(1600);
  const closed = await page.evaluate(() => ({
    open: window.__NOEL__.galaxy.isOpen,
    galaxyHidden: document.querySelector('#galaxy-experience').hidden,
    mainFlag: window.__NOEL__.state.galaxyOpen,
    bodyGalaxyClass: document.body.classList.contains('is-galaxy-mode'),
    htmlGalaxyClass: document.documentElement.classList.contains('is-galaxy-mode'),
    storyInert: document.querySelector('#story').inert,
    headerInert: document.querySelector('.site-header').inert,
    focusClass: document.activeElement?.className || '',
    audioStarted: window.__NOEL__.galaxy.audio.started,
    scrollY: window.scrollY,
    activeChapter: window.__NOEL__.state.activeChapter,
    mainFps: window.__NOEL__.getMetrics().fps,
    cursorVisibility: document.querySelector('#cursor').style.visibility,
  }));
  assert.equal(closed.open, false);
  assert.equal(closed.galaxyHidden, true);
  assert.equal(closed.mainFlag, false);
  assert.equal(closed.bodyGalaxyClass, false);
  assert.equal(closed.htmlGalaxyClass, false);
  assert.equal(closed.storyInert, false);
  assert.equal(closed.headerInert, false);
  assert.ok(closed.focusClass.includes('dock-btn--galaxy'), 'Focus did not return to the entry button');
  assert.equal(closed.audioStarted, false, 'Galaxy audio kept playing after exit');
  assert.equal(closed.scrollY, before.scrollY);
  assert.equal(closed.activeChapter, before.active);
  assert.ok(closed.mainFps > 25, `Main scene did not resume at healthy fps: ${closed.mainFps}`);
  report.checks.closed = closed;

  // Original radio integration: pause when galaxy opens, resume when it closes.
  await page.click('#sound-toggle');
  await page.waitForTimeout(700);
  const radioOn = await page.evaluate(() => ({
    enabled: window.__NOEL__.state.sound.enabled,
    pressed: document.querySelector('#sound-toggle').getAttribute('aria-pressed'),
  }));
  assert.equal(radioOn.enabled, true);
  await openGalaxy(page);
  await page.waitForTimeout(650);
  const radioDuring = await page.evaluate(() => ({
    enabled: window.__NOEL__.state.sound.enabled,
    scenePaused: window.__NOEL__.state.sound.scenePaused,
    ctxState: window.__NOEL__.state.sound.ctx?.state || 'none',
  }));
  assert.equal(radioDuring.enabled, true, 'Radio preference got lost when entering galaxy');
  assert.equal(radioDuring.scenePaused, true, 'Original radio did not duck during galaxy');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(900);
  const radioAfter = await page.evaluate(() => ({
    enabled: window.__NOEL__.state.sound.enabled,
    scenePaused: window.__NOEL__.state.sound.scenePaused,
    ctxState: window.__NOEL__.state.sound.ctx?.state || 'none',
    pressed: document.querySelector('#sound-toggle').getAttribute('aria-pressed'),
  }));
  assert.equal(radioAfter.enabled, true);
  assert.equal(radioAfter.scenePaused, false, 'Original radio did not resume after galaxy');
  assert.equal(radioAfter.ctxState, 'running');
  assert.equal(radioAfter.pressed, 'true');
  await page.click('#sound-toggle');
  report.checks.radioHandoff = { radioOn, radioDuring, radioAfter };
  await context.close();
}

/* ------------------------------ 2. Mobile flow ----------------------------- */

{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  wire(page, 'mobile-galaxy');
  await loadDebug(page);
  const overflowBefore = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  assert.equal(overflowBefore, false);
  await openGalaxy(page, true);
  await page.waitForTimeout(600);
  const mobileOpened = await page.evaluate(() => ({
    state: window.__NOEL__.galaxy.debugState(),
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    canvas: [
      document.querySelector('#galaxy-canvas').width,
      document.querySelector('#galaxy-canvas').height,
    ],
    topBar: document.querySelector('.galaxy__top').getBoundingClientRect().toJSON(),
    backBox: document.querySelector('#galaxy-back').getBoundingClientRect().toJSON(),
    controlsBox: document.querySelector('.galaxy__controls').getBoundingClientRect().toJSON(),
    brandBox: document.querySelector('.galaxy__brand').getBoundingClientRect().toJSON(),
  }));
  assert.equal(mobileOpened.state.audio.usingAudioClock, true);
  assert.equal(mobileOpened.state.audio.ctxState, 'running');
  assert.ok(mobileOpened.state.audio.level > 0.003);
  assert.equal(mobileOpened.overflow, false, 'Galaxy scene created horizontal overflow on mobile');
  assert.ok(mobileOpened.canvas[0] === 585 && mobileOpened.canvas[1] === 1266, 'Unexpected mobile canvas size');
  assert.ok(mobileOpened.backBox.right <= mobileOpened.brandBox.left + 3, 'Back button overlaps brand on mobile');
  assert.ok(mobileOpened.brandBox.right <= mobileOpened.controlsBox.left + 3, 'Brand overlaps controls on mobile');
  assert.ok(mobileOpened.controlsBox.right <= 390, 'Controls overflow the mobile viewport');
  report.checks.mobileOpened = { state: mobileOpened.state, overflow: mobileOpened.overflow, canvas: mobileOpened.canvas };

  await page.evaluate(() => window.__NOEL__.galaxy.debugSeek(14.3, { hideChrome: false }));
  await page.waitForTimeout(1900);
  const mobileTitle = await page.evaluate(() => {
    const copy = document.querySelector('#galaxy-copy');
    const title = document.querySelector('#galaxy-title');
    const rect = copy.getBoundingClientRect();
    const hud = document.querySelector('.galaxy__hud').getBoundingClientRect();
    return {
      visible: copy.classList.contains('is-visible'),
      rect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
      hudTop: hud.top,
      titleOpacity: getComputedStyle(title).opacity,
      vw: innerWidth,
      vh: innerHeight,
    };
  });
  assert.equal(mobileTitle.visible, true);
  assert.ok(mobileTitle.rect.left >= 0 && mobileTitle.rect.right <= mobileTitle.vw + 0.5);
  assert.ok(mobileTitle.rect.top > 0 && mobileTitle.rect.bottom <= mobileTitle.hudTop + 2, 'Mobile title overlaps HUD');
  assert.ok(Number(mobileTitle.titleOpacity) > 0.9);
  await page.screenshot({ path: resolve(outDir, 'galaxy-mobile-final.png') });
  report.checks.mobileTitle = mobileTitle;

  await page.evaluate(() => {
    const g = window.__NOEL__.galaxy;
    // Restore live playback from the debug pause before using the controls.
    g.debugTime = null;
    g.debugPaused = false;
  });
  await page.waitForTimeout(200);
  await page.tap('#galaxy-pause');
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.__NOEL__.galaxy.audio.paused), true);
  await page.tap('#galaxy-pause');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.__NOEL__.galaxy.audio.paused), false);
  await page.tap('#galaxy-back');
  await page.waitForTimeout(900);
  const mobileClosed = await page.evaluate(() => ({
    open: window.__NOEL__.galaxy.isOpen,
    hidden: document.querySelector('#galaxy-experience').hidden,
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    mainReady: document.body.classList.contains('is-ready'),
  }));
  assert.equal(mobileClosed.open, false);
  assert.equal(mobileClosed.hidden, true);
  assert.equal(mobileClosed.overflow, false);
  assert.equal(mobileClosed.mainReady, true);
  report.checks.mobileClosed = mobileClosed;
  await context.close();
}

await browser.close();

report.issues = [...new Set(report.issues)];
await writeFile(resolve(outDir, 'galaxy-qa.json'), JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify(report.issues, null, 2));
console.log(
  JSON.stringify(
    {
      fps: Math.round(report.checks.playback?.fps || 0),
      openedCanvas: report.checks.opened?.opened.canvas,
      audio: report.checks.opened?.opened.historyState.audio,
      endedProgress: report.checks.ended?.progress,
      mobileTitle: report.checks.mobileTitle,
      mobileClosed: report.checks.mobileClosed,
    },
    null,
    2,
  ),
);
if (report.issues.length) process.exitCode = 1;
