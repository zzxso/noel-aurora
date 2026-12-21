import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Local concept-art renderer. It does not touch the production scene.
const source = resolve('design/tree-concepts/tree-styles.html');
const outDir = resolve('screenshots/tree-styles');
mkdirSync(outDir, { recursive: true });
const names = process.argv[2]?.split(',') || ['crystal', 'gold', 'aurora', 'lattice'];

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
const issues = [];
page.on('console', (message) => {
  if (message.type() === 'error') issues.push(message.text().slice(0, 600));
});
page.on('pageerror', (error) => issues.push(`pageerror: ${error.message}`));
await page.goto(pathToFileURL(source).href, { waitUntil: 'load' });
await page.waitForFunction(() => typeof window.drawVariant === 'function');
const fileNames = {
  crystal: 'A-crystal-aurora.png',
  gold: 'B-liquid-gold.png',
  aurora: 'C-aurora-plumes.png',
  lattice: 'D-celestial-lattice.png',
};
for (const name of names) {
  const result = await page.evaluate((id) => {
    const ok = window.drawVariant(id);
    return { ok, variants: window.VARIANTS };
  }, name);
  if (!result.ok) throw new Error(`Variant ${name} did not render`);
  await page.waitForTimeout(160);
  const file = resolve(outDir, fileNames[name] || `${name}.png`);
  await page.locator('#art').screenshot({ path: file });
  console.log(`rendered ${name} -> ${file}`);
}
console.log(JSON.stringify({ issues }, null, 2));
await browser.close();
if (issues.length) process.exitCode = 1;
