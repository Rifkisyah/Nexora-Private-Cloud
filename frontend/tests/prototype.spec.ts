import { expect, test } from '@playwright/test'

test('menampilkan data simulasi dan tata letak tanpa overflow', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByText('Prototipe · Semua data')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Penyimpanan' })).toBeVisible()
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '24.8')
  const width = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(width).toBe(0)
  const mobile = page.viewportSize()!.width <= 700
  await expect(page.getByRole('navigation', { name: mobile ? 'Navigasi seluler' : 'Navigasi utama' })).toBeVisible()

  if (process.env.PROTOTYPE_CAPTURE_DIR) {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({
      path: `${process.env.PROTOTYPE_CAPTURE_DIR}/nexora-${test.info().project.name}.png`,
      fullPage: !mobile,
      scale: 'css',
    })
  }
})

test('membuka folder, mencari file, dan menutup pratinjau', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('link', { name: /Proyek Studio/ }).click()
  await expect(page.getByRole('heading', { name: 'Proyek Studio' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Riset Pengguna/ })).toBeVisible()
  await page.getByRole('button', { name: 'Cari file simulasi' }).click()
  await page.getByRole('textbox', { name: 'Nama file' }).fill('anggaran')
  await page.getByRole('button', { name: /Anggaran 2026/ }).click()
  await expect(page.getByRole('dialog', { name: 'Anggaran 2026.xlsx' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('mengubah tema dan tampilan serta memilih berkas tanpa request API', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET' || !request.url().includes('/nexora-cloud/')) requests.push(request.url())
  })
  await page.goto('./')
  await page.getByRole('button', { name: 'Coba unggah' }).click()
  await page.getByLabel('Pilih file').setInputFiles({ name: 'contoh.txt', mimeType: 'text/plain', buffer: Buffer.from('simulasi') })
  await expect(page.getByRole('list', { name: 'Antrean simulasi' })).toContainText('contoh.txt')
  await page.getByRole('button', { name: 'Tutup' }).click()
  await page.goto('./settings')
  await page.getByRole('button', { name: 'Gelap' }).click()
  await expect(page.locator('.app')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'Grid' }).click()
  await page.getByRole('link', { name: 'File Saya' }).click()
  await expect(page.getByRole('button', { name: 'Grid' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: /Brief Desain/ })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Daftar' })).toHaveAttribute('aria-pressed', 'true')
  expect(requests).toEqual([])
})
