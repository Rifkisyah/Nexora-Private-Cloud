import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

const origins = (process.env.NEXORA_TEST_ORIGINS ?? 'https://localhost:8443').split(',')
const browser = await chromium.launch({ executablePath: process.env.NEXORA_TEST_CHROMIUM })

try {
  for (const value of origins) {
    const origin = new URL(value)
    assert.equal(origin.protocol, 'https:')
    const page = await browser.newPage()
    const assets = new Set()
    const failures = []

    page.on('pageerror', () => failures.push('JavaScript exception'))
    page.on('console', (message) => {
      if (message.type() === 'error' && !/status of 401/.test(message.text())) {
        failures.push('browser console error')
      }
    })
    page.on('response', (response) => {
      const url = new URL(response.url())
      if (url.origin !== origin.origin || !url.pathname.startsWith('/nexora-cloud/assets/')) return
      const kind = response.request().resourceType()
      if (response.status() >= 400) failures.push(`${kind} HTTP ${response.status()}`)
      else assets.add(kind)
    })

    const login = page.getByRole('heading', { name: 'Masuk ke cloud' })
    assert.equal((await page.goto(new URL('/nexora-cloud/', origin).href))?.status(), 200)
    await login.waitFor()
    await page.evaluate(() => document.fonts.ready)
    for (const kind of ['script', 'stylesheet', 'font']) assert.ok(assets.has(kind), `Missing ${kind}`)
    assert.ok(await page.locator('img[src="/nexora-cloud/brand.svg"]').evaluate((image) => image.complete && image.naturalWidth > 0))

    assert.equal((await page.goto(new URL('/nexora-cloud/files?path=Documents', origin).href))?.status(), 200)
    await login.waitFor()
    assert.equal(new URL(page.url()).pathname, '/nexora-cloud/login')
    assert.equal((await page.reload())?.status(), 200)
    await login.waitFor()

    const listing = await page.request.get(new URL('/nexora-cloud/api/v1/files?path=', origin).href, { maxRedirects: 0 })
    assert.equal(listing.status(), 401)
    assert.equal((await listing.json()).error?.code, 'session_invalid')

    assert.deepEqual(failures, [])
    console.log(`PASS ${origin.origin} · shell, assets, protected deep link, refresh, console`)
    await page.close()
  }
} finally {
  await browser.close()
}
