import fs from 'node:fs';
import { expect } from 'e2e';
import { test } from './fixtures.ts';

test('notifications are asked for on a click and tell when a change finishes, not what already waited', async ({ board, ui }) => {
  await ui.open();
  await ui.notificationsOn();
  expect(await ui.seen('__notes')).toEqual([]);
  // Looking at the board: the queue shows the change, nothing is sent.
  board.check('mobile-app', 'biometric-login');
  await expect(ui.card('Complete', 'biometric-login')).toBeVisible();
  expect(await ui.seen('__notes')).toEqual([]);
  // Looking elsewhere.
  await ui.lookAway();
  board.check('payments-api', 'webhook-retry-backoff');
  await expect.poll(() => ui.seen('__notes')).toEqual([
    { title: 'webhook-retry-backoff: review', body: '11/11 checked, not verified · payments-api' },
  ]);
});

test('the sound plays when switched on and with the news, and says so when the browser holds it back', async ({ board, ui, screen, browser }) => {
  const tones = () => ui.seen('__tones');
  const panel = screen.getByRole('dialog', 'Alerts');
  const finish = () => board.writeTasks('platform-infra', 'sound-check', '- [x] 1.1 Ring\n');
  await ui.open();
  await screen.getByRole('button', 'Tell me when a change needs me').tap();
  expect(await tones()).toBe(0);
  await panel.getByRole('switch', 'Sound').tap();
  await expect.poll(tones).toBe(2); // one chime, two notes
  await panel.getByRole('button', 'Play the sound').tap();
  await expect.poll(tones).toBe(4);
  await browser.keyboard.press('Escape');
  await ui.lookAway();
  finish();
  await expect.poll(tones).toBe(6);
  fs.rmSync(board.changeDir('platform-infra', 'sound-check'), { recursive: true });
  await expect(browser).toHaveTitle('(5) OpenSpec UI');

  // After a reload the browser plays nothing until a click: the bell says so, and a click anywhere is enough.
  await browser.reload();
  await expect(screen.getByRole('button', 'Alerts: the sound waits for a click on this page')).toBeVisible();
  await screen.getByRole('heading', { name: /Complete/ }).first().tap();
  await expect(screen.getByRole('button', 'Alerts are on')).toBeVisible();
  await ui.lookAway();
  finish();
  await expect.poll(tones).toBe(2);
});
