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

  // The first screen itself must offer a direct galaxy entry — no prior
  // scrolling, no watching the five-scene story, no epilogue unlock.
  const directEntry = await page.evaluate(() => {
    const cta = document.querySelector('.hero__galaxy-cta');
    const box = cta?.getBoundingClientRect();
    return {
      exists: Boolean(cta),
      text: cta?.innerText.replace(/\s+/g, ' '),
      visible: Boolean(box && box.width > 0 && box.height > 0 && box.top >= 0 && box.bottom <= innerHeight),
      scrollY: window.scrollY,
      activeChapter: window.__NOEL__.state.activeChapter,
      inStoryLocked: Boolean(cta?.closest('.chapter')?.inert),
    };
  });
  assert.equal(directEntry.exists, true);
  assert.ok(directEntry.visible, 'The galaxy entry is not visible on the first screen');
  assert.equal(directEntry.scrollY, 0);
  assert.equal(directEntry.activeChapter, 0);
  assert.equal(directEntry.inStoryLocked, false);
  await page.click('.hero__galaxy-cta');
  await page.waitForFunction(
    () => window.__NOEL__.galaxy.isOpen && !window.__NOEL__.galaxy.isRestarting,
    null,
    { timeout: 30000 },
  );
  await page.waitForTimeout(450);
  const directOpened = await page.evaluate(() => ({
    open: window.__NOEL__.galaxy.isOpen,
    storyStillAt: window.__NOEL__.state.activeChapter,
    brandLogo: (() => {
      const img = document.querySelector('.galaxy__brand-logo');
      return { loaded: Boolean(img?.complete && img.naturalWidth > 0), width: img?.naturalWidth || 0 };
    })(),
    brandText: document.querySelector('.galaxy__brand')?.innerText.replace(/\s+/g, ' '),
  }));
  assert.equal(directOpened.open, true);
  assert.equal(directOpened.storyStillAt, 0, 'The direct entry unexpectedly moved the main story first');
  assert.equal(directOpened.brandLogo.loaded, true, 'The galaxy top-bar zzx logo did not load');
  assert.ok(directOpened.brandText.includes('zzx'));
  report.checks.directEntry = { directEntry, directOpened };
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1100);
  assert.equal(await page.evaluate(() => window.__NOEL__.galaxy.isOpen), false);
  assert.equal(await page.evaluate(() => window.__NOEL__.state.activeChapter), 0);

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
    brandLogoLoaded: Boolean(
      document.querySelector('.galaxy__brand-logo')?.complete && document.querySelector('.galaxy__brand-logo')?.naturalWidth > 0,
    ),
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
  assert.ok(
    Math.abs(opened.historyState.audio.duration - 50.27) < 0.2,
    `Unexpected full-song duration: ${opened.historyState.audio.duration}`,
  );
  assert.equal(opened.historyState.audio.elementPaused, false, 'The supplied Mariah Carey track did not start');
  assert.ok(opened.historyState.audio.readyState >= 2, 'The supplied track is not decoded');
  assert.ok(opened.historyState.audio.volume > 0.3, 'The galaxy song fade-in did not advance');
  assert.ok(opened.historyState.audio.time > 0.3, 'The galaxy song clock is not advancing');
  assert.equal(opened.historyState.audio.error, null);
  assert.equal(opened.historyState.duration > 50 && opened.historyState.duration < 51, true);
  assert.equal(opened.title.replace(/\s+/g, ''), '鎏金星河圣夜织梦');
  assert.equal(opened.titleAriaHidden, 'true', 'Title should still be hidden at the opening');
  assert.equal(opened.focus, 'galaxy-back');
  assert.equal(opened.brandLogoLoaded, true);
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
    pressed: document.querySelector('#galaxy-sound').getAttribute('aria-pressed'),
    offClass: document.querySelector('#galaxy-sound').classList.contains('is-off'),
    state: window.__NOEL__.galaxy.audio.getState(),
  }));
  assert.equal(muted.muted, true);
  assert.equal(muted.pressed, 'false');
  assert.equal(muted.offClass, true);
  assert.equal(muted.state.elementMuted, true, 'The audio element was not muted');
  assert.equal(muted.state.elementPaused, false, 'Muting should not pause the song');
  await page.click('#galaxy-sound');
  await page.waitForTimeout(500);
  const unmuted = await page.evaluate(() => ({
    muted: window.__NOEL__.galaxy.audio.muted,
    pressed: document.querySelector('#galaxy-sound').getAttribute('aria-pressed'),
    state: window.__NOEL__.galaxy.audio.getState(),
  }));
  assert.equal(unmuted.muted, false);
  assert.equal(unmuted.pressed, 'true');
  assert.equal(unmuted.state.elementMuted, false, 'The audio element did not unmute');
  assert.ok(unmuted.state.time > muted.state.time + 0.25, 'The song did not keep playing under mute');
  report.checks.mute = { muted, unmuted };

  // Replay restarts both the audio clock and visuals.
  await page.click('#galaxy-replay');
  await page.waitForTimeout(120);
  const replaying = await page.evaluate(() => ({
    time: window.__NOEL__.galaxy.audio.time,
    ended: window.__NOEL__.galaxy.isEnded,
    usingAudioClock: window.__NOEL__.galaxy.audio.usingAudioClock,
    elementPaused: window.__NOEL__.galaxy.audio.getState().elementPaused,
    currentTime: window.__NOEL__.galaxy.audio.getState().currentTime,
  }));
  assert.ok(replaying.time < 0.8, `Replay did not reset media time: ${replaying.time}`);
  assert.equal(replaying.ended, false);
  assert.equal(replaying.usingAudioClock, true);
  assert.equal(replaying.elementPaused, false);
  await page.waitForTimeout(950);
  const replayingLater = await page.evaluate(() => window.__NOEL__.galaxy.audio.time);
  assert.ok(replayingLater > replaying.time + 0.6, 'Replay did not keep playing');
  report.checks.replay = { replaying, replayingLater };

  // Jump close to the end of the supplied 50.27s song; title and final controls must settle.
  await page.evaluate(() => {
    const g = window.__NOEL__.galaxy;
    g.audio.seek(Math.max(0, g.duration - 0.9));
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
    total: document.querySelector('#galaxy-time-total').textContent,
    topOpacity: getComputedStyle(document.querySelector('.galaxy__top')).opacity,
  }));
  assert.equal(ended.ended, true);
  assert.equal(ended.idle, false, 'Controls should stay visible after the film ends');
  assert.equal(ended.endedClass, true);
  assert.equal(ended.titleVisible, true);
  assert.equal(ended.titleAriaHidden, 'false');
  assert.ok(Number(ended.titleOpacity) > 0.9, 'Title was not visible at the end');
  assert.equal(ended.time, '50.3');
  assert.ok(ended.total.includes('50.3'), `Unexpected total duration label: ${ended.total}`);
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
    bgmPaused: window.__NOEL__.state.sound.bgm?.paused,
    bgmTime: window.__NOEL__.state.sound.bgm?.currentTime,
  }));
  assert.equal(radioOn.enabled, true);
  assert.equal(radioOn.bgmPaused, false, 'The supplied starry-night BGM did not start with the radio');
  await openGalaxy(page);
  await page.waitForTimeout(650);
  const radioDuring = await page.evaluate(() => ({
    enabled: window.__NOEL__.state.sound.enabled,
    scenePaused: window.__NOEL__.state.sound.scenePaused,
    ctxState: window.__NOEL__.state.sound.ctx?.state || 'none',
    bgmPaused: window.__NOEL__.state.sound.bgm?.paused,
    bgmTime: window.__NOEL__.state.sound.bgm?.currentTime,
    galaxyAudioRunning: window.__NOEL__.galaxy.debugState().audio.ctxState,
  }));
  assert.equal(radioDuring.enabled, true, 'Radio preference got lost when entering galaxy');
  assert.equal(radioDuring.scenePaused, true, 'Original radio did not duck during galaxy');
  assert.equal(radioDuring.bgmPaused, true, 'The starry-night BGM did not pause while galaxy took over');
  assert.equal(radioDuring.galaxyAudioRunning, 'running');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(900);
  const radioAfter = await page.evaluate(() => ({
    enabled: window.__NOEL__.state.sound.enabled,
    scenePaused: window.__NOEL__.state.sound.scenePaused,
    ctxState: window.__NOEL__.state.sound.ctx?.state || 'none',
    pressed: document.querySelector('#sound-toggle').getAttribute('aria-pressed'),
    bgmPaused: window.__NOEL__.state.sound.bgm?.paused,
    bgmTime: window.__NOEL__.state.sound.bgm?.currentTime,
  }));
  assert.equal(radioAfter.enabled, true);
  assert.equal(radioAfter.scenePaused, false, 'Original radio did not resume after galaxy');
  assert.equal(radioAfter.ctxState, 'running');
  assert.equal(radioAfter.pressed, 'true');
  assert.equal(radioAfter.bgmPaused, false, 'The starry-night BGM did not resume after leaving galaxy');
  assert.ok(radioAfter.bgmTime > radioDuring.bgmTime + 0.45, 'The starry-night BGM did not continue from where it paused');
  await page.click('#sound-toggle');
  await page.waitForTimeout(450);
  assert.equal(await page.evaluate(() => window.__NOEL__.state.sound.bgm?.paused), true, 'The BGM did not stop when the radio was switched off');
  report.checks.radioHandoff = { radioOn, radioDuring, radioAfter };

  // Choreography invariants: two comets grow the tree, it is complete before
  // the single blast, and only one burst system exists.
  await openGalaxy(page);
  await page.waitForTimeout(500);
  const choreography = await page.evaluate(async () => {
    const galaxy = window.__NOEL__.galaxy;
    const debug = galaxy.visuals.debug;
    const snap = {};
    for (const time of [3.2, 5.2, 7.0, 7.7, 8.0, 8.4, 10.3, 24.0, 45.0]) {
      galaxy.debugSeek(time, { hideChrome: true });
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      snap[time] = {
        weaverRoot: debug.weaverRoot.visible,
        treeGroup: debug.treeGroup.visible,
        topAtom: debug.topAtom.visible,
        burstVisible: debug.burstSystems[0].points.visible,
        burstCount: debug.burstSystems.length,
        headsCount: debug.weaverHeads.length,
        cometRibbons: debug.weaverCometRibbons.length,
        ornamentsVisible: debug.ornamentGroup.visible,
        goldOrbitsVisible: debug.goldOrbitField.points.visible,
        snowVisible: debug.snowField.points.visible,
        giftsVisible: debug.giftGroup.visible,
        titleVisible: document.querySelector('#galaxy-copy').classList.contains('is-visible'),
        phaseName: document.querySelector('#galaxy-phase-name').textContent,
      };
    }
    return {
      snap,
      depositRange: debug.depositRange,
      blastTime: debug.burstSystems[0].start,
      trailLife: debug.trailLife,
      counts: {
        ornaments: debug.ornaments.length,
        ornamentStars: debug.ornamentStars.length,
        specialOrnaments: debug.specialOrnaments.length,
        snowflakes: debug.snowField.count,
        goldBeads: debug.goldOrbitField.points.geometry.attributes.position.count,
        gifts: debug.gifts.length,
        canes: debug.canes.length,
      },
    };
  });
  assert.ok(choreography.depositRange.count > 12000, 'The woven tree has too few particles');
  assert.ok(choreography.depositRange.min >= 2.57, 'Tree particles appeared before the weavers launched');
  assert.ok(choreography.depositRange.max < 7.7, 'Some tree particles are still being laid after the tree should be complete');
  assert.ok(choreography.depositRange.max + 0.28 < choreography.blastTime - 0.25, 'The blast does not leave time for a complete tree');
  assert.equal(choreography.snap[3.2].weaverRoot, true);
  assert.equal(choreography.snap[3.2].treeGroup, true);
  assert.equal(choreography.snap[3.2].burstVisible, false, 'Blast fired before the tree was built');
  assert.equal(choreography.snap[5.2].weaverRoot, true);
  assert.equal(choreography.snap[5.2].burstVisible, false);
  assert.equal(choreography.snap[7.7].topAtom, true, 'Top atom did not appear when the tree was complete');
  assert.equal(choreography.snap[7.7].burstVisible, false);
  assert.equal(choreography.snap[8.0].burstVisible, false, 'Blast fired before the 8.23 s beat');
  assert.equal(choreography.snap[8.0].weaverRoot, false, 'Comet heads overstayed the completed tree');
  assert.equal(choreography.snap[8.4].burstVisible, true, 'The single blast did not fire on the 8.23 s beat');
  assert.equal(choreography.snap[8.4].burstCount, 1, 'More than one dust burst system exists');
  assert.equal(choreography.snap[8.4].headsCount, 2, 'The build must have exactly two comet heads');
  assert.equal(choreography.snap[8.4].cometRibbons, 2, 'The build must have exactly two comet ribbons');
  assert.ok(Math.abs(choreography.blastTime - 8.2271) < 0.01, `Unexpected blast time ${choreography.blastTime}`);
  assert.ok(choreography.trailLife < 0.7, `Comet tails were not shortened: ${choreography.trailLife}`);
  assert.ok(choreography.counts.ornaments >= 20, 'Festive baubles are missing');
  assert.ok(choreography.counts.ornamentStars >= 6, 'Hanging little stars are missing');
  assert.ok(choreography.counts.specialOrnaments >= 3, 'Stockings / bells are missing');
  assert.ok(choreography.counts.snowflakes > 40, 'Snowflakes are missing');
  assert.ok(choreography.counts.goldBeads > 200, 'Loose golden bead orbits are missing');
  assert.ok(choreography.counts.gifts >= 3, 'Gift boxes are missing');
  assert.equal(choreography.counts.canes, 2, 'Pair of candy canes is missing');
  assert.equal(choreography.snap[3.2].ornamentsVisible, false, 'Ornaments appeared before the tree was built');
  assert.equal(choreography.snap[7.7].ornamentsVisible, true, 'Ornaments did not arrive with the completed tree');
  assert.equal(choreography.snap[7.7].goldOrbitsVisible, true, 'Gold bead orbits did not arrive with the completed tree');
  assert.equal(choreography.snap[7.7].snowVisible, true, 'Snowfall is missing during the weave');
  assert.equal(choreography.snap[7.7].giftsVisible, false, 'Gifts appeared before the blast');
  assert.equal(choreography.snap[8.4].ornamentsVisible, true);
  assert.equal(choreography.snap[8.4].giftsVisible, true, 'Gifts did not arrive with the galaxy base after the blast');
  assert.equal(choreography.snap[8.4].snowVisible, true);
  assert.equal(choreography.snap[10.3].titleVisible, false, 'Title appeared too early');
  assert.equal(choreography.snap[24.0].titleVisible, true, 'Title did not remain through the extended song hold');
  assert.equal(choreography.snap[24.0].phaseName, '圣夜定格');
  assert.equal(choreography.snap[24.0].ornamentsVisible, true, 'Festive ornaments disappeared during the song hold');
  assert.equal(choreography.snap[24.0].giftsVisible, true, 'Gifts disappeared during the song hold');
  assert.equal(choreography.snap[24.0].goldOrbitsVisible, true, 'Gold bead orbits stopped during the song hold');
  assert.equal(choreography.snap[24.0].snowVisible, true, 'Snowfall stopped during the song hold');
  assert.equal(choreography.snap[24.0].burstVisible, false, 'The blast should only be a brief moment');
  assert.equal(choreography.snap[24.0].treeGroup, true);
  assert.equal(choreography.snap[45.0].titleVisible, true, 'Title did not hold until the end of the song');
  assert.equal(choreography.snap[45.0].ornamentsVisible, true);
  report.checks.choreography = choreography;
  await page.keyboard.press('Escape');
  await page.waitForTimeout(900);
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
  assert.equal(mobileOpened.state.audio.elementPaused, false, 'The Mariah Carey track did not start on mobile');
  assert.ok(mobileOpened.state.audio.time > 0.2, 'The mobile background song clock is not advancing');
  assert.ok(mobileOpened.state.audio.duration > 50, 'Unexpected mobile song duration');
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
