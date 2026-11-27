import { defineConfig } from '@playwright/test';

const webServerEnv: Record<string, string> = Object.fromEntries(
  Object.entries(process.env).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string'
  )
);

const webServerPort = Number(process.env.QTI_SCORING_SYSTEM_E2E_PORT ?? '3100');
if (!Number.isInteger(webServerPort) || webServerPort < 1 || webServerPort > 65535) {
  throw new Error('QTI_SCORING_SYSTEM_E2E_PORT must be an integer from 1 to 65535');
}
const baseURL = `http://127.0.0.1:${webServerPort}`;

webServerEnv.QTI_SCORING_SYSTEM_REPO_ROOT = '';
webServerEnv.QTI_SCORING_SYSTEM_WORKSPACE_INDEX = '';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: {
    timeout: 10_000,
  },
  // Local Windows runners can saturate the Next.js dev server and
  // cause timeout-based flakes when too many workers run in parallel.
  // CI environments pin their own worker count via Playwright's defaults
  // (and can still override with --workers if needed).
  workers: process.env.CI ? undefined : 2,
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run dev -- --hostname 127.0.0.1 --port ${webServerPort}`,
    url: baseURL,
    env: webServerEnv,
    reuseExistingServer: process.env.QTI_SCORING_SYSTEM_E2E_REUSE_SERVER === 'true',
    timeout: 120_000,
  },
});
