#!/usr/bin/env node
// Records the frames of the 30 s film from the real board.
//
// The board runs on the prepared demo workspace (scripts/lib/demo-workspace.mjs). This script
// plays the agents: it writes artifacts and checks tasks in the files, in main checkouts and in a
// worktree, and the board reacts as it does for anyone. Nothing on screen is drawn here.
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

/**
 * What the agents do, by film second. A card still in the air loses its travel when another card
 * changes where it lands, so no two moves close in time touch the same place in a column. A card
 * only travels to a place that is in view, so only one change completes before the worktree's
 * change lands in Complete.
 */
const EVENTS = [
  { at: 3.4, kind: 'check', repo: 'payments-api', change: 'add-partial-refunds', tasks: 1, flight: true },
  { at: 4.0, kind: 'check', repo: 'storefront', change: 'add-saved-addresses', tasks: Infinity, flight: true },
  { at: 4.7, kind: 'write', repo: 'payments-api', change: 'add-sepa-direct-debit', files: ['tasks.md'], flight: true },
  { at: 4.8, kind: 'write', repo: 'storefront', change: 'redesign-product-gallery', files: ['specs/product-gallery/spec.md', 'design.md', 'tasks.md'], flight: true },
  { at: 5.9, kind: 'check', repo: 'payments-api', change: 'add-sepa-direct-debit', tasks: 2, flight: true },
  { at: 6.6, kind: 'check', repo: 'platform-infra', change: 'centralized-log-retention', tasks: 1, flight: true },
  { at: 7.3, kind: 'write', repo: 'mobile-app', change: 'offline-order-history', files: ['design.md', 'tasks.md'], flight: true },
  { at: 8.9, kind: 'scroll', seconds: 1.3 },
  { at: 10.9, kind: 'check', worktree: true, tasks: 1, expect: '5/9 tasks' },
  { at: 11.8, kind: 'check', worktree: true, tasks: 1, expect: '6/9 tasks' },
  { at: 12.6, kind: 'check', worktree: true, tasks: 1, expect: '7/9 tasks' },
  { at: 14.4, kind: 'check', worktree: true, tasks: Infinity, flight: true },
  // While the camera is on the queue, two more changes finish and join it.
  { at: 15.7, kind: 'check', repo: 'mobile-app', change: 'biometric-login', tasks: Infinity, row: true },
  { at: 17.1, kind: 'check', repo: 'platform-infra', change: 'postgres-14-to-16-upgrade', tasks: Infinity, row: true },
  { at: 19.2, kind: 'open' },
  { at: 24.25, kind: 'close' },
];

/** The artifacts the agents write in the film: a change with all of them moves from Planning to Ready to apply. */
const WRITTEN = {
  'add-sepa-direct-debit/tasks.md': `# Tasks

## 1. Mandates

- [ ] 1.1 Store the mandate reference and signature date per customer
- [ ] 1.2 Accept an IBAN and validate its checksum

## 2. Debits

- [ ] 2.1 Create debit intents in the pending_settlement state
- [ ] 2.2 Handle asynchronous failure and reversal webhooks
- [ ] 2.3 Hold fulfilment until the risk window has passed

## 3. Rollout

- [ ] 3.1 Enable for Germany and the Netherlands behind a flag
`,
  'redesign-product-gallery/specs/product-gallery/spec.md': `## ADDED Requirements

### Requirement: Fast first photo

The product page SHALL show the first photo in the gallery before the other photos load.

#### Scenario: Slow connection

- **WHEN** a shopper opens a product page on a slow connection
- **THEN** the first photo is visible before the remaining photos are requested
`,
  'redesign-product-gallery/design.md': `# Design

## Decisions

- Serve photos in three widths and let the browser pick one
- Load the first photo eagerly and the rest when the shopper swipes or scrolls to them
- Keep the current zoom; replace the thumbnail strip with dots on phones
`,
  'redesign-product-gallery/tasks.md': `# Tasks

## 1. Images

- [ ] 1.1 Generate three widths for every product photo
- [ ] 1.2 Load the first photo eagerly, the rest lazily

## 2. Gallery

- [ ] 2.1 Swipe between photos on phones
- [ ] 2.2 Dots instead of the thumbnail strip on phones
`,
  'offline-order-history/design.md': `# Design

## Context

The Orders tab asks the server on every visit and shows nothing without a connection.

## Decisions

- Keep the last 20 orders and their shipments in local storage, written after every successful refresh
- Show the stored copy first, then refresh in the background and mark the screen with the time of the last update
- Drop the stored copy on sign-out
`,
  'offline-order-history/tasks.md': `# Tasks

## 1. Storage

- [ ] 1.1 Store the last 20 orders with shipments after each refresh
- [ ] 1.2 Clear the store on sign-out

## 2. Orders tab

- [ ] 2.1 Show stored orders immediately
- [ ] 2.2 Refresh in the background and show when the data was last updated
- [ ] 2.3 Explain missing tracking details while offline
`,
};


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

function write(event) {
  const folder = path.join(workspace, event.repo, 'openspec/changes', event.change);
  for (const name of event.files) {
    const draft = path.join(tmp, 'artifact.draft');
    fs.writeFileSync(draft, WRITTEN[`${event.change}/${name}`]);
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.renameSync(draft, path.join(folder, name));
  }
}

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
      if (event.kind === 'check' || event.kind === 'write') {
        const flights = await page.locator('[data-card-flight]').count();
        if (event.kind === 'write') write(event);
        else check(event);
        // The film clock stands still while the board hears about the file and draws the change.
        if (event.flight) {
          await page.waitForFunction((was) => document.querySelectorAll('[data-card-flight]').length > was, flights, { timeout: 15000 }).catch(async (error) => {
            const seen = await page.evaluate((name) => {
              const card = [...document.querySelectorAll('[data-card-id]')].find((el) => el.textContent.includes(name));
              return `${card?.closest('section')?.getAttribute('aria-label')}, ${card?.textContent.match(/\d+\/\d+ tasks/)?.[0]}, copies in the air: ${document.querySelectorAll('[data-card-flight]').length}`;
            }, event.change ?? WORKTREE.change);
            throw new Error(`${event.change ?? WORKTREE.change} at ${event.at} s did not travel (${seen}): ${error.message}`);
          });
        }
        else if (event.row) await queue.getByRole('listitem').filter({ hasText: event.change }).waitFor({ timeout: 15000 });
        else await worktreeCard.getByText(event.expect).waitFor({ timeout: 15000 });
        if (event.worktree && event.flight) {
          await queueRow.waitFor();
          // Other changes finished earlier in the film; the notification shown is this one's.
          const mine = await page.waitForFunction((name) => window.__notes.findLast((note) => note.title.includes(name)), WORKTREE.change, { timeout: 15000 });
          film.note = await mine.jsonValue();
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
    // caret: 'initial' matters: by default a screenshot adds a style element to hide the caret,
    // which counts as a change of the page, and then no frame is ever skipped.
    if (changed || shots === 0) {
      await page.screenshot({ path: path.join(out, 'frames', `${String(shots).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93, caret: 'initial' });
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
