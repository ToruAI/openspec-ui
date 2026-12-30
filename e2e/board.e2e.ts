import fs from 'node:fs';
import { expect } from 'e2e';
import { BRANCH, DESKTOP, test } from './fixtures.ts';

test('the queue lists what waits in every repo, most urgent first, and the tab title counts it', async ({ board, ui, browser }) => {
  await ui.open();
  await expect(ui.queue().getByRole('listitem')).toHaveCount(5);
  await expect(ui.queue().getByRole('listitem').first()).toContainText('6/6 checked, not verified');
  const kinds = await browser.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-attention]')].map((el) => el.dataset.attention ?? ''));
  expect(kinds).toEqual(['review', 'review', 'ready', 'ready', 'ready']);
  await expect(browser).toHaveTitle('(5) OpenSpec UI');
  const api = await board.json('/api/attention');
  expect(api.items.map((c: any) => c.attention.kind)).toEqual(kinds);
});

test('a worktree made while the board runs shows up as a card with its branch once an agent works there', async ({ board, ui, screen, browser }) => {
  await ui.open();
  board.addWorktree();
  const worktrees = async () => (await board.json('/api/sources')).sources.filter((s: any) => s.worktree).map((s: any) => s.worktree);
  await expect.poll(worktrees).toEqual([{ of: 'storefront', branch: BRANCH }]);
  // Same files as the main checkout: no second card, also after the board had time to draw one.
  await new Promise((r) => setTimeout(r, 1500));
  await expect(screen.getByText(BRANCH)).toHaveCount(0);

  board.finishInWorktree();
  await expect(ui.card('Complete', 'add-saved-addresses')).toContainText(BRANCH);
  await expect(ui.card('In progress', 'add-saved-addresses')).toContainText('7/9 tasks'); // main checkout unchanged
  await expect(ui.row(BRANCH)).toContainText('9/9 checked, not verified');
  await expect(browser).toHaveTitle('(6) OpenSpec UI');
  // "All repos" and four repos: the worktree is not a fifth repo.
  await expect(screen.getByRole('group', 'Repos').getByRole('button')).toHaveCount(5);
});

test('a card travels to its new column when a task is checked', async ({ board, ui, browser }) => {
  await ui.open();
  expect(await ui.seen('__flights')).toBe(0);
  board.check('payments-api', 'add-partial-refunds', '1.1');
  await expect(ui.card('In progress', 'add-partial-refunds')).toContainText('1/10 tasks');
  expect(await ui.seen('__flights')).toBe(1);
  await expect(ui.card('Ready to apply', 'add-partial-refunds')).toHaveCount(0);
  await expect(browser).toHaveTitle('(4) OpenSpec UI'); // started: it no longer waits
  await expect(browser.locator('[data-card-flight]')).toHaveCount(0);
});

test('with reduced motion the card changes column without travelling', async ({ board, ui, browser }) => {
  await browser.emulateMedia({ reducedMotion: 'reduce' });
  await ui.open();
  board.check('platform-infra', 'centralized-log-retention', '1.1');
  await expect(ui.card('In progress', 'centralized-log-retention')).toBeVisible();
  expect(await ui.seen('__flights')).toBe(0);
});

test('a card that leaves a scrolled column travels all the way', async ({ board, ui, browser }) => {
  // Make the column a little shorter than its cards and scroll it to the end. When the first
  // card leaves, the column fits again and the browser moves the scroll position by itself:
  // that is not the person scrolling, and the card must still travel.
  await ui.open();
  board.check('payments-api', 'add-partial-refunds', '1.1');
  await expect(ui.card('In progress', 'add-partial-refunds')).toBeVisible();
  await expect.poll(() => ui.seen('__flightMs')).not.toBeNull();
  const measure = () =>
    browser.evaluate(() => {
      let scroller = document.querySelector('section[aria-label="In progress"] [data-card-id]')!.parentElement!;
      while (getComputedStyle(scroller).overflowY !== 'auto') scroller = scroller.parentElement!;
      scroller.scrollTop = scroller.scrollHeight;
      return { content: scroller.scrollHeight, visible: scroller.clientHeight, top: scroller.scrollTop };
    });
  const before = await measure();
  await browser.setViewport({ width: DESKTOP.width, height: DESKTOP.height + before.content - before.visible - 50 });
  const scrolled = await measure();
  expect(scrolled.top).toBeGreaterThan(0);
  expect(scrolled.top).toBeLessThanOrEqual(60);
  await browser.evaluate(() => { (window as any).__flightMs = null; });
  await new Promise((r) => setTimeout(r, 200)); // the scroll event of the measurement is not a person either
  board.check('payments-api', 'add-partial-refunds');
  await expect(ui.card('Complete', 'add-partial-refunds')).toBeVisible();
  await expect.poll(() => ui.seen('__flightMs')).not.toBeNull();
  expect(await ui.seen('__flightMs')).toBeGreaterThan(380); // of 400
});

