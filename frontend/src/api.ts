export const API = `${import.meta.env.BASE_URL}api/v1`

export type Account = {
  user: { id: string; display_name: string; email: string | null; enabled: boolean | null; is_admin?: boolean }
  csrf_token: string
  cache_scope: string
}

export type LoginStart = { login_url: string; csrf_token: string; expires_in: number; poll_after: number }
export type LoginPoll = { state: 'pending' | 'expired' | 'cancelled' | 'authorized'; session: Account | null }
export type ServerStatus = { available: boolean; version: string | null }
export type FileNode = {
  id: string | null
  path: string
  name: string
  is_folder: boolean
  size: number | null
  mime_type: string | null
  modified: string | null
  etag: string | null
  permissions: string | null
  favorite: boolean | null
  owner: string | null
  has_preview: boolean | null
  shared: boolean | null
  hide_download?: boolean | null
  is_mount_root?: boolean | null
}
export type FileListing = { path: string; files: FileNode[]; folder?: FileNode | null }
export type UploadLimits = { max_bytes: number; threshold_bytes: number; chunking: boolean }
export type Quota = {
  state: 'limited' | 'unlimited' | 'uncomputed' | 'unknown'
  used: number | null
  available: number | null
  total: number | null
  percentage: number | null
}
export type DashboardData = { quota: Quota; root_count: number; root_favorites: FileNode[]; recent: FileNode[] }
export type TrashItem = { id: string; name: string; original_location: string | null; deleted: string | null; is_folder: boolean }
export type FileVersion = { id: string; modified: string; size: number | null; label: string | null }
export type Share = {
  id: number; kind: number; path: string; recipient: string | null; owner: string | null
  link: string | null; writable: boolean; manageable: boolean
}

export class ApiError extends Error {
  constructor(public status: number, public code: string) {
    super(code)
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'admin_required': return 'Hanya administrator Nextcloud yang dapat mengelola akun.'
      case 'admin_confirmation_failed': return 'Nextcloud menolak konfirmasi. Periksa kata sandi admin atau selesaikan tindakan di panel Nextcloud.'
      case 'self_account_protected': return 'Akun admin yang sedang dipakai tidak dapat dinonaktifkan, dihapus, atau dicabut peran adminnya dari panel ini.'
      case 'account_rejected': return 'Nextcloud menolak perubahan akun. Periksa ID, email, grup, kuota, dan kebijakan kata sandi.'
      case 'account_not_found': return 'Akun tidak ditemukan di Nextcloud.'
      case 'account_operation_unsupported': return 'Versi Nextcloud ini memerlukan panel pengguna Nextcloud untuk tindakan tersebut.'
      case 'favorites_unavailable': return 'Server belum mendukung daftar favorit.'
      case 'search_unavailable': return 'Pencarian lintas folder belum tersedia di server.'
      case 'invalid_search': return 'Masukkan kata pencarian yang valid.'
      case 'trashbin_unavailable': return 'Tempat sampah Nextcloud tidak tersedia untuk akun ini.'
      case 'versions_unavailable': return 'Riwayat versi tidak tersedia untuk file ini.'
      case 'preview_unavailable': return 'Format atau ukuran file ini tidak mendukung pratinjau.'
      case 'share_unavailable': return 'Fitur berbagi atau akses yang dipilih sudah tidak tersedia.'
      case 'share_rejected': return 'Nextcloud menolak perubahan berbagi. Periksa ID pengguna, kebijakan berbagi, dan kata sandi tautan.'
      case 'collaboration_unavailable': return 'Layanan atau ruang ini belum tersedia di Nextcloud.'
      case 'collaboration_rejected': return 'Nextcloud menolak permintaan ini. Periksa data dan izin akun Anda.'
      case 'file_not_found': return 'File atau folder tidak ditemukan.'
      case 'file_forbidden': return 'Akun Anda tidak memiliki akses ke file ini.'
      case 'invalid_destination': return 'Pilih tujuan di luar item yang sedang dipindahkan atau disalin.'
      case 'destination_unavailable': return 'Folder tujuan tidak tersedia. Periksa lokasi dan izinnya.'
      case 'destination_conflict': return 'Nama sudah dipakai di folder tujuan.'
      case 'folder_creation_unavailable': return 'Nextcloud menolak pembuatan folder di lokasi ini.'
      case 'source_changed': return 'Item sumber berubah di Nextcloud. Muat ulang folder dan pilih kembali item tersebut.'
      case 'file_conflict': return 'Nama sudah dipakai atau file berubah. Periksa tujuan lalu coba lagi.'
      case 'upload_too_large': return 'Ukuran file melampaui batas unggah.'
      case 'upload_network': return 'Koneksi terputus. Periksa isi folder sebelum mencoba lagi.'
      case 'storage_insufficient': return 'Ruang penyimpanan atau kuota tidak mencukupi.'
      case 'file_locked': return 'File sedang dikunci. Coba lagi setelah kunci dilepas.'
      case 'transfer_busy': return 'Gateway sedang menangani transfer lain. Coba lagi sebentar.'
      case 'chunking_unavailable': return 'Unggah bertahap tidak tersedia pada server ini.'
      case 'chunk_replace_unavailable': return 'Gunakan nama berbeda untuk mengganti tujuan unggahan file besar.'
      case 'folder_download_unavailable': return 'Server tidak menyediakan arsip ZIP untuk folder ini.'
      case 'session_invalid': return 'Sesi berakhir. Silakan masuk kembali.'
      case 'invalid_file_path':
      case 'not_a_folder': return 'Lokasi folder tidak valid.'
      case 'upstream_timeout': return 'Nextcloud terlalu lama merespons.'
      case 'rate_limited': return 'Terlalu banyak percobaan masuk. Coba lagi sebentar.'
      case 'file_rate_limited': return 'Batas tindakan file per menit tercapai. Coba lagi dalam satu menit.'
      case 'server_unavailable': return 'Nextcloud tidak tersedia. Coba lagi setelah terhubung.'
      case 'already_authenticated': return 'Sesi Anda sudah aktif. Muat ulang halaman.'
    }
  }
  return 'Permintaan tidak dapat diselesaikan. Silakan coba lagi.'
}

export async function api<T>(path: string, options: {
  csrf?: string; post?: boolean; signal?: AbortSignal; body?: object
} = {}): Promise<T> {
  const response = await fetch(API + path, {
    method: options.post ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: options.signal,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    headers: {
      Accept: 'application/json',
      ...(options.csrf ? { 'X-CSRF-Token': options.csrf } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || payload === null) throw apiError(response.status, payload?.error?.code)
  return payload as T
}

export function apiError(status: number, code?: string) {
  const fallback: Record<number, string> = {
    401: 'session_invalid', 413: 'upload_too_large', 423: 'file_locked', 429: 'transfer_busy',
    504: 'upstream_timeout', 507: 'storage_insufficient',
  }
  return new ApiError(status, code ?? fallback[status] ?? 'server_unavailable')
}

export async function currentUser(signal: AbortSignal) {
  try {
    return await api<Account>('/auth/me', { signal })
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null
    throw error
  }
}

export function filePath(endpoint: string, path: string) {
  return `${endpoint}?${new URLSearchParams({ path })}`
}
