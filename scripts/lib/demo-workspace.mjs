// A working copy of demo/ as a software factory would leave it: the four repos, two
// git worktrees in which agents have moved a change on, and file times that give every
// change a different "last activity". Used for screenshots and for the live demo's
// snapshot, so both show the same board whenever they are made.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** Minutes before `now` that each change's files last changed. */
const LAST_ACTIVITY = {
  'mobile-app/biometric-login': 6,
  'mobile-app/fix-android-deep-links': 190,
  'mobile-app/offline-order-history': 1500,
  'mobile-app/push-notification-preferences': 2900,
  'payments-api/add-partial-refunds': 95,
  'payments-api/add-sepa-direct-debit': 400,
  'payments-api/idempotency-key-expiry': 47,
  'payments-api/webhook-retry-backoff': 12,
  'platform-infra/centralized-log-retention': 4400,
  'platform-infra/migrate-ci-to-self-hosted-runners': 31,
  'platform-infra/postgres-14-to-16-upgrade': 5,
  'storefront/add-saved-addresses': 9,
  'storefront/add-wishlist-sharing': 130,
  'storefront/redesign-product-gallery': 2000,
  'storefront/speed-up-category-pages': 610,
};

/** Agents at work in worktrees: which change each one moved on, and how far. */
export const WORKTREES = [
  { repo: 'payments-api', branch: 'agent/webhook-backoff', change: 'webhook-retry-backoff', check: Infinity, minutesAgo: 4 },
  { repo: 'mobile-app', branch: 'agent/push-preferences', change: 'push-notification-preferences', check: 4, minutesAgo: 7 },
];

/** The freshest file time in the workspace, in minutes before `now`. */
export const FRESHEST_MINUTES = Math.min(...WORKTREES.map((w) => w.minutesAgo), ...Object.values(LAST_ACTIVITY));

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function touch(dir, when) {
  for (const file of walk(dir)) fs.utimesSync(file, when, when);
}

/** One day and two hours after the newest idea note, the clock the demo data is written for. */
function demoNow(workspace) {
  let newest = 0;
  for (const repo of fs.readdirSync(workspace)) {
    const ideas = path.join(workspace, repo, 'openspec/ideas');
    if (!fs.existsSync(ideas)) continue;
    for (const file of fs.readdirSync(ideas)) {
      const stamp = /^createdAt:\s*(\S+)/m.exec(fs.readFileSync(path.join(ideas, file), 'utf8'));
      if (stamp) newest = Math.max(newest, Date.parse(stamp[1]));
    }
  }
  if (!newest) throw new Error(`no idea notes with createdAt under ${workspace}`);
  return new Date(newest + 26 * 3600 * 1000);
}

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=demo', '-c', 'user.email=demo@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

/** Copy demo/ without its generator. */
export function copyDemo(root, workspace) {
  fs.cpSync(path.join(root, 'demo'), workspace, {
    recursive: true,
    filter: (src) => !/[/\\](\.cache|src|node_modules)$/.test(src) && !src.endsWith('generate.mjs'),
  });
}

/**
 * Build the workspace in `workspace` (which must not exist). Returns the clock to show
 * it at. Needs git for the worktrees; `worktrees: false` leaves them out.
 */
export function prepareDemoWorkspace(root, workspace, { worktrees = true } = {}) {
  copyDemo(root, workspace);
  const now = demoNow(workspace);
  const at = (minutes) => new Date(now.getTime() - minutes * 60000);

  for (const [id, minutes] of Object.entries(LAST_ACTIVITY)) {
    const [repo, change] = id.split('/');
    const dir = path.join(workspace, repo, 'openspec/changes', change);
    if (!fs.existsSync(dir)) throw new Error(`demo/ has no change ${id}: update LAST_ACTIVITY in scripts/lib/demo-workspace.mjs`);
    touch(dir, at(minutes));
  }

  if (worktrees) {
    for (const wt of WORKTREES) {
      const repo = path.join(workspace, wt.repo);
      // Hidden, so the search for repos does not look inside; git still knows where it is.
      const dir = path.join(workspace, '.worktrees', `${wt.repo}-${wt.branch.replace(/\//g, '-')}`);
      git(repo, 'init', '-q', '-b', 'main');
      git(repo, 'add', '-A');
      git(repo, 'commit', '-q', '-m', 'Demo workspace');
      git(repo, 'worktree', 'add', '-q', dir, '-b', wt.branch);
      const tasks = path.join(dir, 'openspec/changes', wt.change, 'tasks.md');
      let left = wt.check;
      const text = fs.readFileSync(tasks, 'utf8').replace(/- \[ \]/g, (box) => (left-- > 0 ? '- [x]' : box));
      fs.writeFileSync(tasks, text);
      touch(path.dirname(tasks), at(wt.minutesAgo));
    }
  }
  return now;
}
