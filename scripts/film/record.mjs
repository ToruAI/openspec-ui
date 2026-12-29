#!/usr/bin/env node
// Records the frames of the 30 s film from the real board.
//
// The board runs on the prepared demo workspace (scripts/lib/demo-workspace.mjs). This script
// plays the agents: it checks tasks in the files, in main checkouts and in a worktree, and the
// board reacts as it does for anyone. Nothing on screen is drawn here.
//
// The board's own animations are short (a card travels for 0.4 s), so they run on a film clock:
// every animation is paused when it starts and advanced by hand between screenshots, SLOW times
// slower than in the product. Frames where nothing moved are not taken twice.
//
//   node scripts/film/record.mjs --out DIR [--scale 3] [--until SECONDS] [--backend PATH]
//
// Writes DIR/frames/NNNN.jpg, DIR/phone.png and DIR/film.json (which frame shows at which
// moment, where the things the camera looks at are, and the notification the board sent).
// scripts/film/render.mjs puts the film together from these: camera, captions, title cards.
// Set FONTCONFIG_FILE to render with fonts that are not installed system-wide.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { prepareDemoWorkspace } from '../lib/demo-workspace.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const out = path.resolve(arg('out', path.join(os.tmpdir(), 'openspec-ui-film')));
const scale = Number(arg('scale', 3));
const backend =
  arg('backend') ??
  ['release', 'debug'].map((p) => path.join(root, 'backend/target', p, 'openspec-ui')).find((p) => fs.existsSync(p));
if (!backend) {
  console.error('No backend binary found. Build it first: cd backend && cargo build');
  process.exit(1);
}

const FPS = 60;
const SLOW = 2.6;
const VIEW = { width: 1440, height: 810 };
/** The film second at which the recording starts and ends: the title before it uses the first frame. */
const START = 3;
const END = Number(arg('until', 25));

const WORKTREE = { repo: 'mobile-app', branch: 'agent/push-preferences', change: 'push-notification-preferences' };

/** What the agents do, by film second. */
const EVENTS = [
  { at: 3.9, kind: 'check', repo: 'payments-api', change: 'add-partial-refunds', tasks: 1, flight: true },
  { at: 5.6, kind: 'check', repo: 'mobile-app', change: 'biometric-login', tasks: Infinity, flight: true },
  { at: 7.3, kind: 'check', repo: 'platform-infra', change: 'centralized-log-retention', tasks: 1, flight: true },
  { at: 8.9, kind: 'scroll', seconds: 1.3 },
  { at: 10.9, kind: 'check', worktree: true, tasks: 1, expect: '5/9 tasks' },
  { at: 11.8, kind: 'check', worktree: true, tasks: 1, expect: '6/9 tasks' },
  { at: 12.6, kind: 'check', worktree: true, tasks: 1, expect: '7/9 tasks' },
  { at: 14.4, kind: 'check', worktree: true, tasks: Infinity, flight: true },
  { at: 19.2, kind: 'open' },
  { at: 24.25, kind: 'close' },
];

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
  const child = spawn(backend, [workspace, '--port', String(port), '--no-open'], { cwd: workspace, stdio: ['ignore', 'ignore', 'inherit'] });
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

