import { expect, test, type Page } from '@playwright/test'
import type { Account, FileNode, Quota } from '../src/api'

const prefix = '/nexora-cloud/api/v1'
const quota: Quota = { state: 'limited', used: 500000000, available: 1500000000, total: 2000000000, percentage: 25 }

function file(name: string, path = name, is_folder = false): FileNode {
  return {
    id: path, path, name, is_folder, size: is_folder ? null : 1200, mime_type: 'text/plain',
    modified: '2026-12-13T00:00:00+00:00', etag: null, permissions: 'RG',
    favorite: !is_folder, owner: 'Ayu', has_preview: false, shared: false,
  }
}

async function backend(page: Page, initialUser: 'Ayu' | null = null) {
  let user: 'Ayu' | 'Bima' | null = initialUser
  let next: 'Ayu' | 'Bima' = 'Ayu'
  let polls = 0
  let failListing = false
  let releaseList: (() => void) | undefined
  const listingBlocked = new Promise<void>((resolve) => { releaseList = resolve })
  let blockListing = false
  let uploadHeld = false
  let bulkFixture = false
  let browseFixture = false
  let releaseUpload: (() => void) | undefined
  const pendingUpload = new Promise<void>((resolve) => { releaseUpload = resolve })
  const uploads: string[] = []
  const requests: string[] = []

  function session(name: string): Account {
    return { user: { id: name.toLowerCase(), display_name: name, email: null, enabled: true }, csrf_token: 'csrf-session', cache_scope: 'scope-' + name }
  }

  await page.route('**/nexora-cloud/api/v1/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.slice(prefix.length)
    requests.push(path)
    if (path === '/auth/me') {
      return user ? route.fulfill({ json: session(user) }) : route.fulfill({ status: 401, json: { error: { code: 'session_invalid' } } })
    }
    if (path === '/auth/login/start') {
      polls = 0
      return route.fulfill({ json: { login_url: url.origin + '/login/v2/flow/fixture', csrf_token: 'csrf-login', expires_in: 30, poll_after: 1 } })
    }
    if (path === '/auth/login/poll') {
      expect(request.headers()['x-csrf-token']).toBe('csrf-login')
      if (++polls === 1) return route.fulfill({ json: { state: 'pending', session: null } })
      user = next
      return route.fulfill({ json: { state: 'authorized', session: session(user) } })
    }
    if (path === '/auth/logout') {
      expect(request.headers()['x-csrf-token']).toBe('csrf-session')
      user = null
      next = 'Bima'
      return route.fulfill({ json: { revoked: true } })
    }
    if (path === '/server/status') return route.fulfill({ json: { available: true, version: '35.0.4' } })
    if (!user) return route.fulfill({ status: 401, json: { error: { code: 'session_invalid' } } })

    const rootFile = file(`Catatan ${user}.txt`)
    rootFile.permissions = 'RGWDNV'
    if (path === '/uploads/limits') return route.fulfill({ json: { max_bytes: 1073741824, threshold_bytes: 104857600, chunking: true } })
    if (path === '/uploads/file') {
      expect(request.method()).toBe('PUT')
      expect(request.headers()['x-csrf-token']).toBe('csrf-session')
      const name = url.searchParams.get('path')!
      if (uploadHeld) await pendingUpload
      uploads.push(name)
      return route.fulfill({ json: { ok: true } })
    }
    if (path === '/files/transfer') {
      if (bulkFixture) {
        expect(request.headers()['x-csrf-token']).toBe('csrf-session')
        const body = request.postDataJSON()
        expect(body.operation).toBe('copy')
        if (body.path === 'Folder kerja') {
          expect(body.destination).toBe('Tujuan/Folder kerja')
          return route.fulfill({ status: 403, json: { error: { code: 'file_forbidden' } } })
        }
        expect(body.path).toBe(rootFile.path)
        expect(body.source_etag).toBe('"revision"')
        if (body.destination === 'Tujuan/' + rootFile.name) {
          return route.fulfill({ status: 412, json: { error: { code: 'destination_conflict' } } })
        }
        expect(body.destination).toBe('Tujuan/Catatan Ayu (2).txt')
        return route.fulfill({ json: { ok: true } })
      }
      expect(request.postDataJSON()).toEqual({ path: rootFile.path, destination: 'Catatan baru.txt', operation: 'move' })
      return route.fulfill({ json: { ok: true } })
    }
    if (path === '/dashboard') return route.fulfill({ json: { quota, root_count: 2, root_favorites: [rootFile], recent: [rootFile] } })
    if (path === '/storage/quota') return route.fulfill({ json: quota })
    if (path === '/favorites') return route.fulfill({ json: [rootFile] })
    if (path === '/files/metadata') return route.fulfill({ json: rootFile })
    if (path === '/auth/avatar') return route.fulfill({ status: 404 })
    if (path === '/files') {
      if (blockListing) await listingBlocked
      if (failListing) return route.fulfill({ status: 504, json: { error: { code: 'upstream_timeout' } } })
      const folder = url.searchParams.get('path')
      const files = folder ? [file('Riset é.txt', `${folder}/Riset é.txt`)] : [
        { ...file('Folder kerja', 'Folder kerja', true), permissions: 'GCK' }, rootFile,
        ...uploads.map((name) => file(name)),
      ]
      if (folder === 'Folder kerja') files.push(file('Arsip proyek dengan nama yang panjang', 'Folder kerja/Arsip proyek dengan nama yang panjang', true))
      if (bulkFixture && !folder) {
        rootFile.etag = '"revision"'
        files.push(file('Tujuan', 'Tujuan', true))
      }
      if (browseFixture && !folder) {
        files.push(
          { ...file('Foto 10.png'), mime_type: 'image/png', favorite: false, size: 10240 },
          { ...file('Foto 2.png'), mime_type: 'image/png', size: 2048 },
        )
      }
      return route.fulfill({ json: { files, path: folder ?? '', folder: { ...file(folder ?? '', folder ?? '', true), permissions: 'GCK' } } })
    }
    return route.fulfill({ status: 404, json: { error: { code: 'endpoint_not_found' } } })
  })
  return {
    requests,
    block: () => { blockListing = true },
    fail: () => { failListing = true; blockListing = false; releaseList?.() },
    recover: () => { failListing = false },
    holdUpload: () => { uploadHeld = true },
    finishUpload: () => { uploadHeld = false; releaseUpload?.() },
    enableBulk: () => { bulkFixture = true },
    enableBrowse: () => { browseFixture = true },
  }
}

