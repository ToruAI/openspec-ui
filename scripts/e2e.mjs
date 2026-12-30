#!/usr/bin/env node
// End-to-end test of the board in a real browser, against the real backend.
//
//   npm ci                                  # root: installs playwright-core
//   (cd frontend && npm ci && npm run build) && (cd backend && cargo build)
//   node scripts/e2e.mjs [--backend PATH] [--shots DIR]
//
// Walks the main path at desktop and phone width on a temporary copy of demo/:
// the queue of what needs a person, a linked git worktree that appears while the
// server runs, a card moving between columns on a live update, the review of a
// finished change, notifications, a project added on the way, and the same on a phone. Agents are played by
// this script writing files, which is all the board ever sees of them.
//
// Uses the installed Google Chrome (Playwright channel "chrome") and git.

import { spawn, execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
};
const shots = arg('shots') ? path.resolve(arg('shots')) : null;
const backend =
  arg('backend') ??
  ['release', 'debug'].map((p) => path.join(root, 'backend/target', p, 'openspec-ui')).find((p) => fs.existsSync(p));
if (!backend) {
  console.error('No backend binary found. Build it first: cd backend && cargo build');
  process.exit(1);
}

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const BRANCH = 'agent/saved-addresses';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-ui-e2e-'));
const workspace = path.join(tmp, 'fernhill');
const worktree = path.join(tmp, 'worktrees', 'saved-addresses');
fs.cpSync(path.join(root, 'demo'), workspace, {
  recursive: true,
  filter: (src) => !/[/\\](\.cache|src|node_modules)$/.test(src) && !src.endsWith('generate.mjs'),
});

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const tasksFile = (base, repo, change) => path.join(base, repo, 'openspec/changes', change, 'tasks.md');
/** An agent checks tasks off: one by number, or all of them. */
function check(file, task) {
  const text = fs.readFileSync(file, 'utf8');
  const next = task ? text.replace(`- [ ] ${task}`, `- [x] ${task}`) : text.replaceAll('- [ ]', '- [x]');
  assert.notEqual(next, text, `nothing to check in ${file}`);
  fs.writeFileSync(file, next);
}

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

