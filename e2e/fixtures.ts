import { test as base } from '@e2e-dev/web';
import { expect } from 'e2e';
import { createBoard } from '../scripts/lib/board-server.mjs';

export { BRANCH } from '../scripts/lib/board-server.mjs';

export const DESKTOP = { width: 1440, height: 900 };
export const PHONE = { width: 390, height: 844 };

type Board = ReturnType<typeof createBoard>;

export const test = base.extend<{ board: Board; ui: ReturnType<typeof helpers> }>({
  /** A fresh copy of the demo workspace with its own server; `ui.open` starts it. */
  board: async ({}, use) => {
    const board = createBoard();
    try {
      await use(board);
    } finally {
      await board.dispose();
    }
  },
  /** The board on screen. After every test the page must have logged no errors. */
  ui: async ({ board, app, browser, screen }, use) => {
    const ui = helpers(board, app, browser, screen);
    await use(ui);
    if (ui.opened) {
      const errors = await browser.evaluate(() => JSON.parse(sessionStorage.getItem('__errors') ?? '[]') as string[]);
      expect(errors).toEqual([]);
    }
  },
});

function helpers(board: Board, app: any, browser: any, screen: any) {
  return {
    opened: false,
    async open(...flags: string[]) {
      await board.start(...flags);
      this.opened = true;
      await app.open(board.base);
      await expect(screen.getByRole('main')).toContainText('Ready to apply');
    },
    /** Cards of one change in one stage column. */
    card: (column: string, change: string) =>
      browser.locator(`section[aria-label="${column}"] [data-card-id]`).filter({ hasText: change }),
    queue: () => screen.getByRole('region', 'Needs you'),
    row: (text: string) => screen.getByRole('region', 'Needs you').getByRole('listitem').filter({ hasText: text }),
    /** What observe.js recorded: __notes, __tones, __flights, __flightMs. */
    seen: (name: string) => browser.evaluate((key: string) => (window as any)[key], name),
    /** The person looks at another window. */
    lookAway: () => browser.evaluate(() => { (window as any).__away = true; }),
    async notificationsOn() {
      await screen.getByRole('button', 'Tell me when a change needs me').tap();
      const panel = screen.getByRole('dialog', 'Alerts');
      await panel.getByRole('switch', 'Notification').tap();
      await expect(panel.getByRole('switch', 'Notification')).toBeChecked();
      await expect(panel.getByRole('switch', 'Sound')).not.toBeChecked();
      await browser.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(screen.getByRole('button', 'Alerts are on')).toBeVisible();
    },
  };
}
