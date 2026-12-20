import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = resolve('dist/index.html');
const target = resolve('noel.html');
const pagesDir = resolve('docs');
if (!existsSync(source)) {
  throw new Error('dist/index.html was not generated');
}
copyFileSync(source, target);

// GitHub Pages: main branch → /docs. The build is a single self-contained HTML.
mkdirSync(pagesDir, { recursive: true });
copyFileSync(source, resolve(pagesDir, 'index.html'));
writeFileSync(resolve(pagesDir, '.nojekyll'), '');
writeFileSync(resolve(pagesDir, 'robots.txt'), 'User-agent: *\nAllow: /\n');

const kb = (statSync(target).size / 1024).toFixed(0);
console.log(`Standalone page written to noel.html (${kb} kB) and docs/index.html (GitHub Pages)`);