test('penelusuran folder mengurutkan, memfilter, dan memilih hanya hasil yang terlihat', async ({ page }) => {
  const fixture = await backend(page, 'Ayu')
  fixture.enableBrowse()
  await page.goto('./files')
  const entries = page.locator('.file-entry .file-name')
  await page.getByLabel('Jenis item').selectOption('image')
  await expect(entries).toHaveText(['Foto 2.png', 'Foto 10.png'])
  await page.getByLabel('Urutkan').selectOption('size-desc')
  await expect(entries).toHaveText(['Foto 10.png', 'Foto 2.png'])
  await page.getByRole('checkbox', { name: 'Hanya favorit' }).check()
  await expect(entries).toHaveText(['Foto 2.png'])
  await page.getByRole('button', { name: 'Pilih hasil' }).click()
  await expect(page.getByRole('checkbox', { name: 'Pilih Foto 2.png' })).toBeChecked()
  await page.getByRole('checkbox', { name: 'Hanya favorit' }).uncheck()
  await expect(page.getByRole('checkbox', { name: 'Pilih Foto 10.png' })).not.toBeChecked()
  const requests = fixture.requests.filter((path) => path === '/files').length
  await page.getByRole('searchbox', { name: 'Cari di folder ini' }).fill('tidak ada')
  await expect(page.getByText('Tidak ada item yang cocok dengan pencarian atau filter.')).toBeVisible()
  expect(fixture.requests.filter((path) => path === '/files')).toHaveLength(requests)
})

