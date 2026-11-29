import { defineConfig } from '@playwright/test';

const python =
  process.env.PYTHON ?? (process.platform === 'win32' ? '..\\.venv\\Scripts\\python' : 'python');

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  workers: 1, // one story, one database
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:8123',
    channel: process.env.CHANNEL, // CHANNEL=chrome uses the installed Chrome
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `${python} -m scripts.e2e_server`,
    cwd: '../backend',
    url: 'http://localhost:8123/api/health',
    timeout: 120_000,
    env: { PYTHONPATH: '.' },
  },
});