/** Runs in the page before the app: the film clock and a record of what the board notifies. */
function filmClock() {
  try {
    localStorage.clear();
    localStorage.setItem('theme', 'light');
    localStorage.setItem('openspec-notify', 'true');
  } catch {
    // ignore
  }
  // The person in the film looks at another window, so the board notifies them.
  Document.prototype.hasFocus = () => false;
  window.__notes = [];
  window.Notification = class {
    static permission = 'granted';
    static requestPermission = async () => 'granted';
    constructor(title, options) {
      window.__notes.push({ title, body: options?.body ?? '' });
    }
    close() {}
  };

  window.__vt = 0;
  window.__film = false;
  window.__dirty = true;
  const hold = (animation) => {
    if (!window.__film || animation.__t0 !== undefined) return;
    animation.pause();
    animation.currentTime = 0;
    animation.__t0 = window.__vt;
  };
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (...args) {
    const animation = animate.apply(this, args);
    hold(animation);
    return animation;
  };
  for (const type of ['transitionrun', 'animationstart']) {
    document.addEventListener(type, (event) => event.target.getAnimations?.().forEach(hold), true);
  }
  new MutationObserver(() => {
    window.__dirty = true;
  }).observe(document, { childList: true, subtree: true, attributes: true, characterData: true });
  document.addEventListener('scroll', () => (window.__dirty = true), true);

  /** Moves the film clock on by `dt` ms; says whether the picture can have changed. */
  window.__tick = (dt) => {
    window.__vt += dt;
    let moving = 0;
    for (const animation of document.getAnimations()) {
      hold(animation);
      const local = window.__vt - animation.__t0;
      const end = animation.effect?.getComputedTiming().endTime ?? 0;
      if (Number.isFinite(end) && local >= end) animation.finish();
      else animation.currentTime = local;
      moving++;
    }
    const changed = moving > 0 || window.__dirty;
    window.__dirty = false;
    return changed;
  };
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-ui-film-'));
const workspace = path.join(tmp, 'fernhill');
const now = prepareDemoWorkspace(root, workspace);
const tasksFile = (event) =>
  event.worktree
    ? path.join(workspace, '.worktrees', `${WORKTREE.repo}-${WORKTREE.branch.replace(/\//g, '-')}`, 'openspec/changes', WORKTREE.change, 'tasks.md')
    : path.join(workspace, event.repo, 'openspec/changes', event.change, 'tasks.md');

function check(event) {
  const file = tasksFile(event);
  let left = event.tasks;
  const text = fs.readFileSync(file, 'utf8').replace(/- \[ \]/g, (box) => (left-- > 0 ? '- [x]' : box));
  // One write the watcher sees whole.
  const draft = path.join(tmp, 'tasks.draft');
  fs.writeFileSync(draft, text);
  fs.renameSync(draft, file);
}

fs.rmSync(path.join(out, 'frames'), { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'frames'), { recursive: true });
const { base, child } = await startServer(workspace);
const browser = await chromium.launch({ channel: 'chrome' });
const film = { fps: FPS, start: START, end: END, view: VIEW, scale, slow: SLOW, frames: [], marks: {}, notes: [] };

try {
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: scale, colorScheme: 'light' });
  await context.addInitScript(filmClock);
  const page = await context.newPage();
  page.on('pageerror', (error) => console.error('page error:', error.message));
  await page.clock.setFixedTime(now);
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.getByText('Ready to apply').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    window.__film = true;
    window.__dirty = true;
  });

  const box = async (locator) => {
    const b = await locator.boundingBox();
    return b && { x: b.x, y: b.y, w: b.width, h: b.height };
  };
  const worktreeCard = page.locator('[data-card-id]').filter({ hasText: WORKTREE.change }).filter({ hasText: 'agent/' });
  const queue = page.getByRole('region', { name: 'Needs you' });
  const queueRow = queue.getByRole('listitem').filter({ hasText: WORKTREE.change });

  let shots = 0;
  let scroll = null;
  const pending = [...EVENTS];
  const total = Math.round((END - START) * FPS);
  const started = Date.now();
  for (let n = 0; n < total; n++) {
    const t = START + n / FPS;
    while (pending.length && pending[0].at <= t) {
      const event = pending.shift();
      if (event.kind === 'check') {
        const flights = await page.locator('[data-card-flight]').count();
        check(event);
        // The film clock stands still while the board hears about the file and draws the change.
        if (event.flight) await page.waitForFunction((was) => document.querySelectorAll('[data-card-flight]').length > was, flights, { timeout: 15000 });
        else await worktreeCard.getByText(event.expect).waitFor({ timeout: 15000 });
        if (event.worktree && event.flight) {
          await queueRow.waitFor();
          film.marks.queueRow = await box(queueRow);
          film.marks.queue = await box(queue);
          film.marks.finished = t;
        }
      } else if (event.kind === 'scroll') {
        // Bring the worktree's card to the middle of its column, as a person would scroll to it.
        const target = await worktreeCard.evaluate((card) => {
          let scroller = card.parentElement;
          while (scroller && getComputedStyle(scroller).overflowY !== 'auto') scroller = scroller.parentElement;
          window.__scroller = scroller;
          const c = card.getBoundingClientRect();
          const s = scroller.getBoundingClientRect();
          const wanted = scroller.scrollTop + c.top - s.top - (s.height - c.height) / 2;
          return Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, wanted));
        });
        scroll = { from: n, frames: Math.round(event.seconds * FPS), target };
      } else if (event.kind === 'open') {
        film.marks.queueRow = await box(queueRow);
        await queueRow.getByRole('button').click();
        await page.getByRole('dialog').getByRole('region', { name: 'Tasks', exact: true }).waitFor();
        await page.waitForTimeout(150);
        film.marks.opened = t;
        film.marks.dialog = await box(page.getByRole('dialog'));
      } else if (event.kind === 'close') {
        await page.keyboard.press('Escape');
        film.marks.closed = t;
      }
    }
    if (scroll) {
      const p = Math.min(1, (n - scroll.from) / scroll.frames);
      const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      await page.evaluate((top) => (window.__scroller.scrollTop = top), scroll.target * eased);
      if (p >= 1) {
        scroll = null;
        film.marks.worktreeCard = await box(worktreeCard);
        film.marks.scrolled = t;
      }
    }
    const changed = await page.evaluate((dt) => window.__tick(dt), 1000 / FPS / SLOW);
    if (changed || shots === 0) {
      await page.screenshot({ path: path.join(out, 'frames', `${String(shots).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93 });
      shots++;
    }
    film.frames.push(shots - 1);
    if (n % 120 === 0) console.log(`  ${t.toFixed(1)} s, ${shots} pictures, ${Math.round((Date.now() - started) / 1000)} s`);
  }
  film.notes = await page.evaluate(() => window.__notes);
  await context.close();

  // The phone shows the same workspace after everything above happened.
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, colorScheme: 'light' });
  await phoneContext.addInitScript(() => {
    try {
      localStorage.clear();
      localStorage.setItem('theme', 'light');
    } catch {
      // ignore
    }
  });
  const phone = await phoneContext.newPage();
  await phone.clock.setFixedTime(now);
  await phone.goto(base, { waitUntil: 'domcontentloaded' });
  await phone.getByRole('list', { name: 'Needs you' }).waitFor();
  await phone.evaluate(() => document.fonts.ready);
  await phone.waitForTimeout(500);
  await phone.screenshot({ path: path.join(out, 'phone.png') });
  await phoneContext.close();

  fs.writeFileSync(path.join(out, 'film.json'), JSON.stringify(film));
  console.log(`${film.frames.length} frames from ${shots} pictures -> ${out}`);
} finally {
  await browser.close();
  child.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
