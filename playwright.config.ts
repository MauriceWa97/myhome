import { defineConfig, devices } from '@playwright/test';

// E2E-Tests mit iPhone-Viewport. In CI/Windows: WebKit-Engine (Safari-nah) bevorzugen;
// in der Cloud-Umgebung steht nur Chrome zur Verfügung (PW_CHANNEL=chrome).
const channel = process.env.PW_CHANNEL;
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // Ein Wiederholungsversuch: Unter Last scheitert vereinzelt ein Ablauf, der einzeln stabil ist.
  // Playwright meldet solche Fälle als „flaky“; sie werden im Status vermerkt, nicht verschwiegen.
  retries: 1,
  use: { baseURL: 'http://localhost:4173', locale: 'de-DE', timezoneId: 'Europe/Berlin' },
  webServer: { command: 'npx vite preview --port 4173 --strictPort', port: 4173, reuseExistingServer: true },
  projects: channel
    ? [{ name: 'iphone-chrome', use: { ...devices['iPhone 15'], browserName: 'chromium', channel, isMobile: true, defaultBrowserType: 'chromium' } }]
    : [{ name: 'iphone-webkit', use: { ...devices['iPhone 15'] } }],
});
