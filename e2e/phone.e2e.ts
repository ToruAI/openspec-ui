// The phone layout. Taps here are mouse clicks: the framework does not emulate touch yet,
// so scripts/e2e-touch.mjs walks the same path once with real touch events.
import { expect } from 'e2e';
import { BRANCH, PHONE, test } from './fixtures.ts';

test.beforeEach(async ({ browser }) => {
  await browser.setViewport(PHONE);
});

test('a phone opens on what needs you, fits the screen and has rows big enough to tap', async ({ ui, screen, browser }) => {
  await ui.open();
  await expect(screen.getByRole('tab', { selected: true })).toHaveText(/Needs you\s*5/);
  await expect(screen.getByRole('list', 'Needs you').getByRole('listitem')).toHaveCount(5);
  const heights = await browser.evaluate(() =>
    [...document.querySelectorAll('[data-attention]')].map((el) => el.getBoundingClientRect().height));
  expect(heights).toHaveLength(5);
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
  expect(await browser.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('on a phone the review stacks goal, spec changes and tasks and fits the screen', async ({ board, ui, screen }) => {
  board.addWorktree();
  board.finishInWorktree();
  await ui.open();
  await screen.getByRole('listitem').filter({ hasText: BRANCH }).getByRole('button').tap();
  const dialog = screen.getByRole('dialog');
  await expect(dialog.getByRole('tab', { selected: true })).toHaveText('Review');
  await expect(dialog).toContainText('9/9 tasks checked, not verified');
  const tops = [];
  for (const name of ['Goal', 'Spec changes', 'Tasks']) {
    const box = (await dialog.getByRole('region', name).boundingBox())!;
    tops.push(box.y);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width + 1);
  }
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  await dialog.getByRole('button', 'Close').tap();
  await expect(dialog).toBeHidden();
});

test('on a phone the stage tabs show the worktree card, and the menu has both alerts', async ({ board, ui, screen, browser }) => {
  board.addWorktree();
  board.finishInWorktree();
  await ui.open();
  await screen.getByRole('tab', { name: /Complete/ }).tap();
  await expect(browser.locator('[data-card-id]').filter({ hasText: BRANCH })).toBeVisible();
  await screen.getByRole('button', 'Open menu').tap();
  await new Promise((r) => setTimeout(r, 700)); // the menu slides in
  for (const name of ['Notification', 'Sound']) {
    const box = (await screen.getByRole('switch', name).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
  }
  await screen.getByRole('switch', 'Sound').tap();
  await expect.poll(() => ui.seen('__tones')).toBe(2);
});
