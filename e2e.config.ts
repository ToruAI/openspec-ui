import type { E2EConfig } from 'e2e';
import { web } from '@e2e-dev/web';
import { htmlReporter } from '@e2e-dev/html-reporter';

export default {
  tests: 'e2e/**/*.e2e.ts',
  targets: [
    {
      name: 'chromium',
      engine: web({ viewport: { width: 1440, height: 900 }, initScripts: [{ path: 'e2e/observe.js' }] }),
      // Every test starts its own server on a free port (e2e/fixtures.ts) and opens that address.
      app: { url: 'http://127.0.0.1:3000', identity: 'openspec-ui' },
    },
  ],
  timeout: 60_000,
  actionTimeout: 10_000,
  assertionTimeout: 15_000, // the board learns about files from a watcher and a rescan
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  retries: 0, // a test that needs a second try is a bug here or in the board
  video: 'retain-on-failure',
  reporters: ['list', htmlReporter()],
} satisfies E2EConfig;
