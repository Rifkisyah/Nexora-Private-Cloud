import { CloudUpload, FileUp, Folder, FolderUp } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { useAccount, useAccountQuery, useFileMutation } from './account'
import { api, ApiError, errorMessage, filePath, type FileListing, type FileNode, type UploadLimits } from './api'
import { FolderPicker, joinPath, parentPath, permitted, validName } from './FolderPicker'
import { Dialog } from './ui'
import { type UploadSource, uploadFile } from './upload'

type Status = 'queued' | 'sending' | 'confirming' | 'conflict' | 'complete' | 'failed' | 'cancelled' | 'skipped'
type Job = UploadSource & {
  id: string
  original: string
  initialPath: string
  preparedFolders: Set<string>
  status: Status
  loaded: number
  rate: number
  duplicate: number
  existing?: FileNode
  etag?: string
  error?: string
}
const statusLabels: Record<Status, string> = {
  queued: 'Menunggu giliran', sending: 'Sedang diunggah', confirming: 'Sedang disimpan',
  conflict: 'Nama sudah dipakai', complete: 'Tersimpan', failed: 'Gagal', cancelled: 'Dibatalkan', skipped: 'Dilewati',
}
const terminal = (job: Job) => ['complete', 'failed', 'cancelled', 'skipped'].includes(job.status)
const UploadContext = createContext<{
  open: () => void
  enqueue: (folder: string, files: UploadSource[]) => void
  onDropError: () => void
} | null>(null)
export const useUploads = () => useContext(UploadContext)!

function suffix(path: string, index: number) {
  const name = path.split('/').at(-1)!
  const dot = name.lastIndexOf('.')
  const extension = dot > 0 && name.length - dot < 24 ? name.slice(dot) : ''
  let stem = extension ? name.slice(0, dot) : name
  const ending = ' (' + index + ')' + extension
  const encoder = new TextEncoder()
  while (encoder.encode(stem + ending).length > 255) stem = Array.from(stem).slice(0, -1).join('')
  return joinPath(parentPath(path), stem + ending)
}

function formatBytes(bytes: number) {
  const unit = bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : 1
  return (bytes / 1024 ** unit).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' ' + ['', 'KiB', 'MiB', 'GiB'][unit]
}

