// The rest of the app: idea notes and settings (the two places that write), specs,
// search, layout and the archive.
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'e2e';
import { test } from './fixtures.ts';

test('an idea is written to its repo, edited there, and deleted only after a yes', async ({ board, ui, screen, browser }) => {
  const dir = path.join(board.workspace, 'storefront/openspec/ideas');
  const before = fs.readdirSync(dir).sort();
  const added = () => fs.readdirSync(dir).filter((f) => !before.includes(f));
  await ui.open();

  await screen.getByRole('button', 'New idea').first().tap();
  const form = screen.getByRole('dialog');
  await form.getByRole('combobox').tap();
  await screen.getByRole('option', 'storefront').tap();
  await form.getByLabel('Title').fill('Gift wrapping');
  await form.getByLabel('Description').fill('Offer it at checkout.');
  await form.getByRole('button', 'Save Idea').tap();
  await expect(form).toBeHidden();
  await expect.poll(() => added().length).toBe(1);
  const file = path.join(dir, added()[0]);
  expect(fs.readFileSync(file, 'utf8')).toContain('# Gift wrapping');
  expect(fs.readFileSync(file, 'utf8')).toContain('Offer it at checkout.');

  await screen.getByRole('button', { name: /^Show ideas/ }).tap();
  await screen.getByRole('button', { name: /Offer it at checkout/ }).tap();
  await screen.getByRole('dialog').getByRole('button', 'Edit').tap();
  await screen.getByRole('dialog').getByLabel('Title').fill('Gift wrapping and a card');
  await screen.getByRole('dialog').getByRole('button', 'Update Idea').tap();
  await expect.poll(() => fs.readFileSync(file, 'utf8')).toContain('# Gift wrapping and a card');

  // "No" keeps the file, "yes" deletes this one and no other.
  const keep = await browser.onDialog('dismiss');
  await screen.getByRole('button', { name: /Gift wrapping and a card/ }).tap();
  await screen.getByRole('dialog').getByRole('button', 'Delete').tap();
  await keep();
  expect(fs.existsSync(file)).toBe(true);
  await browser.onDialog('accept');
  await screen.getByRole('dialog').getByRole('button', 'Delete').tap();
  await expect.poll(() => fs.existsSync(file)).toBe(false);
  expect(fs.readdirSync(dir).sort()).toEqual(before);
});

test('settings add and remove a source on the board and touch no files', async ({ board, ui, screen, browser }) => {
  const project = path.join(board.tmp, 'elsewhere');
  const tasks = path.join(project, 'openspec/changes/print-labels/tasks.md');
  fs.mkdirSync(path.dirname(tasks), { recursive: true });
  fs.writeFileSync(tasks, '- [x] 1.1 Print a label\n');
  await ui.open();
  const tiles = screen.getByRole('group', 'Repos').getByRole('button');
  await expect(tiles).toHaveCount(5);
  await screen.getByRole('button', 'Settings').tap();
  const dialog = screen.getByRole('dialog');
  await dialog.getByLabel('Name').fill('elsewhere');
  await dialog.getByLabel('Path').fill(project);
  await dialog.getByRole('button', 'Add Source').tap();
  await expect(dialog).toContainText('Changes saved successfully');
  await browser.keyboard.press('Escape');
  await expect(tiles).toHaveCount(6);
  await expect(ui.card('Complete', 'print-labels')).toBeVisible();

  await screen.getByRole('button', 'Settings').tap();
  await browser.locator('[role=dialog] .divide-y > div').filter({ hasText: project }).getByRole('button').tap();
  await expect.poll(async () => (await board.json('/api/sources')).sources.length).toBe(4);
  await browser.keyboard.press('Escape');
  await expect(tiles).toHaveCount(5);
  expect(fs.existsSync(tasks)).toBe(true);
});

test('settings refuse a path that is not there and say so', async ({ board, ui, screen }) => {
  await ui.open();
  await screen.getByRole('button', 'Settings').tap();
  const dialog = screen.getByRole('dialog');
  await dialog.getByLabel('Name').fill('nowhere');
  await dialog.getByLabel('Path').fill(path.join(board.tmp, 'nowhere'));
  await dialog.getByRole('button', 'Add Source').tap();
  await expect(dialog).toContainText('nowhere was not added');
  expect((await board.json('/api/sources')).sources).toHaveLength(4);
});

test('the specs view opens a spec and follows the file', async ({ board, ui, screen }) => {
  await ui.open();
  await screen.getByRole('button', 'Specs').tap();
  await screen.getByRole('button', { name: /shopping-cart/ }).tap();
  await expect(screen.getByRole('article')).toContainText('Requirement');
  await expect(screen.getByRole('main')).toContainText('openspec/specs/shopping-cart/spec.md');
  fs.appendFileSync(path.join(board.workspace, 'storefront/openspec/specs/shopping-cart/spec.md'), '\nWritten while you read.\n');
  await expect(screen.getByRole('article')).toContainText('Written while you read.');
});

test('search narrows the board and clearing it brings everything back', async ({ ui, screen, browser }) => {
  await ui.open();
  const cards = browser.locator('[data-card-id]');
  const all = await cards.count();
  await screen.getByRole('searchbox', { name: /Search/ }).fill('refunds');
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('add-partial-refunds');
  await screen.getByRole('button', 'Clear search').tap();
  await expect(cards).toHaveCount(all);
});

test('a repo tile filters the board, and the by-repo layout survives a reload', async ({ ui, screen, browser }) => {
  await ui.open();
  const cards = browser.locator('[data-card-id]');
  const all = await cards.count();
  const tile = screen.getByRole('group', 'Repos').getByRole('button').filter({ hasText: 'storefront' });
  await tile.tap();
  await expect(ui.card('Ready to apply', 'add-partial-refunds')).toHaveCount(0);
  await expect(ui.card('In progress', 'add-saved-addresses')).toBeVisible();
  await screen.getByRole('group', 'Repos').getByRole('button').first().tap();
  await expect(cards).toHaveCount(all);

  await screen.getByRole('group', 'Board layout').getByRole('button', 'By repo').tap();
  await expect(browser.locator('section[aria-label="storefront"] [data-card-id]').filter({ hasText: 'add-saved-addresses' })).toBeVisible();
  await browser.reload();
  await expect(browser.locator('section[aria-label="storefront"]')).toHaveCount(1);
});

test('archived changes show on request, and the dark theme stays after a reload', async ({ ui, screen, browser }) => {
  await ui.open();
  await expect(screen.getByText('add-guest-checkout')).toHaveCount(0);
  await screen.getByRole('button', 'Archived').tap();
  await expect(ui.card('Archived', 'add-guest-checkout')).toBeVisible();

  const dark = () => browser.evaluate(() => document.documentElement.classList.contains('dark'));
  expect(await dark()).toBe(false);
  await screen.getByRole('button', 'Switch to dark theme').tap();
  await expect.poll(dark).toBe(true);
  await browser.reload();
  await expect.poll(dark).toBe(true);
});
