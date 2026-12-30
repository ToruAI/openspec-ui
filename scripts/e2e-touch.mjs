#!/usr/bin/env node
// The phone path once with real touch events and a coarse pointer. The tests in e2e/ run
// at phone width too, but their framework taps with a mouse; when it can emulate touch,
// move this there. Uses the installed Google Chrome, like scripts/screenshots.mjs.

import { chromium } from 'playwright-core';
import { BRANCH, createBoard } from './lib/board-server.mjs';

const board = createBoard();
let browser = null;
try {
  board.addWorktree();
  board.finishInWorktree();
  await board.start();
  browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(board.base, { waitUntil: 'domcontentloaded' });

  await page.getByRole('listitem').filter({ hasText: BRANCH }).getByRole('button').tap();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('9/9 tasks checked, not verified').waitFor();
  await dialog.getByRole('button', { name: 'Close' }).tap();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: /Complete/ }).tap();
  await page.locator('[data-card-id]').filter({ hasText: BRANCH }).waitFor();
  await page.getByRole('button', { name: 'Open menu' }).tap();
  await page.getByRole('switch', { name: 'Sound' }).tap();
  await page.getByRole('switch', { name: 'Sound', checked: true }).waitFor();
  if (errors.length) throw new Error(`the page logged errors:\n${errors.join('\n')}`);
  console.log('touch: ok');
} finally {
  await browser?.close();
  await board.dispose();
}
