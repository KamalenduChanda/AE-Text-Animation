import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

execSync(`${npxCmd} vite build --config vite.offline.config.ts`, {
  cwd: rootDir,
  stdio: 'inherit',
});

const builtOfflineHtml = resolve(rootDir, 'dist-offline', 'MotionCraft-Studio-Offline.html');
if (!existsSync(builtOfflineHtml)) {
  throw new Error(`Expected offline build artifact not found at ${builtOfflineHtml}`);
}

// Remove crossorigin attributes on inline tags so strict file:// browsers never trigger CORS warnings
let html = readFileSync(builtOfflineHtml, 'utf8');
html = html.replace(/<script([^>]*)\scrossorigin([^>]*)>/gi, '<script$1$2>');
html = html.replace(/<style([^>]*)\scrossorigin([^>]*)>/gi, '<style$1$2>');
writeFileSync(builtOfflineHtml, html, 'utf8');

const distDir = resolve(rootDir, 'dist');
if (existsSync(distDir)) {
  copyFileSync(builtOfflineHtml, resolve(distDir, 'MotionCraft-Studio-Offline.html'));
} else {
  mkdirSync(distDir, { recursive: true });
  copyFileSync(builtOfflineHtml, resolve(distDir, 'MotionCraft-Studio-Offline.html'));
}

const sizeMb = (statSync(builtOfflineHtml).size / (1024 * 1024)).toFixed(2);
console.log(
  `[Offline Build] Created standalone single-file app (${sizeMb} MB): dist-offline/MotionCraft-Studio-Offline.html`
);
