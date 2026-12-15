import { createContext, useContext, useState, type ReactNode } from 'react'
import { Copy, Download, FolderInput, Pencil, Scissors, Star, Trash2 } from 'lucide-react'
import { API, ApiError, errorMessage, filePath, type FileListing, type FileNode } from './api'
import { useAccountQuery, useFileMutation } from './account'
import { FolderPicker, joinPath, parentPath, permitted, validName } from './FolderPicker'
import { Dialog } from './ui'
import { alternateName, versionedPath } from './fileOperations'

type Action = 'menu' | 'rename' | 'move' | 'copy' | 'delete' | 'favorite'
type Selection = { file: FileNode; action: Action }
type ClipboardAction = 'copy' | 'move'
type FileClipboard = { action: ClipboardAction; files: FileNode[] }
const Controls = createContext<{
  showActions: (file: FileNode) => void
  clipboard: FileClipboard | undefined
  stage: (action: ClipboardAction, files: FileNode[]) => void
  clearClipboard: () => void
  removeFromClipboard: (path: string) => void
} | null>(null)
export const useFileControls = () => useContext(Controls)

export function canStage(file: FileNode, action: ClipboardAction) {
  if (action === 'copy') return permitted(file, 'G') && !file.hide_download
  return permitted(file, 'V') && !file.is_mount_root
}

export function FileControls({ children, onDetails }: {
  children: ReactNode
  onDetails: (file: FileNode) => void
}) {
  const [selected, setSelected] = useState<Selection>()
  const [notice, setNotice] = useState('')
  const [clipboard, setClipboard] = useState<FileClipboard>()

  function stage(action: ClipboardAction, files: FileNode[]) {
    setClipboard({ action, files })
    setSelected(undefined)
    setNotice(`${files.length} item siap ditempel. Buka folder tujuan lalu pilih Tempel di sini.`)
  }

  function removeFromClipboard(path: string) {
    setClipboard((current) => {
      if (current?.action !== 'move') return current
      const files = current.files.filter((file) => file.path !== path)
      return files.length ? { ...current, files } : undefined
    })
  }

  return <Controls.Provider value={{
    showActions: (file) => setSelected({ file, action: 'menu' }),
    clipboard, stage, clearClipboard: () => setClipboard(undefined), removeFromClipboard,
  }}>
    {children}
    {notice && <div className="box operation-notice" role="status">{notice}
      <button className="button" onClick={() => setNotice('')}>Tutup</button></div>}
    {selected && <FileActionDialog key={selected.file.path + ':' + selected.action} selection={selected}
      onChange={(action) => setSelected({ file: selected.file, action })} onClose={() => setSelected(undefined)}
      onDetails={() => { setSelected(undefined); onDetails(selected.file) }}
      onStage={(action) => stage(action, [selected.file])}
      onComplete={(message) => { setSelected(undefined); setNotice(message) }} />}
  </Controls.Provider>
}

