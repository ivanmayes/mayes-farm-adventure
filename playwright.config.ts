import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests run against a production build in headless Chromium.
 * WebGL is rendered in software (SwiftShader), so no graphics card is needed
 * and screenshots come out the same on every run on the same machine.
 *
 *   npm run test:e2e          run the tests
 *   npm run test:e2e:update   accept new screenshots as the baseline
 *
 * Screenshot baselines are kept per platform (…-linux.png, …-darwin.png).
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: {
    timeout: 30_000,
    toHaveScreenshot: { threshold: 0.01, maxDiffPixelRatio: 0.03 },
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: 1,
        launchOptions: {
          // Point at an installed Chrome when Playwright's own browser can't be downloaded.
          executablePath: process.env.PW_CHROMIUM_PATH || undefined,
          args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
        },
      },
    },
  ],
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
})
