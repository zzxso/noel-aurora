import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const times = (process.argv[2] || '0.35,0.75,1.15,1.6,2.1,2.45,2.8,3.15,3.7,4.3,5.0,5.8,6.5,7.3,8.0,8.24,8.5,9.2,10.0,11.2,12.4,13.35,14.3,15.5,17.2')
  .split(',')
  .map(Number);
const viewport = (process.argv[3] || '1440x900').split('x').map(Number);
const outDir = resolve(process.argv[4] || 'screenshots/galaxy');
const mobile = process.argv[5] === 'mobile';
const hideChrome = process.argv[6] !== 'chrome';
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=user-gesture-required'],
});
const context = await browser.newContext({
  viewport: { width: viewport[0], height: viewport[1] },
  isMobile: mobile,
  hasTouch: mobile,
  deviceScaleFactor: 1,
});
const page = await context.newPage();
const logs = [];
page.on('console', (message) => {
  if (message.type() === 'error') logs.push(`error: ${message.text().slice(0, 1000)}`);
});
page.on('pageerror', (error) => logs.push(`pageerror: ${error.message}`));
await page.goto('http://127.0.0.1:4173/?debug=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => window.__NOEL__ && document.body.classList.contains('is-ready'), null, { timeout: 90000 });
await page.waitForTimeout(600);
await page.click('.dock-btn--galaxy');
await page.waitForFunction(() => window.__NOEL__.galaxy.isOpen && !window.__NOEL__.galaxy.isRestarting, null, { timeout: 30000 });
await page.waitForTimeout(300);

for (const t of times) {
  await page.evaluate(
    ({ time, hideChrome: hide }) => window.__NOEL__.galaxy.debugSeek(time, { hideChrome: hide }),
    { time: t, hideChrome },
  );
  await page.waitForTimeout(t > 13.35 ? 1850 : 480);
  const name = `g-${t.toFixed(2).replace('.', '_')}.png`;
  await page.screenshot({ path: resolve(outDir, name) });
}
console.log(JSON.stringify({ count: times.length, outDir, logs }, null, 2));
await browser.close();