function FileActionDialog({ selection: { file, action }, onChange, onClose, onDetails, onComplete, onStage }: {
  selection: Selection
  onChange: (action: Action) => void
  onClose: () => void
  onDetails: () => void
  onStage: (action: ClipboardAction) => void
  onComplete: (message: string) => void
}) {
  const { mutate, invalidate } = useFileMutation()
  const [name, setName] = useState(file.name)
  const [folder, setFolder] = useState(parentPath(file.path))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [conflict, setConflict] = useState<{ name: string; base: string; ordinal: number }>()
  const picking = action === 'move' || action === 'copy'
  const location = useAccountQuery<FileListing>(filePath('/files', folder), picking)
  const target = joinPath(folder, name)
  const allowedDestination = action === 'rename' || (
    picking && !location.isError && permitted(location.data?.folder, file.is_folder ? 'K' : 'C')
  )
  const validTarget = validName(name) && target !== file.path && !target.startsWith(file.path + '/') && allowedDestination
  const canDownload = permitted(file, 'G') && !file.hide_download
  const favoriteLabel = file.favorite ? 'Hapus dari favorit' : 'Tambahkan ke favorit'

  async function commit(next: Action, alternative?: { base: string; ordinal: number }) {
    if (busy) return
    const candidate = alternative ? alternateName(alternative.base, file.is_folder, alternative.ordinal) : name
    setBusy(true)
    setError('')
    try {
      if (next === 'favorite') await mutate('/files/favorite', { path: file.path, favorite: !file.favorite })
      else if (next === 'delete') await mutate('/files/delete', versionedPath(file))
      else {
        if (!validTarget) return
        await mutate('/files/transfer', {
          ...versionedPath(file), destination: joinPath(folder, candidate), operation: next === 'copy' ? 'copy' : 'move',
        })
      }
      void invalidate()
      const messages = {
        menu: '', rename: 'Nama diperbarui.', move: 'Item dipindahkan.', copy: 'Salinan dibuat.',
        delete: 'Item dihapus.', favorite: file.favorite ? 'Item dikeluarkan dari favorit.' : 'Item ditambahkan ke favorit.',
      }
      onComplete(messages[next])
    } catch (problem) {
      if (problem instanceof ApiError && problem.code === 'destination_conflict') {
        setConflict({ name: candidate, base: alternative?.base ?? candidate, ordinal: (alternative?.ordinal ?? 1) + 1 })
      } else {
        setConflict(undefined)
        setError(errorMessage(problem))
        void invalidate()
      }
    } finally {
      setBusy(false)
    }
  }

  const title = { menu: file.name, rename: 'Ubah nama', move: 'Pindahkan', copy: 'Salin', delete: 'Hapus item', favorite: favoriteLabel }
  return <Dialog title={title[action]} onClose={() => { if (!busy) onClose() }}>
    {action === 'menu' && <div className="file-actions">
      <button className="button" disabled={busy} onClick={onDetails}>Detail</button>
      {canDownload && <a className="button" href={API + filePath('/files/download', file.path)}
        target="_blank" rel="noopener noreferrer"><Download size={18} />{file.is_folder ? 'Unduh ZIP' : 'Unduh'}</a>}
      {permitted(file, 'G') && <button className="button" disabled={busy} onClick={() => void commit('favorite')}><Star size={18} />{favoriteLabel}</button>}
      {permitted(file, 'N') && !file.is_mount_root && <button className="button" disabled={busy} onClick={() => onChange('rename')}><Pencil size={18} />Ubah nama</button>}
      {permitted(file, 'V') && !file.is_mount_root && <button className="button" disabled={busy} onClick={() => onChange('move')}><FolderInput size={18} />Pindahkan</button>}
      {canDownload && <button className="button" disabled={busy} onClick={() => onChange('copy')}><FolderInput size={18} />Salin</button>}
      {canStage(file, 'copy') && <button className="button" disabled={busy} onClick={() => onStage('copy')}><Copy size={18} />Salin untuk ditempel</button>}
      {canStage(file, 'move') && <button className="button" disabled={busy} onClick={() => onStage('move')}><Scissors size={18} />Potong</button>}
      {permitted(file, 'D') && !file.is_mount_root && <button className="button danger" disabled={busy} onClick={() => onChange('delete')}><Trash2 size={18} />Hapus {file.is_folder ? 'folder' : 'file'}</button>}
    </div>}
    {picking && <FolderPicker path={folder} onChange={(path) => { setFolder(path); setConflict(undefined); setError('') }}
      excluded={file.is_folder ? file.path : undefined} disabled={busy} />}
    {action === 'delete' && <p>Hapus {file.is_folder ? 'folder beserta isinya' : 'file'} <strong>{file.name}</strong> dari Nextcloud?</p>}
    {(picking || action === 'rename') && <>
      <label className="field-label">Nama tujuan
        <input value={name} disabled={busy} onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && validTarget && name !== conflict?.name) void commit(action)
          }} />
      </label>
      <p className="path-preview">Tujuan /{target}</p>
    </>}
    {conflict && <p className="feedback-error" role="alert">Nama “{conflict.name}” sudah dipakai. Gunakan nama lain atau simpan keduanya.</p>}
    {error && <p className="feedback-error" role="alert">{error}</p>}
    {action !== 'menu' && <div className="action-bar">
      <button className="button" disabled={busy} onClick={onClose}>{conflict ? 'Lewati' : 'Batal'}</button>
      {conflict && <button className="button" disabled={busy || !validTarget} onClick={() => void commit(action, conflict)}>
        Simpan keduanya
      </button>}
      <button className={action === 'delete' ? 'button danger' : 'button secondary'}
        disabled={busy || (action !== 'delete' && (!validTarget || name === conflict?.name))} onClick={() => void commit(action)}>
        {busy ? 'Memproses…' : conflict ? 'Gunakan nama ini' : title[action]}
      </button>
    </div>}
  </Dialog>
}
