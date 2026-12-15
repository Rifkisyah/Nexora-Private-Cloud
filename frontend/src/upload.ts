import { API, ApiError, apiError, filePath } from './api'

export type UploadSource = { path: string; file?: File }
type TransferProgress = { loaded: number; rate: number; confirming: boolean }

export function uploadFile(
  file: File, path: string, csrf: string, signal: AbortSignal,
  onProgress: (value: TransferProgress) => void, etag?: string,
) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest()
    const started = performance.now()
    const abort = () => request.abort()
    const finish = (error?: unknown) => {
      signal.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve()
    }
    if (signal.aborted) {
      finish(new DOMException('Upload cancelled', 'AbortError'))
      return
    }
    request.open('PUT', API + filePath('/uploads/file', path))
    request.timeout = 3_660_000
    request.responseType = 'json'
    request.setRequestHeader('Content-Type', 'application/octet-stream')
    request.setRequestHeader('X-CSRF-Token', csrf)
    if (etag) request.setRequestHeader('If-Match', etag)
    request.upload.onprogress = ({ loaded }) => {
      onProgress({ loaded, rate: loaded * 1000 / Math.max(1, performance.now() - started), confirming: loaded >= file.size })
    }
    request.upload.onload = () => onProgress({ loaded: file.size, rate: 0, confirming: true })
    request.onload = () => finish(request.status === 200 && request.response?.ok === true
      ? undefined : apiError(request.status, request.response?.error?.code))
    request.onerror = () => finish(new ApiError(0, 'upload_network'))
    request.ontimeout = () => finish(new ApiError(504, 'upstream_timeout'))
    request.onabort = () => finish(new DOMException('Upload cancelled', 'AbortError'))
    signal.addEventListener('abort', abort, { once: true })
    request.send(file)
  })
}

type Entry = {
  name: string
  isFile: boolean
  isDirectory: boolean
}
type FileEntry = Entry & { file: (success: (file: File) => void, failure: (error: DOMException) => void) => void }
type DirectoryEntry = Entry & { createReader: () => {
  readEntries: (success: (entries: Entry[]) => void, failure: (error: DOMException) => void) => void
} }

async function entriesUnder(entry: Entry, prefix = ''): Promise<UploadSource[]> {
  const path = prefix + entry.name
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileEntry).file(resolve, reject))
    return [{ path, file }]
  }
  if (!entry.isDirectory) return []
  const reader = (entry as DirectoryEntry).createReader()
  const files: UploadSource[] = []
  while (true) {
    const entries = await new Promise<Entry[]>((resolve, reject) => reader.readEntries(resolve, reject))
    if (!entries.length) break
    for (const child of entries) files.push(...await entriesUnder(child, path + '/'))
  }
  return files.length ? files : [{ path }]
}

export function droppedSources(transfer: DataTransfer): Promise<UploadSource[]> {
  // Capture the handles while the browser still exposes the drop payload.
  const files = Array.from(transfer.files)
  const items = Array.from(transfer.items).filter((item) => item.kind === 'file')
  if (!items.length) return Promise.resolve(files.map((file) => ({ path: file.name, file })))
  return Promise.all(items.map((item) => {
    const entry = item.webkitGetAsEntry?.()
    if (entry) return entriesUnder(entry)
    const file = item.getAsFile()
    return file ? [{ path: file.name, file }] : []
  })).then((groups) => groups.flat())
}
