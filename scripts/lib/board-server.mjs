// A board to test against: a temporary copy of demo/ and the real binary serving it.
// Agents are played by writing files, which is all the board ever sees of them.
// Used by the tests in e2e/ and by scripts/e2e-touch.mjs.

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyDemo } from './demo-workspace.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** The branch an agent works on when a test calls `addWorktree`. */
export const BRANCH = 'agent/saved-addresses';

function findBackend() {
  const given = process.env.OPENSPEC_UI_BIN;
  const candidates = given
    ? [path.resolve(root, given)]
    : ['release', 'debug'].map((p) => path.join(root, 'backend/target', p, 'openspec-ui'));
  // The newest build: an old release binary must not stand in for today's code.
  const found = candidates.filter((p) => fs.existsSync(p)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  if (!found) throw new Error(`No backend binary at ${candidates.join(' or ')}. Build it first: npm run build`);
  return found;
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

const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

export function createBoard() {
  const backend = findBackend();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'openspec-ui-e2e-'));
  const workspace = path.join(tmp, 'fernhill');
  const worktree = path.join(tmp, 'worktrees', 'saved-addresses');
  copyDemo(root, workspace);
  let child = null;
  let port = null;

  const board = {
    tmp,
    workspace,
    worktree,
    get base() {
      return `http://127.0.0.1:${port}`;
    },

    /** Start the server; a second start after `stop` keeps the address. */
    async start(...flags) {
      port ??= await freePort();
      child = spawn(backend, [workspace, '--port', String(port), '--no-open', '--rescan-interval', '1', ...flags], {
        cwd: workspace,
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      for (let i = 0; i < 100; i++) {
        if (child.exitCode !== null) throw new Error(`backend exited early (code ${child.exitCode})`);
        try {
          if ((await fetch(`${board.base}/api/info`)).ok) return;
        } catch {
          // not up yet
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error('backend did not start within 10s');
    },

    async stop() {
      if (!child || child.exitCode !== null) return;
      const gone = new Promise((r) => child.once('exit', r));
      child.kill();
      await gone;
    },

    async dispose() {
      await board.stop();
      fs.rmSync(tmp, { recursive: true, force: true });
    },

    json: async (url) => (await fetch(`${board.base}${url}`)).json(),

    changeDir: (repo, change) => path.join(workspace, repo, 'openspec/changes', change),

    /** An agent checks tasks off: one by number, or all of them. */
    check(repo, change, task) {
      checkFile(path.join(board.changeDir(repo, change), 'tasks.md'), task);
    },

    /** Write a change that has nothing but a tasks file. */
    writeTasks(repo, change, text) {
      fs.mkdirSync(board.changeDir(repo, change), { recursive: true });
      fs.writeFileSync(path.join(board.changeDir(repo, change), 'tasks.md'), text);
    },

    /** Give storefront a git worktree with the same files as the main checkout. */
    addWorktree() {
      const repo = path.join(workspace, 'storefront');
      git(repo, 'init', '-q', '-b', 'main');
      git(repo, 'add', '-A');
      git(repo, 'commit', '-q', '-m', 'demo');
      git(repo, 'worktree', 'add', '-q', worktree, '-b', BRANCH);
    },

    /** The agent in that worktree finishes add-saved-addresses there. */
    finishInWorktree() {
      checkFile(path.join(worktree, 'openspec/changes/add-saved-addresses/tasks.md'));
    },
  };
  return board;
}

function checkFile(file, task) {
  const text = fs.readFileSync(file, 'utf8');
  const next = task ? text.replace(`- [ ] ${task}`, `- [x] ${task}`) : text.replaceAll('- [ ]', '- [x]');
  if (next === text) throw new Error(`nothing to check in ${file}`);
  fs.writeFileSync(file, next);
}
