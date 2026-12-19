import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
const executablePath =
  process.env.CHROME_BIN ||
  ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync)
export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  timeout: 120000,
  expect: { timeout: 12000 },
  use: {
    baseURL: 'http://127.0.0.1:' + Number(process.env.FRONTEND_PORT || 15311),
    browserName: 'chromium',
    launchOptions: { executablePath, args: ['--no-proxy-server'] },
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    viewport: { width: 1366, height: 850 },
    screenshot: 'only-on-failure',
  },
})