async function startServer(...flags) {
  const port = await freePort();
  const child = spawn(backend, [workspace, '--port', String(port), '--no-open', ...flags], {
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

const json = async (url) => (await fetch(url)).json();

async function newPage(browser, viewport, extra = {}) {
  const context = await browser.newContext({
    viewport,
    isMobile: viewport.width < 600,
    hasTouch: viewport.width < 600,
    ...extra,
  });
  await context.addInitScript(() => {
    // The page under test always has focus; `__away` plays the person looking at another window.
    Document.prototype.hasFocus = () => window.__away !== true;
    // Headless Chrome shows no notifications: record what the page asks for instead.
    window.__notes = [];
    class FakeNotification {
      static permission = 'default';
      static requestPermission() {
        FakeNotification.permission = 'granted';
        return Promise.resolve('granted');
      }
      constructor(title, options) {
        window.__notes.push({ title, body: options?.body ?? '' });
      }
      close() {}
    }
    window.Notification = FakeNotification;
    // Chrome's own rules for sound apply; count the notes that really start.
    window.__tones = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      if (this.context.state === 'running') window.__tones += 1;
      return start.apply(this, args);
    };
    // Count the copies of cards that travel between columns, and time the last one.
    window.__flights = 0;
    window.__flightMs = null;
    new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (n.nodeType !== 1 || !n.hasAttribute('data-card-flight')) continue;
          window.__flights += 1;
          n.__born = performance.now();
        }
        for (const n of r.removedNodes) {
          if (n.nodeType === 1 && n.hasAttribute('data-card-flight')) window.__flightMs = performance.now() - n.__born;
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.errors = errors;
  return page;
}

async function openBoard(page, base) {
  // Not 'networkidle': the board keeps an event stream open.
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.getByText('Ready to apply').first().waitFor();
}

let step = 0;
const passed = [];
async function it(name, fn, page) {
  step += 1;
  try {
    await fn();
    passed.push(name);
    console.log(`  ok ${String(step).padStart(2)}  ${name}`);
  } catch (error) {
    if (page && shots) await page.screenshot({ path: path.join(shots, `failed-${step}.png`) }).catch(() => {});
    console.error(`  FAILED ${step}  ${name}`);
    throw error;
  }
}
const shot = async (page, name) => {
  if (!shots) return;
  await page.waitForTimeout(700); // let a card finish its travel
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
};

const queue = (page) => page.getByRole('region', { name: 'Needs you' });
const column = (page, name) => page.locator(`section[aria-label="${name}"]`);
const card = (page, col, name) => column(page, col).locator('[data-card-id]').filter({ hasText: name });

if (shots) fs.mkdirSync(shots, { recursive: true });
git(path.join(workspace, 'storefront'), 'init', '-q', '-b', 'main');
git(path.join(workspace, 'storefront'), 'add', '-A');
git(path.join(workspace, 'storefront'), 'commit', '-q', '-m', 'demo');

const { base, child } = await startServer('--rescan-interval', '1');
const browser = await chromium.launch({ channel: 'chrome' });
let other = null;
try {
  console.log(`server ${base}\ndesktop ${DESKTOP.width}x${DESKTOP.height}`);
  const page = await newPage(browser, DESKTOP);
  await openBoard(page, base);

  await it('the queue lists what waits in every repo, most urgent first, and the tab title counts it', async () => {
    const rows = queue(page).getByRole('listitem');
    await assert.doesNotReject(rows.first().waitFor());
    assert.equal(await rows.count(), 5);
    const kinds = await rows.locator('button').evaluateAll((els) => els.map((el) => el.dataset.attention));
    assert.deepEqual(kinds, ['review', 'review', 'ready', 'ready', 'ready']);
    await rows.first().getByText('6/6 checked, not verified').waitFor();
    assert.equal(await page.title(), '(5) OpenSpec UI');
    const api = await json(`${base}/api/attention`);
    assert.deepEqual(api.items.map((c) => c.attention.kind), kinds);
    await shot(page, 'desktop-1-board');
  }, page);

  await it('a worktree made while the board runs shows up as a card with its branch once an agent works there', async () => {
    git(path.join(workspace, 'storefront'), 'worktree', 'add', '-q', worktree, '-b', BRANCH);
    // Same files as the main checkout: no second card yet.
    await page.waitForTimeout(4000);
    assert.equal(await page.getByText(BRANCH).count(), 0);
    const sources = (await json(`${base}/api/sources`)).sources;
    assert.deepEqual(sources.find((s) => s.worktree)?.worktree, { of: 'storefront', branch: BRANCH });
    // The agent finishes the change in its worktree.
    check(tasksFile(worktree, '', 'add-saved-addresses'));
    await card(page, 'Complete', 'add-saved-addresses').getByText(BRANCH).waitFor();
    await card(page, 'In progress', 'add-saved-addresses').getByText('7/9 tasks').waitFor(); // main checkout unchanged
    const row = queue(page).getByRole('listitem').filter({ hasText: BRANCH });
    await row.getByText('9/9 checked, not verified').waitFor();
    await page.waitForFunction(() => document.title === '(6) OpenSpec UI');
    // One repo tile per repo: the worktree is not a fifth repo.
    assert.equal(await page.getByRole('group', { name: 'Repos' }).getByRole('button').count(), 5);
    await shot(page, 'desktop-2-worktree');
  }, page);

  await it('a card travels to its new column when a task is checked', async () => {
    assert.equal(await page.evaluate(() => window.__flights), 0);
    check(tasksFile(workspace, 'payments-api', 'add-partial-refunds'), '1.1');
    await card(page, 'In progress', 'add-partial-refunds').getByText('1/10 tasks').waitFor();
    assert.equal(await page.evaluate(() => window.__flights), 1);
    assert.equal(await card(page, 'Ready to apply', 'add-partial-refunds').count(), 0);
    await page.waitForFunction(() => document.title === '(5) OpenSpec UI'); // started: it no longer waits
    await page.waitForTimeout(600);
    assert.equal(await page.locator('[data-card-flight]').count(), 0, 'the travelling copy is removed');
  }, page);

  await it('the review puts goal, spec changes and tasks side by side and says what a checkmark is not', async () => {
    await queue(page).getByRole('listitem').filter({ hasText: BRANCH }).getByRole('button').click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('tab', { selected: true }).innerText(), 'Review');
    const verdict = dialog.getByTestId('review-verdict');
    await verdict.getByText('9/9 tasks checked, not verified').waitFor();
    await verdict.getByText('does not know whether tests passed').waitFor();
    await verdict.getByText('openspec archive add-saved-addresses').waitFor();
    await dialog.getByText(BRANCH).first().waitFor();
    const boxes = [];
    for (const name of ['Goal', 'Spec changes', 'Tasks']) {
      const region = dialog.getByRole('region', { name, exact: true });
      await region.waitFor();
      boxes.push(await region.boundingBox());
    }
    assert.ok(boxes[0].x < boxes[1].x && boxes[1].x < boxes[2].x, 'three columns, left to right');
    assert.ok(Math.abs(boxes[0].y - boxes[2].y) < 2, 'columns start on one line');
    assert.ok((await dialog.getByRole('region', { name: 'Spec changes' }).getByRole('listitem').count()) > 0);
    await dialog.getByRole('region', { name: 'Tasks', exact: true }).getByText('9/9 checked').waitFor();
    await shot(page, 'desktop-3-review');
    await dialog.getByRole('region', { name: 'Goal', exact: true }).getByRole('button', { name: 'Proposal' }).click();
    assert.equal(await dialog.getByRole('tab', { selected: true }).innerText(), 'Proposal');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  }, page);

  await it('the keyboard opens a change from the queue', async () => {
    await queue(page).getByRole('listitem').first().getByRole('button').focus();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').getByRole('tab', { name: 'Review', selected: true }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
  }, page);

  await it('notifications are asked for on a click and tell when a change finishes, not what already waited', async () => {
    await page.getByRole('button', { name: 'Tell me when a change needs me' }).click();
    const panel = page.getByRole('dialog', { name: 'Alerts' });
    await panel.getByRole('switch', { name: 'Notification' }).click();
    await panel.getByRole('switch', { name: 'Notification', checked: true }).waitFor();
    assert.ok(await panel.getByRole('switch', { name: 'Sound', checked: false }).isVisible(), 'sound is off until asked for');
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Alerts are on' }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.__notes), []);
    // Looking at the board: the queue shows the change, nothing is sent.
    check(tasksFile(workspace, 'mobile-app', 'biometric-login'));
    await card(page, 'Complete', 'biometric-login').waitFor();
    assert.deepEqual(await page.evaluate(() => window.__notes), []);
    // Looking elsewhere.
    await page.evaluate(() => { window.__away = true; });
    check(tasksFile(workspace, 'payments-api', 'webhook-retry-backoff'));
    await page.waitForFunction(() => window.__notes.length === 1);
    const [note] = await page.evaluate(() => window.__notes);
    assert.equal(note.title, 'webhook-retry-backoff: review');
    assert.equal(note.body, '11/11 checked, not verified · payments-api');
    await card(page, 'Complete', 'webhook-retry-backoff').waitFor();
    assert.equal(await page.evaluate(() => window.__flights), 3);
  }, page);

  await it('a project added while the board runs joins it quietly, keeps the worktrees, and leaves when removed', async () => {
    const project = path.join(workspace, 'returns-portal');
    const file = tasksFile(workspace, 'returns-portal', 'print-labels');
    const tiles = page.getByRole('group', { name: 'Repos' }).getByRole('button');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '- [x] 1.1 Print a label\n');
    await card(page, 'Complete', 'print-labels').waitFor();
    assert.equal(await tiles.count(), 6);
    await card(page, 'Complete', 'add-saved-addresses').getByText(BRANCH).waitFor();
    // The person is looking elsewhere, but this change already waited before the board knew the project.
    assert.equal(await page.evaluate(() => window.__notes.length), 1);
    // What happens there from now on is watched, and is news.
    const next = tasksFile(workspace, 'returns-portal', 'refund-status');
    fs.mkdirSync(path.dirname(next), { recursive: true });
    fs.writeFileSync(next, '- [x] 1.1 Show the status\n');
    await page.waitForFunction(() => window.__notes.length === 2);
    fs.rmSync(project, { recursive: true });
    await page.waitForFunction(() => document.title === '(7) OpenSpec UI');
    await page.getByText('returns-portal').first().waitFor({ state: 'detached' });
    assert.equal(await tiles.count(), 5);
  }, page);

  await it('the sound plays when switched on and with the news, and says so when the browser holds it back', async () => {
    const tones = () => page.evaluate(() => window.__tones);
    const panel = page.getByRole('dialog', { name: 'Alerts' });
    const sound = panel.getByRole('switch', { name: 'Sound' });
    const file = tasksFile(workspace, 'platform-infra', 'sound-check');
    const finish = (n) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${'- [x] 1.1 Ring\n'.repeat(n)}`);
    };
    assert.equal(await tones(), 0, 'silent so far: the sound was off');
    await page.getByRole('button', { name: 'Alerts are on' }).click();
    await sound.click();
    await page.waitForFunction(() => window.__tones === 2); // one chime, two notes
    await panel.getByRole('button', { name: 'Play the sound' }).click();
    await page.waitForFunction(() => window.__tones === 4);
    await shot(page, 'desktop-5-alerts');
    await page.keyboard.press('Escape');
    finish(1);
    await page.waitForFunction(() => window.__tones === 6);
    fs.rmSync(path.dirname(file), { recursive: true });
    await page.waitForFunction(() => document.title === '(7) OpenSpec UI');
    // After a reload Chrome plays nothing until a click: the bell says so, and a click anywhere is enough.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Alerts: the sound waits for a click on this page' }).waitFor();
    await shot(page, 'desktop-6-sound-waits');
    await page.getByRole('heading', { name: /Complete/ }).first().click();
    await page.getByRole('button', { name: 'Alerts are on' }).waitFor();
    await page.evaluate(() => { window.__away = true; });
    finish(1);
    await page.waitForFunction(() => window.__tones === 2);
    fs.rmSync(path.dirname(file), { recursive: true });
    await page.waitForFunction(() => document.title === '(7) OpenSpec UI');
  }, page);

  await it('the queue folds to a rail that keeps the count, and stays folded', async () => {
    await page.getByRole('button', { name: 'Hide what needs you' }).click();
    await page.getByRole('button', { name: 'Show what needs you (7)' }).waitFor();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Show what needs you (7)' }).click();
    await queue(page).getByRole('listitem').first().waitFor();
    await shot(page, 'desktop-4-after');
  }, page);

  await it('a card that leaves a scrolled column travels all the way', async () => {
    // Make the column a little shorter than its cards and scroll it to the end. When the first
    // card leaves, the column fits again and the browser moves the scroll position by itself:
    // that is not the person scrolling, and the card must still travel.
    const leaving = card(page, 'In progress', 'add-partial-refunds');
    const measure = () =>
      leaving.evaluate((el) => {
        let scroller = el.parentElement;
        while (scroller && getComputedStyle(scroller).overflowY !== 'auto') scroller = scroller.parentElement;
        scroller.scrollTop = scroller.scrollHeight;
        return { content: scroller.scrollHeight, visible: scroller.clientHeight, top: scroller.scrollTop };
      });
    const before = await measure();
    await page.setViewportSize({ width: DESKTOP.width, height: DESKTOP.height + before.content - before.visible - 50 });
    const scrolled = await measure();
    assert.ok(scrolled.top > 0 && scrolled.top <= 60, `the column is scrolled by ${scrolled.top}px`);
    await page.waitForTimeout(200);
    check(tasksFile(workspace, 'payments-api', 'add-partial-refunds'));
    await card(page, 'Complete', 'add-partial-refunds').waitFor();
    await page.waitForFunction(() => window.__flightMs !== null);
    const ms = await page.evaluate(() => window.__flightMs);
    assert.ok(ms > 380, `the travelling copy lived ${Math.round(ms)} ms of 400`);
    await page.setViewportSize(DESKTOP);
  }, page);

  await it('the page logged no errors', async () => assert.deepEqual(page.errors, []), page);
  await page.context().close();

  const calm = await newPage(browser, DESKTOP, { reducedMotion: 'reduce' });
  await openBoard(calm, base);
  await it('with reduced motion the card changes column without travelling', async () => {
    check(tasksFile(workspace, 'platform-infra', 'centralized-log-retention'), '1.1');
    await card(calm, 'In progress', 'centralized-log-retention').waitFor();
    assert.equal(await calm.evaluate(() => window.__flights), 0);
  }, calm);
  await calm.context().close();

  console.log(`phone ${PHONE.width}x${PHONE.height}`);
  const phone = await newPage(browser, PHONE);
  await openBoard(phone, base);

  await it('a phone opens on what needs you, fits the screen and has rows big enough to tap', async () => {
    const tab = phone.getByRole('tab', { selected: true });
    assert.match(await tab.innerText(), /Needs you\s*7/);
    const rows = phone.getByRole('list', { name: 'Needs you' }).getByRole('listitem');
    assert.equal(await rows.count(), 7);
    for (const box of await rows.locator('button').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))) {
      assert.ok(box >= 44, `row is ${box}px high`);
    }
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll');
    await shot(phone, 'phone-1-needs-you');
  }, phone);

  await it('on a phone the review stacks goal, spec changes and tasks and fits the screen', async () => {
    await phone.getByRole('listitem').filter({ hasText: BRANCH }).getByRole('button').tap();
    const dialog = phone.getByRole('dialog');
    await dialog.getByRole('tab', { name: 'Review', selected: true }).waitFor();
    await dialog.getByText('9/9 tasks checked, not verified').waitFor();
    const tops = [];
    for (const name of ['Goal', 'Spec changes', 'Tasks']) {
      const region = dialog.getByRole('region', { name, exact: true });
      await region.waitFor();
      const box = await region.boundingBox();
      tops.push(box.y);
      assert.ok(box.x >= 0 && box.x + box.width <= PHONE.width + 1, `${name} fits the width`);
    }
    assert.ok(tops[0] < tops[1] && tops[1] < tops[2], 'stacked top to bottom');
    await shot(phone, 'phone-2-review');
    await dialog.getByRole('button', { name: 'Close' }).tap();
    await dialog.waitFor({ state: 'hidden' });
  }, phone);

  await it('on a phone the stage tabs show the worktree card with its branch', async () => {
    await phone.getByRole('tab', { name: /Complete/ }).tap();
    await phone.locator('[data-card-id]').filter({ hasText: BRANCH }).waitFor();
    await shot(phone, 'phone-3-complete');
    await phone.getByRole('button', { name: 'Open menu' }).tap();
    await phone.waitForTimeout(700); // let the menu finish sliding in
    for (const name of ['Notification', 'Sound']) {
      const box = await phone.getByRole('switch', { name }).boundingBox();
      assert.ok(box.height >= 44 && box.x + box.width <= PHONE.width, `the ${name} switch can be tapped`);
    }
    await phone.getByRole('switch', { name: 'Sound' }).tap();
    await phone.waitForFunction(() => window.__tones === 2);
    await shot(phone, 'phone-4-alerts');
  }, phone);

  await it('the phone logged no errors', async () => assert.deepEqual(phone.errors, []), phone);
  await phone.context().close();

  other = await startServer('--no-worktrees');
  await it('--no-worktrees leaves worktrees out', async () => {
    const sources = (await json(`${other.base}/api/sources`)).sources;
    assert.equal(sources.filter((s) => s.worktree).length, 0);
    assert.equal(sources.length, 4);
  });

  console.log(`\n${passed.length} steps passed`);
} finally {
  await browser.close();
  child.kill();
  other?.child.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
