import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4384';

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 2,
  use: { baseURL, reducedMotion: 'reduce', screenshot: 'only-on-failure' },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4384 --ignore-lock',
    url: baseURL,
    reuseExistingServer: false
  },
  projects: [
    { name: 'escritorio', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'móvil', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }
  ]
});
