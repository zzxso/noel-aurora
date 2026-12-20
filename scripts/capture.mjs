import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const chromeCandidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const executablePath = chromeCandidates.find((candidate) => existsSync(candidate));
if (!executablePath) {
  throw new Error('No Chromium browser found. Set CHROME_PATH to a Chrome or Edge executable.');
}

const APP_URL = process.env.APP_URL || 'http://127.0.0.1:4173/';
const outDir = resolve(process.env.SHOT_DIR || 'screenshots');
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: [
    '--use-angle=d3d11',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--autoplay-policy=user-gesture-required',
    '--font-render-hinting=none',
  ],
});

const logs = [];
const results = {};

function wireLogs(page, label) {
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      logs.push(`[${label}][${message.type()}] ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => logs.push(`[${label}][pageerror] ${error.message}`));
  page.on('requestfailed', (request) => logs.push(`[${label}][requestfailed] ${request.url()}`));
}

async function openPage({ viewport, mobile = false }) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    isMobile: mobile,
    hasTouch: mobile,
    acceptDownloads: true,
  });
  const page = await context.newPage();
  wireLogs(page, mobile ? 'mobile' : 'desktop');
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.body.classList.contains('is-ready'), null, {
    timeout: 90000,
  });
  await page.waitForTimeout(mobile ? 3000 : 5200);
  return { context, page };
}

async function scrollToChapter(page, index, settle = 1900) {
  await page.evaluate((i) => {
    const step = document.querySelector(`.scroll-step[data-chapter="${i}"]`);
    window.scrollTo(0, step.getBoundingClientRect().top + window.scrollY);
  }, index);
  await page.waitForTimeout(settle);
}

/* ------------------------------- desktop -------------------------------- */

{
  const { context, page } = await openPage({ viewport: { width: 1440, height: 900 } });
  await page.screenshot({ path: resolve(outDir, 'desktop-01-hero.png') });

  for (let i = 1; i <= 4; i += 1) {
    await scrollToChapter(page, i, i === 4 ? 2400 : 2000);
    await page.screenshot({ path: resolve(outDir, `desktop-0${i + 1}-chapter${i}.png`) });
  }

  // Return to the wish scene.
  await page.click('.chapter-rail__btn[data-goto="2"]');
  await page.waitForTimeout(2100);

  await page.click('.chapter.is-active [data-action="random-wish"]');
  await page.waitForSelector('#wish-dialog[open]');
  await page.waitForTimeout(700);
  await page.screenshot({ path: resolve(outDir, 'desktop-06-wish-card.png') });
  results.wishCard = await page.locator('#wish-dialog-text').innerText();
  await page.click('#wish-dialog [data-close-dialog]');
  await page.waitForTimeout(350);

  await page.click('.chapter.is-active [data-open="compose"]');
  await page.waitForSelector('#compose-dialog[open]');
  await page.fill('#wish-input', '愿所有奔赴，都有星光回应。');
  await page.fill('#wish-name', '冬夜旅人');
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(outDir, 'desktop-07-compose.png') });
  await page.click('#wish-form button[type="submit"]');
  await page.waitForTimeout(1200);
  results.wishCount = await page.locator('#wish-count').innerText();
  results.savedWishes = await page.evaluate(() => localStorage.getItem('noel-winter-wishes-v1'));
  await page.screenshot({ path: resolve(outDir, 'desktop-08-wish-added.png') });

  // Sound toggle (real user gesture).
  await page.click('#sound-toggle');
  await page.waitForTimeout(800);
  results.soundOn = await page.locator('#sound-toggle').getAttribute('aria-pressed');
  await page.click('#sound-toggle');
  await page.waitForTimeout(250);
  results.soundOff = await page.locator('#sound-toggle').getAttribute('aria-pressed');

  // Move to the celebration and launch fireworks.
  await page.click('.chapter-rail__btn[data-goto="3"]');
  await page.waitForTimeout(1800);
  await page.click('.chapter.is-active [data-action="fireworks"]');
  await page.waitForTimeout(1700);
  await page.screenshot({ path: resolve(outDir, 'desktop-09-fireworks.png') });

  // Finale + download snapshot.
  await page.click('.chapter-rail__btn[data-goto="4"]');
  await page.waitForTimeout(2100);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 8000 }),
    page.click('.chapter.is-active [data-action="snapshot"]'),
  ]);
  await download.saveAs(resolve(outDir, 'desktop-10-snapshot.png'));
  results.snapshotName = download.suggestedFilename();

  // Small interaction smoke tests.
  await page.waitForTimeout(600);
  const state = await page.evaluate(() => ({
    activeChapters: document.querySelectorAll('.chapter.is-active').length,
    activeStep: document.querySelector('.chapter.is-active')?.dataset.chapterPanel,
    modalOpen: document.querySelectorAll('dialog[open]').length,
    canvasSize: [document.querySelector('#scene').width, document.querySelector('#scene').height],
    scrollY: Math.round(window.scrollY),
    bodyClasses: document.body.className,
  }));
  results.desktopState = state;
  await context.close();
}

/* -------------------------------- mobile -------------------------------- */

{
  const { context, page } = await openPage({ viewport: { width: 390, height: 844 }, mobile: true });
  await page.screenshot({ path: resolve(outDir, 'mobile-01-hero.png') });
  for (const i of [1, 2, 4]) {
    await scrollToChapter(page, i, 2100);
    await page.screenshot({ path: resolve(outDir, `mobile-0${i + 1}-chapter${i}.png`) });
  }
  await scrollToChapter(page, 2, 1800);
  await page.click('.chapter.is-active [data-open="compose"]');
  await page.waitForSelector('#compose-dialog[open]');
  await page.waitForTimeout(500);
  await page.screenshot({ path: resolve(outDir, 'mobile-06-compose.png') });
  results.mobileDialog = await page.evaluate(() => {
    const dialog = document.querySelector('#compose-dialog');
    const rect = dialog.getBoundingClientRect();
    return {
      top: Math.round(rect.top),
      bottom: Math.round(rect.bottom),
      viewportHeight: window.innerHeight,
      overflow: dialog.scrollHeight > dialog.clientHeight,
    };
  });
  await page.click('#compose-dialog [data-close-dialog]');
  await page.waitForTimeout(300);
  results.mobileState = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    activeStep: document.querySelector('.chapter.is-active')?.dataset.chapterPanel,
  }));
  await context.close();
}

await browser.close();

const summary = { url: APP_URL, results, consoleIssues: logs };
await writeFile(resolve(outDir, 'report.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(JSON.stringify(summary, null, 2));
