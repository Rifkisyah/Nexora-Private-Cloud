import { defineConfig } from '@playwright/test'
import config from './playwright.config'

export default defineConfig({
  ...config,
  testMatch: 'prototype.spec.ts',
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort --outDir dist-demo',
    url: 'http://127.0.0.1:4173/nexora-cloud/',
    reuseExistingServer: false,
  },
})