export function UploadManager({ children }: { children: ReactNode }) {
  const { account, onUnauthorized } = useAccount()
  const { mutate, invalidate } = useFileMutation()
  const [jobs, setJobs] = useState<Job[]>([])
  const [visible, setVisible] = useState(false)
  const [folder, setFolder] = useState('')
  const [choosingDestination, setChoosingDestination] = useState(false)
  const [notice, setNotice] = useState('')
  const location = useLocation()
  const limits = useAccountQuery<UploadLimits>('/uploads/limits', visible || jobs.some((job) => !terminal(job)))
  const destination = useAccountQuery<FileListing>(filePath('/files', folder), visible)
  const active = useRef<{ id: string; controller: AbortController } | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const update = useCallback((id: string, patch: Partial<Job>) => setJobs((items) =>
    items.map((item) => item.id === id ? { ...item, ...patch } : item)), [])

  useEffect(() => () => active.current?.controller.abort(), [])

  useEffect(() => {
    const job = jobs.find(({ status }) => status === 'queued')
    const config = limits.data
    if (!job || !config || limits.isError || active.current) return
    const controller = new AbortController()
    active.current = { id: job.id, controller }
    update(job.id, { status: 'sending', loaded: 0, rate: 0, error: undefined })

    async function transfer(item: Job, settings: UploadLimits) {
      let outcome: Partial<Job>
      const { signal } = controller
      try {
        const parts = item.path.split('/')
        if (item.path.length > 2048 || parts.some((part) => !validName(part))) throw new ApiError(400, 'invalid_file_path')
        if (item.file) {
          if (item.file.size > settings.max_bytes) throw new ApiError(413, 'upload_too_large')
          if (item.file.size >= settings.threshold_bytes && !settings.chunking) throw new ApiError(501, 'chunking_unavailable')
        }
        const relative = item.original.split('/')
        const base = parts.length - relative.length
        const last = item.file ? parts.length - 1 : parts.length
        for (let i = base + 1; i <= last; i += 1) {
          const path = parts.slice(0, i).join('/')
          if (item.preparedFolders.has(path)) continue
          await mutate('/files/mkdir', { path, ensure: true }, signal)
          item.preparedFolders.add(path)
        }
        signal.throwIfAborted()
        if (item.file) {
          await uploadFile(item.file, item.path, account.csrf_token, signal, ({ loaded, rate, confirming }) =>
            update(item.id, { loaded, rate, status: confirming ? 'confirming' : 'sending' }), item.etag)
        }
        outcome = { status: 'complete', loaded: item.file?.size ?? 0 }
      } catch (error) {
        if (signal.aborted) outcome = { status: 'cancelled', loaded: 0 }
        else if (error instanceof ApiError && error.status === 412 && item.file) {
          const existing = await api<FileNode>(filePath('/files/metadata', item.path), { signal }).catch((problem: unknown) => {
            if (problem instanceof ApiError && problem.status === 401) onUnauthorized(account.cache_scope)
            return undefined
          })
          outcome = { status: signal.aborted ? 'cancelled' : 'conflict', existing, loaded: 0 }
        } else {
          if (error instanceof ApiError && error.status === 401) onUnauthorized(account.cache_scope)
          outcome = { status: 'failed', error: errorMessage(error), loaded: 0 }
        }
      }
      active.current = null
      update(item.id, { ...outcome, rate: 0 })
      if (!signal.aborted) void invalidate()
      if (outcome.status === 'complete') setNotice('Tersimpan di Nextcloud · ' + item.path)
    }

    void transfer(job, config)
  }, [account.cache_scope, account.csrf_token, invalidate, jobs, limits.data, limits.isError, mutate, onUnauthorized, update])

  function open() {
    if (!visible) {
      setFolder(location.pathname === '/files' ? (new URLSearchParams(location.search).get('path') ?? '') : '')
      setChoosingDestination(false)
    }
    setVisible(true)
  }

  function enqueue(path: string, sources: UploadSource[]) {
    if (!sources.length) return
    const preparedFolders = new Set<string>()
    setFolder(path)
    setChoosingDestination(false)
    setJobs((items) => [...items, ...sources.map((source): Job => ({
      id: crypto.randomUUID(), path: joinPath(path, source.path), initialPath: joinPath(path, source.path),
      original: source.path, file: source.file, preparedFolders,
      status: 'queued', loaded: 0, rate: 0, duplicate: 1,
    }))])
    setVisible(true)
  }

  const activeJob = jobs.find((job) => job.status === 'sending' || job.status === 'confirming')
  const transferred = jobs.filter((job) => !['skipped', 'cancelled'].includes(job.status))
  const total = transferred.reduce((sum, job) => sum + (job.file?.size ?? 0), 0)
  const received = transferred.reduce((sum, job) => sum + job.loaded, 0)
  const completed = jobs.filter((job) => job.status === 'complete').length
  const allConfirmed = transferred.length > 0 && transferred.every((job) => job.status === 'complete')
  const percent = allConfirmed ? 100 : total ? Math.min(99, Math.floor(received / total * 100)) : 0
  const remaining = activeJob?.file && activeJob.rate > 0
    ? Math.ceil(Math.max(0, activeJob.file.size - activeJob.loaded) / activeJob.rate) : null
  const canUploadFiles = permitted(destination.data?.folder, 'C')
  const canCreateFolders = permitted(destination.data?.folder, 'K')
  const supportsFolderPicker = 'webkitdirectory' in HTMLInputElement.prototype
  const disableFiles = !limits.data || limits.isError || destination.isError || !canUploadFiles
  const disableFolders = disableFiles || !canCreateFolders || !supportsFolderPicker
  const maxBytes = limits.data && (limits.data.chunking ? limits.data.max_bytes
    : Math.min(limits.data.max_bytes, limits.data.threshold_bytes - 1))
  const choose = (files: FileList | null) => enqueue(folder, Array.from(files ?? [], (file) => ({
    path: file.webkitRelativePath || file.name, file,
  })))

  return <UploadContext.Provider value={{ open, enqueue, onDropError: () => setNotice('Folder yang dijatuhkan tidak dapat dibaca oleh browser.') }}>
    {children}
    {notice && <div className="box upload-notice" role="status">{notice}
      <button className="button" onClick={() => setNotice('')}>Tutup</button>
    </div>}
    {visible && <Dialog title="Pengelola unggahan" onClose={() => setVisible(false)}>
      <div className="upload-destination">
        <Folder size={20} aria-hidden="true" />
        <div><small>Simpan ke</small><strong>{folder ? `File Saya / ${folder.split('/').join(' / ')}` : 'File Saya'}</strong></div>
        <button type="button" className="button" aria-expanded={choosingDestination} aria-controls="upload-destination-picker"
          onClick={() => setChoosingDestination(!choosingDestination)}>
          {choosingDestination ? 'Selesai' : 'Ubah tujuan'}
        </button>
      </div>
      <div id="upload-destination-picker" hidden={!choosingDestination}>
        {choosingDestination && <FolderPicker path={folder} onChange={setFolder} />}
      </div>
      {!choosingDestination && destination.isError && <p role="alert">{errorMessage(destination.error)}
        {' '}<button className="button" onClick={() => void destination.refetch()}>Muat ulang tujuan</button></p>}
      {limits.isError && <p role="alert">{errorMessage(limits.error)}
        {' '}<button className="button" onClick={() => void limits.refetch()}>Muat ulang batas unggahan</button></p>}
      {(destination.isPending || limits.isPending) && <p className="upload-help" role="status">Memeriksa tujuan dan batas unggahan…</p>}
      {!destination.isError && destination.data && !canUploadFiles && <p className="upload-help" role="status">
        Anda tidak punya izin mengunggah ke lokasi ini. Pilih tujuan lain.
      </p>}
      <div className="upload-pickers" role="group" aria-label="Jenis unggahan">
        <button className="button upload-choice" type="button" disabled={disableFiles}
          aria-labelledby="upload-files-title" aria-describedby="upload-files-description" onClick={() => fileInput.current?.click()}>
          <span className="upload-choice-icon file-icon document"><FileUp size={22} aria-hidden="true" /></span>
          <strong id="upload-files-title">Unggah file</strong>
          <span id="upload-files-description">Pilih satu atau beberapa file, termasuk foto dan video.</span>
        </button>
        <button className="button upload-choice" type="button" disabled={disableFolders}
          aria-labelledby="upload-folder-title" aria-describedby="upload-folder-description" onClick={() => folderInput.current?.click()}>
          <span className="upload-choice-icon file-icon folder"><FolderUp size={22} aria-hidden="true" /></span>
          <strong id="upload-folder-title">Unggah folder</strong>
          <span id="upload-folder-description">{!supportsFolderPicker ? 'Pemilih folder tidak tersedia di browser ini.'
            : canUploadFiles && !canCreateFolders ? 'Lokasi ini hanya mengizinkan unggah file.'
            : 'Pilih satu folder. Susunan subfoldernya ikut disimpan.'}</span>
        </button>
        <input hidden ref={fileInput} aria-label="Pilih file" type="file" multiple disabled={disableFiles}
          onChange={(event) => { choose(event.target.files); event.target.value = '' }} />
        {supportsFolderPicker && <input hidden ref={folderInput} aria-label="Pilih folder" type="file" multiple
          {...{ webkitdirectory: '' }} disabled={disableFolders} onChange={(event) => { choose(event.target.files); event.target.value = '' }} />}
      </div>
      {maxBytes && <p className="upload-help">Unggahan dimulai setelah Anda memilih. Maksimal {formatBytes(maxBytes)} per file.</p>}
      {jobs.length > 0 && <>
        <div className="upload-summary">
          <strong>Progres unggahan</strong>
          <progress aria-label="Progres total unggahan" max={100} value={percent} />
          <p role="status">{completed} dari {jobs.length} tersimpan · {percent}%
            {activeJob && activeJob.rate > 0 && <> · {formatBytes(activeJob.rate)}/s</>}
            {!!remaining && <> · Sekitar {remaining} detik untuk transfer file aktif</>}
          </p>
        </div>
        <ul className="upload-queue">
          {jobs.map((job) => <li key={job.id}>
            <strong>{job.path}</strong><span>{statusLabels[job.status]}{job.error && ' · ' + job.error}</span>
            {job.file && <progress aria-label={'Progres ' + job.path} max={100}
              value={job.status === 'complete' ? 100 : Math.min(99, job.file.size ? 100 * job.loaded / job.file.size : 0)} />}
            <div className="action-bar">
              {(job.status === 'sending' || job.status === 'queued') && <button className="button" onClick={() => {
                if (active.current?.id === job.id) active.current.controller.abort()
                else update(job.id, { status: 'cancelled' })
              }}>Batalkan</button>}
              {(job.status === 'failed' || job.status === 'cancelled') && <button className="button" onClick={() => {
                job.preparedFolders.clear()
                update(job.id, { status: 'queued', etag: undefined })
              }}>Coba lagi</button>}
              {job.status === 'conflict' && <>
                <button className="button" onClick={() => update(job.id, { status: 'skipped' })}>Lewati</button>
                <button className="button" onClick={() => {
                  const renamed = suffix(job.initialPath, job.duplicate + 1)
                  update(job.id, { path: renamed, status: 'queued', duplicate: job.duplicate + 1, etag: undefined })
                }}>Simpan keduanya</button>
                {!!job.existing?.etag && !job.existing.is_folder && permitted(job.existing, 'W') &&
                  (job.file?.size ?? 0) < (limits.data?.threshold_bytes ?? 0) &&
                  <button className="button danger" onClick={() => update(job.id, { status: 'queued', etag: job.existing?.etag ?? undefined })}>Ganti file</button>}
              </>}
            </div>
          </li>)}
        </ul>
        {jobs.some(terminal) && <button className="button" onClick={() => setJobs((items) => items.filter((job) => !terminal(job)))}>
          Bersihkan riwayat antrean
        </button>}
      </>}
    </Dialog>}
  </UploadContext.Provider>
}

export function UploadButton({ compact = false }: { compact?: boolean }) {
  const { open } = useUploads()
  return <button className={compact ? 'button' : 'button secondary'} aria-label={compact ? 'Unggah' : 'Pengelola unggahan'} onClick={open}>
    <CloudUpload size={18} aria-hidden="true" /> Unggah
  </button>
}
