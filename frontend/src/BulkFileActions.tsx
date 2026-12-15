import { useEffect, useRef, useState } from 'react'
import { ApiError, errorMessage, filePath, type FileListing, type FileNode } from './api'
import { useAccountQuery, useFileMutation } from './account'
import { FolderPicker, joinPath, validName } from './FolderPicker'
import { alternateName, canTransferInto, versionedPath } from './fileOperations'
import { Dialog } from './ui'

export type BulkAction = 'move' | 'copy' | 'delete'
type Result = { file: FileNode; detail: string; ok: boolean }
type Conflict = { file: FileNode; attempted: string; ordinal: number }
const titles = { move: 'Pindahkan pilihan', copy: 'Salin pilihan', delete: 'Hapus pilihan' }

export function BulkFileActions({ action, files, path, paste, onClose, onSuccess }: {
  action: BulkAction
  files: FileNode[]
  path: string
  paste?: boolean
  onClose: () => void
  onSuccess: (path: string) => void
}) {
  const [folder, setFolder] = useState(path)
  const [results, setResults] = useState<Result[]>([])
  const [conflict, setConflict] = useState<Conflict>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [started, setStarted] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const { mutate, invalidate } = useFileMutation()
  const location = useAccountQuery<FileListing>(filePath('/files', folder), action !== 'delete' && !started)

  useEffect(() => () => controller.current?.abort(), [])

  function record(file: FileNode, detail: string, ok = false) {
    setResults((current) => [...current, { file, detail, ok }])
    if (ok) onSuccess(file.path)
  }

  async function run(from: number, resolution?: { name?: string; ordinal: number }) {
    if (controller.current) return
    const request = new AbortController()
    controller.current = request
    setStarted(true)
    setBusy(true)
    setConflict(undefined)
    try {
      for (const [offset, file] of files.slice(from).entries()) {
        if (request.signal.aborted) break
        const retry = offset === 0 ? resolution : undefined
        if (retry && retry.name === undefined) {
          record(file, 'Dilewati.')
          continue
        }
        const attempted = retry?.name ?? file.name
        const destination = joinPath(folder, attempted)
        try {
          if (action === 'delete') await mutate('/files/delete', versionedPath(file), request.signal)
          else await mutate('/files/transfer', { ...versionedPath(file), destination, operation: action }, request.signal)
          if (request.signal.aborted) break
          record(file, action === 'delete' ? 'Dihapus.' : `Berhasil ke /${destination}`, true)
        } catch (problem) {
          if (request.signal.aborted) break
          if (problem instanceof ApiError && problem.code === 'destination_conflict') {
            setConflict({ file, attempted, ordinal: (retry?.ordinal ?? 1) + 1 })
            setName(attempted)
            return
          }
          record(file, errorMessage(problem))
          if (problem instanceof ApiError && (problem.status === 401 || problem.status === 429)) {
            for (const pending of files.slice(from + offset + 1)) record(pending, 'Belum dijalankan.')
            break
          }
        }
      }
    } finally {
      void invalidate()
      controller.current = null
      if (!request.signal.aborted) setBusy(false)
    }
  }

  const validFolder = !location.isError && canTransferInto(location.data?.folder, folder, files)
  const title = paste ? 'Tempel item' : titles[action]

  function stopRemaining() {
    for (const pending of files.slice(results.length)) record(pending, 'Belum dijalankan.')
    setConflict(undefined)
  }

  return <Dialog title={title} onClose={() => {
    if (busy) return
    if (conflict) stopRemaining()
    else onClose()
  }}>
    {!started && <>
      <p>{files.length} item dipilih.</p>
      {action === 'delete'
        ? <p>Hapus item terpilih dari Nextcloud? Folder yang dipilih akan dihapus beserta isinya.</p>
        : paste ? <p className="path-preview">Tujuan /{folder}</p> : <FolderPicker path={folder} onChange={setFolder} />}
      <div className="action-bar">
        <button className="button" onClick={onClose}>Batal</button>
        <button className={action === 'delete' ? 'button danger' : 'button secondary'}
          disabled={action !== 'delete' && !validFolder} onClick={() => void run(0)}>{title}</button>
      </div>
    </>}
    {started && <p role="status">Hasil {results.length} dari {files.length} item{busy ? '…' : '.'}</p>}
    {results.length > 0 && <ul className="bulk-results" aria-label="Hasil per item">
      {results.map(({ file, detail, ok }) => <li key={file.path}><strong>{file.name}</strong>
        <span className={ok ? '' : 'bulk-result-attention'}>{detail}</span></li>)}
    </ul>}
    {conflict && <>
      <p className="feedback-error" role="alert">Nama “{conflict.attempted}” sudah dipakai di folder tujuan.</p>
      <label className="field-label">Nama tujuan baru<input value={name} onChange={(event) => setName(event.target.value)} /></label>
      <div className="action-bar">
        <button className="button" onClick={() => void run(results.length, { ordinal: 1 })}>Lewati</button>
        <button className="button" onClick={() => void run(results.length, {
          name: alternateName(conflict.file.name, conflict.file.is_folder, conflict.ordinal), ordinal: conflict.ordinal,
        })}>Simpan keduanya</button>
        <button className="button secondary" disabled={!validName(name) || name === conflict.attempted}
          onClick={() => void run(results.length, { name, ordinal: 1 })}>Gunakan nama ini</button>
        <button className="button" onClick={stopRemaining}>Hentikan sisa tindakan</button>
      </div>
    </>}
    {started && !busy && !conflict && <div className="action-bar"><button className="button" onClick={onClose}>Selesai</button></div>}
  </Dialog>
}
