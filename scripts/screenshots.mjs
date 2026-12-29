#!/usr/bin/env node
// README screenshots of the real app, served by the real backend from a copy of demo/.
//
//   npm ci                                  # root: installs playwright-core
//   (cd frontend && npm ci && npm run build) && (cd backend && cargo build)
//   node scripts/screenshots.mjs [--backend PATH] [--out DIR] [--only NAME,...]
//
// Uses the installed Google Chrome (Playwright channel "chrome"); no browser download.
// Output (docs/images/): board-light.png, board-dark.png, phone.png, change-detail.png.
// Re-run after UI changes and after the version is stamped (the header shows the binary's
// version). The animation at the top of the README comes from scripts/film/.
//
// Stable output: the server runs on a temporary copy of demo/ made by
// scripts/lib/demo-workspace.mjs (two git worktrees, fixed file times), and the browser
// clock is pinned to the time that copy is written for, so "12 min" and "1d ago" never
// drift. Needs git.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { prepareDemoWorkspace } from './lib/demo-workspace.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const outDir = path.resolve(arg('out', path.join(root, 'docs/images')));
const only = arg('only')?.split(',');
const want = (name) => !only || only.includes(name);
const backend =
  arg('backend') ??
  ['release', 'debug']
    .map((p) => path.join(root, 'backend/target', p, 'openspec-ui'))
    .find((p) => fs.existsSync(p));
if (!backend) {
  console.error('No backend binary found. Build it first: cd backend && cargo build');
  process.exit(1);
}

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
// The change whose review is shown: an agent finished it in this worktree.
const REVIEW_BRANCH = 'agent/webhook-backoff';
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startServer(workspace) {
  const port = await freePort();
  const child = spawn(backend, [workspace, '--port', String(port), '--no-open'], {
    cwd: workspace,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`backend exited early (code ${child.exitCode})`);
    try {
      if ((await fetch(`${base}/api/info`)).ok) return { base, child };
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error('backend did not start within 10s');
}

async function newPage(browser, { viewport, scale, theme, now }) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: scale,
    colorScheme: theme,
    isMobile: viewport.width < 600,
    hasTouch: viewport.width < 600,
  });
  // The app keeps the theme in localStorage; start every shot from a known state.
  await context.addInitScript((t) => {
    try {
      localStorage.clear();
      localStorage.setItem('theme', t);
    } catch {
      // ignore
    }
  }, theme);
  const page = await context.newPage();
  await page.clock.setFixedTime(now);
  return page;
}

async function openBoard(page, base) {
  // Not 'networkidle': the board keeps an event stream open.
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.getByText('Ready to apply').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

async function shot(page, name, options = {}) {
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file, ...options });
  console.log(`  ${path.relative(root, file)}`);
  return file;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-ui-shots-'));
const workspace = path.join(tmp, 'fernhill');
const now = prepareDemoWorkspace(root, workspace);
fs.mkdirSync(outDir, { recursive: true });

const { base, child } = await startServer(workspace);
const browser = await chromium.launch({ channel: 'chrome' });
try {
  console.log(`server ${base}, clock pinned to ${now.toISOString()}`);

  for (const theme of ['light', 'dark']) {
    if (!want(`board-${theme}`)) continue;
    const page = await newPage(browser, { viewport: DESKTOP, scale: 2, theme, now });
    await openBoard(page, base);
    await shot(page, `board-${theme}`);
    await page.context().close();
  }

  if (want('phone')) {
    const page = await newPage(browser, { viewport: PHONE, scale: 3, theme: 'light', now });
    await openBoard(page, base);
    await shot(page, 'phone');
    await page.context().close();
  }

  if (want('change-detail')) {
    const page = await newPage(browser, { viewport: DESKTOP, scale: 2, theme: 'light', now });
    await openBoard(page, base);
    await page.getByRole('region', { name: 'Needs you' }).getByRole('listitem').filter({ hasText: REVIEW_BRANCH }).getByRole('button').click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('tab', { name: 'Review', selected: true }).waitFor();
    await dialog.getByRole('region', { name: 'Tasks', exact: true }).waitFor();
    await page.waitForTimeout(400);
    await shot(page, 'change-detail');
    await page.context().close();
  }
} finally {
  await browser.close();
  child.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