test('the review puts goal, spec changes and tasks side by side and says what a checkmark is not', async ({ board, ui, screen, browser }) => {
  board.addWorktree();
  board.finishInWorktree();
  await ui.open();
  await ui.row(BRANCH).getByRole('button').tap();
  const dialog = screen.getByRole('dialog');
  await expect(dialog.getByRole('tab', { selected: true })).toHaveText('Review');
  const verdict = dialog.getByTestId('review-verdict');
  await expect(verdict).toContainText('9/9 tasks checked, not verified');
  await expect(verdict).toContainText('does not know whether tests passed');
  await expect(verdict).toContainText('openspec archive add-saved-addresses');
  await expect(dialog).toContainText(BRANCH);
  const boxes = [];
  for (const name of ['Goal', 'Spec changes', 'Tasks']) boxes.push((await dialog.getByRole('region', name).boundingBox())!);
  expect(boxes[0].x).toBeLessThan(boxes[1].x);
  expect(boxes[1].x).toBeLessThan(boxes[2].x);
  expect(Math.abs(boxes[0].y - boxes[2].y)).toBeLessThan(2);
  expect(await dialog.getByRole('region', 'Spec changes').getByRole('listitem').count()).toBeGreaterThan(0);
  await expect(dialog.getByRole('region', 'Tasks')).toContainText('9/9 checked');

  await dialog.getByRole('region', 'Goal').getByRole('button', { name: /Proposal/ }).tap();
  await expect(dialog.getByRole('tab', { selected: true })).toHaveText('Proposal');
  await browser.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('the keyboard opens a change from the queue', async ({ ui, screen, browser }) => {
  await ui.open();
  await ui.queue().getByRole('listitem').first().getByRole('button').focus();
  await browser.keyboard.press('Enter');
  await expect(screen.getByRole('dialog').getByRole('tab', { selected: true })).toHaveText('Review');
  await browser.keyboard.press('Escape');
  await expect(screen.getByRole('dialog')).toBeHidden();
});

test('the queue folds to a rail that keeps the count, and stays folded', async ({ ui, screen, browser }) => {
  await ui.open();
  await screen.getByRole('button', 'Hide what needs you').tap();
  await expect(screen.getByRole('button', 'Show what needs you (5)')).toBeVisible();
  await browser.reload();
  await screen.getByRole('button', 'Show what needs you (5)').tap();
  await expect(ui.queue().getByRole('listitem')).toHaveCount(5);
});

test('a project added while the board runs joins it quietly, keeps the worktrees, and leaves when removed', async ({ board, ui, screen, browser }) => {
  board.addWorktree();
  board.finishInWorktree();
  await ui.open();
  await ui.notificationsOn();
  await ui.lookAway();
  const tiles = screen.getByRole('group', 'Repos').getByRole('button');
  board.writeTasks('returns-portal', 'print-labels', '- [x] 1.1 Print a label\n');
  await expect(ui.card('Complete', 'print-labels')).toBeVisible();
  await expect(tiles).toHaveCount(6);
  await expect(ui.card('Complete', 'add-saved-addresses')).toContainText(BRANCH);
  // This change already waited before the board knew the project: no news.
  expect(await ui.seen('__notes')).toEqual([]);
  // What happens there from now on is watched, and is news.
  board.writeTasks('returns-portal', 'refund-status', '- [x] 1.1 Show the status\n');
  await expect.poll(async () => (await ui.seen('__notes')).length).toBe(1);
  await expect(browser).toHaveTitle('(8) OpenSpec UI');

  fs.rmSync(`${board.workspace}/returns-portal`, { recursive: true });
  await expect(browser).toHaveTitle('(6) OpenSpec UI');
  await expect(tiles).toHaveCount(5);
});

test('--no-worktrees leaves worktrees out', async ({ board }) => {
  board.addWorktree();
  board.finishInWorktree();
  await board.start('--no-worktrees');
  const { sources } = await board.json('/api/sources');
  expect(sources.filter((s: any) => s.worktree)).toHaveLength(0);
  expect(sources).toHaveLength(4);
});

test('the board catches up by itself after the server was restarted', async ({ board, ui, browser }) => {
  await ui.open();
  await board.stop();
  board.check('payments-api', 'add-partial-refunds', '1.1');
  await board.start();
  await expect(ui.card('In progress', 'add-partial-refunds')).toContainText('1/10 tasks');
  await expect(browser).toHaveTitle('(4) OpenSpec UI');
});