test('salin pilihan melaporkan kegagalan parsial dan menawarkan simpan keduanya', async ({ page }) => {
  const fixture = await backend(page, 'Ayu')
  fixture.enableBulk()
  await page.goto('./files')
  await page.getByRole('checkbox', { name: 'Pilih Folder kerja' }).check()
  await page.getByRole('checkbox', { name: 'Pilih Catatan Ayu.txt' }).check()
  await page.getByRole('button', { name: 'Grid' }).click()
  await expect(page.getByRole('checkbox', { name: 'Pilih Catatan Ayu.txt' })).toBeChecked()
  await page.getByRole('group', { name: 'Tindakan pilihan' }).getByRole('button', { name: 'Salin', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Salin pilihan' })
  await dialog.getByRole('button', { name: 'Tujuan', exact: true }).click()
  await dialog.getByRole('button', { name: 'Salin pilihan' }).click()
  await expect(dialog.getByRole('alert')).toContainText('sudah dipakai')
  await dialog.getByRole('button', { name: 'Simpan keduanya' }).click()
  const results = dialog.getByRole('list', { name: 'Hasil per item' })
  await expect(results.getByRole('listitem')).toHaveCount(2)
  await expect(results).toContainText('Akun Anda tidak memiliki akses')
  await expect(results).toContainText('Berhasil ke /Tujuan/Catatan Ayu (2).txt')
  await dialog.getByRole('button', { name: 'Selesai' }).click()
  await expect(page.getByRole('checkbox', { name: 'Pilih Folder kerja' })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Pilih Catatan Ayu.txt' })).not.toBeChecked()
})

async function authorize(page: Page) {
  await page.getByRole('button', { name: 'Masuk dengan Nextcloud' }).click()
  await expect(page.getByRole('heading', { name: 'Setujui akses' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Buka Nextcloud' })).toHaveAttribute('target', '_blank')
  await expect(page.getByRole('heading', { name: 'Ruang file pribadi Anda.' })).toBeVisible()
}

test('login, progress, dashboard dan navigasi responsif dengan kontrak API', async ({ page }) => {
  const fixture = await backend(page)
  await page.goto('./files')
  await expect(page).toHaveURL(/\/nexora-cloud\/login$/)
  expect(fixture.requests).not.toContain('/files')
  await authorize(page)
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '25')
  await expect(page.getByText('Server tersedia')).toBeVisible()
  const mobile = page.viewportSize()!.width <= 700
  await expect(page.getByRole('navigation', { name: mobile ? 'Navigasi seluler' : 'Navigasi utama' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width)
})

test('pemulihan sesi, loading/error, folder, breadcrumb dan grid', async ({ page }) => {
  const fixture = await backend(page, 'Ayu')
  fixture.block()
  await page.goto('./files')
  await expect(page.getByRole('heading', { name: 'File Saya' })).toBeVisible()
  await expect(page.getByText('Memuat data Nextcloud…')).toBeVisible()
  fixture.fail()
  await expect(page.getByRole('alert')).toContainText('terlalu lama')
  fixture.recover()
  await page.getByRole('button', { name: 'Coba lagi' }).click()
  await page.getByRole('link', { name: /Folder kerja/ }).click()
  await expect(page.getByRole('navigation', { name: 'Lokasi folder' })).toContainText('Folder kerja')
  await expect(page.locator('.file-entry').getByText('Riset é.txt')).toBeVisible()
  await page.getByRole('button', { name: 'Grid' }).click()
  await expect(page.getByRole('button', { name: 'Grid' })).toHaveAttribute('aria-pressed', 'true')
})

test('tema gelap dan logout memisahkan data akun', async ({ page }) => {
  await backend(page, 'Ayu')
  await page.goto('./files')
  await expect(page.locator('.file-entry').getByText('Catatan Ayu.txt')).toBeVisible()
  await page.getByRole('link', { name: 'Pengaturan', exact: true }).click()
  await page.getByRole('button', { name: 'Gelap', exact: true }).click()
  await expect(page.locator('.app')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('button', { name: 'Keluar', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Masuk ke cloud' })).toBeVisible()
  await authorize(page)
  const mobile = page.viewportSize()!.width <= 700
  await page.getByRole('navigation', { name: mobile ? 'Navigasi seluler' : 'Navigasi utama' })
    .getByRole('link', { name: 'File Saya', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'File Saya', exact: true })).toBeVisible()
  await expect(page.locator('.file-entry').getByText('Catatan Bima.txt')).toBeVisible()
  await expect(page.locator('.file-entry').getByText('Catatan Ayu.txt')).toHaveCount(0)
})

test('antrean unggah menunggu konfirmasi dan menyegarkan daftar', async ({ page }) => {
  const fixture = await backend(page, 'Ayu')
  fixture.holdUpload()
  await page.goto('./files')
  await page.getByRole('button', { name: 'Pengelola unggahan' }).click()
  const dialog = page.getByRole('dialog', { name: 'Pengelola unggahan' })
  await expect(dialog.getByRole('button', { name: 'Unggah file', exact: true })).toBeEnabled()
  await expect(dialog.getByRole('button', { name: 'Unggah folder', exact: true })).toBeEnabled()
  await expect(dialog.getByRole('group', { name: 'Folder tujuan' })).toBeHidden()
  await dialog.getByRole('button', { name: 'Ubah tujuan' }).click()
  await expect(dialog.getByRole('group', { name: 'Folder tujuan' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Selesai' }).click()
  await expect(dialog.getByRole('group', { name: 'Folder tujuan' })).toBeHidden()
  const picker = dialog.getByLabel('Pilih file', { exact: true })
  await expect(picker).toBeEnabled()
  const upload = page.waitForRequest((request) => request.method() === 'PUT' && request.url().includes('/uploads/file'))
  await picker.setInputFiles([
    { name: 'Laporan é.txt', mimeType: 'text/plain', buffer: Buffer.from('uji') },
    { name: 'Kosong.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) },
  ])
  await upload
  await expect(dialog.getByLabel('Progres total unggahan')).not.toHaveAttribute('value', '100')
  fixture.finishUpload()
  await expect(dialog.getByText(/2 dari 2 tersimpan/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Tutup', exact: true }).click()
  await expect(page.locator('.file-entry').getByText('Laporan é.txt')).toBeVisible()
})

test('pohon folder dapat ditutup dan folder bertingkat dapat dibuka', async ({ page }) => {
  await backend(page, 'Ayu')
  const mobile = page.viewportSize()!.width <= 700
  if (mobile) await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('./files')
  const open = page.getByRole('button', { name: mobile ? 'Buka pohon folder' : 'Pohon folder', exact: true })
  const tree = page.getByRole('navigation', { name: 'Pohon folder' })
  await expect(tree).toBeHidden()
  await open.click()
  const branch = tree.getByRole('button', { name: 'Buka subfolder Folder kerja' })
  const nestedFolder = tree.getByRole('link', { name: 'Arsip proyek dengan nama yang panjang' })
  await expect(nestedFolder).toBeHidden()
  await branch.click()
  await expect(nestedFolder).toBeVisible()
  await tree.getByRole('button', { name: 'Tutup subfolder Folder kerja' }).click()
  await expect(nestedFolder).toBeHidden()
  await branch.click()
  await nestedFolder.click()
  await expect(page.getByRole('heading', { name: 'Arsip proyek dengan nama yang panjang' })).toBeVisible()
  if (mobile) await expect(tree).toBeHidden()
  else {
    await expect(nestedFolder).toHaveAttribute('aria-current', 'location')
    await open.click()
    await expect(tree).toBeHidden()
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
})

test('tombol tindakan membuka dialog dan rename mengirim operasi WebDAV yang dipetakan', async ({ page }) => {
  await backend(page, 'Ayu')
  await page.goto('./files')
  await page.getByRole('button', { name: 'Tindakan untuk Catatan Ayu.txt' }).click()
  const actions = page.getByRole('dialog', { name: 'Catatan Ayu.txt' })
  await expect(actions.getByRole('link', { name: 'Unduh' })).toHaveAttribute('href', /\/files\/download\?path=/)
  await actions.getByRole('button', { name: 'Ubah nama' }).click()
  const rename = page.getByRole('dialog', { name: 'Ubah nama' })
  await rename.getByRole('textbox', { name: 'Nama tujuan' }).fill('Catatan baru.txt')
  await rename.getByRole('button', { name: 'Ubah nama' }).click()
  await expect(page.getByText('Nama diperbarui.')).toBeVisible()
})
