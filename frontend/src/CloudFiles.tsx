import { ArrowRight, ChevronRight, ClipboardPaste, FileText, Folder, FolderPlus, Image, LayoutGrid, List, MoreVertical, RefreshCw, Search, Star, Trash2 } from 'lucide-react'
import { useMemo, useRef, useState, type DragEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAccountQuery, useFileMutation } from './account'
import { ApiError, errorMessage, filePath, type FileListing, type FileNode } from './api'
import { useAppearance } from './store'
import { canStage, useFileControls } from './FileControls'
import { joinPath, permitted, validName } from './FolderPicker'
import { Dialog } from './ui'
import { droppedSources } from './upload'
import { UploadButton, useUploads } from './UploadManager'
import { BulkFileActions, type BulkAction } from './BulkFileActions'
import { alternateName, canTransferInto } from './fileOperations'

const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })
const numberFormat = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })
const names = new Intl.Collator('id', { numeric: true, sensitivity: 'base' })
const sortOptions = {
  'name-asc': 'Nama A–Z', 'name-desc': 'Nama Z–A',
  'modified-desc': 'Terbaru diubah', 'modified-asc': 'Terlama diubah',
  'size-desc': 'Terbesar', 'size-asc': 'Terkecil',
}
type SortOrder = keyof typeof sortOptions

function orderFiles(first: FileNode, second: FileNode, order: SortOrder, foldersFirst: boolean) {
  if (foldersFirst && first.is_folder !== second.is_folder) return first.is_folder ? -1 : 1
  const direction = order.endsWith('-desc') ? -1 : 1
  const byName = names.compare(first.name, second.name) || first.path.localeCompare(second.path, 'id')
  if (order.startsWith('name')) return direction * byName
  const [left, right] = order.startsWith('size') ? [first.size, second.size] : [
    first.modified ? Date.parse(first.modified) : null, second.modified ? Date.parse(second.modified) : null,
  ]
  const hasLeft = left !== null && Number.isFinite(left)
  const hasRight = right !== null && Number.isFinite(right)
  if (hasLeft && hasRight && left !== right) return direction * (left - right)
  if (hasLeft !== hasRight) return hasLeft ? -1 : 1
  return byName
}

function matchesType(file: FileNode, type: string) {
  if (!type) return true
  if (type === 'folder') return file.is_folder
  if (file.is_folder) return false
  return type === 'file' || file.mime_type?.split(';', 1)[0] === type || file.mime_type?.startsWith(type + '/') === true
}

export function formatSize(bytes: number | null) {
  if (bytes === null) return 'Tidak tersedia'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  const unit = Math.min(bytes ? Math.floor(Math.log(bytes) / Math.log(1000)) : 0, units.length - 1)
  return `${numberFormat.format(bytes / 1000 ** unit)} ${units[unit]}`
}

export function formatDate(value: string | null) {
  const time = value ? Date.parse(value) : NaN
  return Number.isNaN(time) ? '—' : dateFormat.format(time)
}

export function RequestState({ error, retry }: { error?: unknown; retry?: () => void }) {
  return error
    ? <div className="feedback" role="alert">
      <p>{errorMessage(error)}</p>
      {retry && <button className="button" onClick={retry}>Coba lagi</button>}
    </div>
    : <p className="feedback" role="status">Memuat data Nextcloud…</p>
}

export function CloudFileList({ files, onPreview, view = 'list', selection, showLocation = false }: {
  files: FileNode[]
  onPreview: (file: FileNode) => void
  view?: 'list' | 'grid'
  showLocation?: boolean
  selection?: { paths: ReadonlyMap<string, FileNode>; full: boolean; toggle: (file: FileNode) => void }
}) {
  const showActions = useFileControls()?.showActions
  if (files.length === 0) return <p className="empty">Tidak ada item untuk ditampilkan.</p>

  return <ul className={`file-collection file-${view}`}>
    {files.map((file) => {
      const image = file.mime_type?.startsWith('image/')
      const Icon = file.is_folder ? Folder : image ? Image : FileText
      const content = <>
        <span className={`file-icon ${file.is_folder ? 'folder' : image ? 'image' : 'document'}`}><Icon size={20} aria-hidden="true" /></span>
        <span className="file-name">{file.name}{showLocation && <small className="file-location">/{file.path.split('/').slice(0, -1).join('/')}</small>}</span>
        <span className="file-date">{formatDate(file.modified)}</span>
        <span className="file-size">{file.is_folder ? 'Folder' : file.size === null ? '—' : formatSize(file.size)}</span>
        <span className="file-indicator">
          {file.favorite && <Star size={16} aria-label="Favorit" fill="var(--secondary)" />}
          <ArrowRight size={17} aria-hidden="true" />
        </span>
      </>
      return <li key={file.path} className="file-row" data-selected={selection?.paths.has(file.path) || undefined} onContextMenu={(event) => {
        if (!showActions) return
        event.preventDefault()
        showActions(file)
      }}>
        {selection && <label className="file-select">
          <input type="checkbox" aria-label={`Pilih ${file.name}`} checked={selection.paths.has(file.path)}
            disabled={selection.full && !selection.paths.has(file.path)} onChange={() => selection.toggle(file)} />
        </label>}
        {file.is_folder
        ? <Link className="file-entry" to={filePath('/files', file.path)}>{content}</Link>
        : <button className="file-entry" onClick={() => onPreview(file)}>{content}</button>}
        {showActions && <button className="icon-button file-menu-trigger" aria-label={'Tindakan untuk ' + file.name}
          aria-haspopup="dialog" onClick={() => showActions(file)}><MoreVertical size={19} /></button>}
      </li>
    })}
  </ul>
}

function Breadcrumbs({ path }: { path: string }) {
  const parts = path ? path.split('/') : []
  return <nav aria-label="Lokasi folder" className="breadcrumbs">
    <Link to="/files">File Saya</Link>
    {parts.map((part, index) => {
      const prefix = parts.slice(0, index + 1).join('/')
      return <span key={prefix}><ChevronRight size={15} aria-hidden="true" />
        {index === parts.length - 1 ? <span aria-current="page">{part}</span> : <Link to={filePath('/files', prefix)}>{part}</Link>}
      </span>
    })}
  </nav>
}

export function ViewSwitch() {
  const { view, setView } = useAppearance()
  return <div className="view-switch" role="group" aria-label="Tampilan file">
    <button className="icon-button" aria-label="Daftar" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={19} /></button>
    <button className="icon-button" aria-label="Grid" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><LayoutGrid size={19} /></button>
  </div>
}

function FolderFiles({ path, onPreview }: { path: string; onPreview: (file: FileNode) => void }) {
  const query = useAccountQuery<FileListing>(filePath('/files', path))
  const view = useAppearance((state) => state.view)
  const [filter, setFilter] = useState('')
  const [type, setType] = useState('')
  const [order, setOrder] = useState<SortOrder>('name-asc')
  const [foldersFirst, setFoldersFirst] = useState(true)
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [creating, setCreating] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [selection, setSelection] = useState(() => new Map<string, FileNode>())
  const [bulk, setBulk] = useState<{ action: BulkAction; files: FileNode[]; paste?: boolean }>()
  const dragDepth = useRef(0)
  const uploads = useUploads()
  const controls = useFileControls()
  const clipboard = controls?.clipboard
  const writable = !query.isError && permitted(query.data?.folder, 'C')
  const fileDrag = (event: DragEvent) => event.dataTransfer.types.includes('Files')
  const visibleFiles = useMemo(() => {
    const term = filter.trim().toLocaleLowerCase('id')
    return (query.data?.files ?? []).filter((file) => matchesType(file, type) &&
      (!onlyFavorites || file.favorite === true) && file.name.toLocaleLowerCase('id').includes(term))
      .sort((first, second) => orderFiles(first, second, order, foldersFirst))
  }, [filter, foldersFirst, onlyFavorites, order, query.data?.files, type])
  const selected = (query.data?.files ?? []).flatMap((file) => {
    const snapshot = selection.get(file.path)
    return snapshot ? [snapshot] : []
  })
  const selectionLimit = 50
  const full = selected.length >= selectionLimit
  const canSelectResults = !full && visibleFiles.some((file) => !selection.has(file.path))

  function selectResults() {
    setSelection(() => {
      const next = new Map(selected.map((file) => [file.path, file]))
      for (const file of visibleFiles) {
        if (next.size === selectionLimit) break
        if (!next.has(file.path)) next.set(file.path, file)
      }
      return next
    })
  }

  function toggle(file: FileNode) {
    setSelection((current) => {
      const next = new Map(selected.map((item) => [item.path, item]))
      if (current.has(file.path)) next.delete(file.path)
      else if (next.size < selectionLimit) next.set(file.path, file)
      return next
    })
  }

  function openBulk(action: BulkAction) {
    setBulk({ action, files: selected })
  }

  return <>
    <Breadcrumbs path={path} />
    <div className="section-heading page-heading">
      <h1>{path.split('/').at(-1) || 'File Saya'}</h1>
      <div className="file-toolbar">
        <button className="icon-button" aria-label="Muat ulang folder" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw size={18} /></button>
        <ViewSwitch />
      </div>
    </div>
    <div className="action-bar file-toolbar file-primary-actions">
      <UploadButton />
      {!query.isError && permitted(query.data?.folder, 'K') && <button className="button" onClick={() => setCreating(true)}>
        <FolderPlus size={18} /> Folder baru
      </button>}
      <Link className="button" to="/trash"><Trash2 size={18} /> Tempat sampah</Link>
    </div>
    {clipboard && <div className="box bulk-toolbar" role="group" aria-label="Item siap ditempel">
      <strong>{clipboard.files.length} item siap ditempel</strong>
      <button className="button secondary" disabled={query.isError || !canTransferInto(query.data?.folder, path, clipboard.files)}
        onClick={() => setBulk({ ...clipboard, paste: true })}><ClipboardPaste size={18} /> Tempel di sini</button>
      <button className="button" onClick={controls?.clearClipboard}>Kosongkan clipboard</button>
    </div>}
    {!query.isError && selected.length > 0 && <div className="box bulk-toolbar" role="group" aria-label="Tindakan pilihan">
      <strong role="status">{selected.length} dipilih{full ? ' (batas tercapai)' : ''}</strong>
      <button className="button" onClick={() => setSelection(new Map())}>Kosongkan pilihan</button>
      <button className="button" onClick={() => openBulk('move')}>Pindahkan</button>
      <button className="button" onClick={() => openBulk('copy')}>Salin</button>
      {controls && <>
        <button className="button" disabled={!selected.every((file) => canStage(file, 'copy'))}
          onClick={() => controls.stage('copy', selected)}>Salin untuk ditempel</button>
        <button className="button" disabled={!selected.every((file) => canStage(file, 'move'))}
          onClick={() => controls.stage('move', selected)}>Potong</button>
      </>}
      <button className="button danger" onClick={() => openBulk('delete')}>Hapus</button>
    </div>}
    <div className={'box file-box' + (dragging ? ' drop-active' : '')}
      onDragEnter={(event) => {
        if (!fileDrag(event)) return
        event.preventDefault()
        dragDepth.current += 1
        setDragging(writable)
      }}
      onDragLeave={(event) => {
        if (!fileDrag(event)) return
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (!dragDepth.current) setDragging(false)
      }}
      onDragOver={(event) => {
        if (!fileDrag(event)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = writable ? 'copy' : 'none'
      }}
      onDrop={(event) => {
        if (!fileDrag(event)) return
        event.preventDefault()
        dragDepth.current = 0
        setDragging(false)
        if (writable) void droppedSources(event.dataTransfer).then((files) => uploads.enqueue(path, files), uploads.onDropError)
      }}>
      {dragging && <p role="status" className="drop-hint">Lepas untuk mengunggah ke folder ini</p>}
      {query.isError || !query.data
        ? <RequestState error={query.error} retry={() => void query.refetch()} />
        : <>
          {query.data.files.length > 0 && <div className="file-browser-controls">
            <label className="search-field">
              <Search size={17} aria-hidden="true" />
              <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)}
                placeholder="Cari di folder ini" aria-label="Cari di folder ini" />
            </label>
            <div className="file-filters">
              <label>Jenis item<select value={type} onChange={(event) => setType(event.target.value)}>
                <option value="">Semua jenis</option><option value="folder">Folder</option><option value="file">File</option>
                <option value="image">Gambar</option><option value="audio">Audio</option><option value="video">Video</option>
                <option value="application/pdf">PDF</option><option value="text">Teks</option>
              </select></label>
              <label>Urutkan<select value={order} onChange={(event) => setOrder(event.target.value as SortOrder)}>
                {Object.entries(sortOptions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select></label>
              <label className="file-filter-toggle"><input type="checkbox" checked={foldersFirst}
                onChange={(event) => setFoldersFirst(event.target.checked)} /> Folder dulu</label>
              <label className="file-filter-toggle"><input type="checkbox" checked={onlyFavorites}
                onChange={(event) => setOnlyFavorites(event.target.checked)} /> Hanya favorit</label>
            </div>
            <div className="file-result-actions">
              <span role="status">{visibleFiles.length} dari {query.data.files.length} item</span>
              {visibleFiles.length > 0 && <button type="button" className="button" disabled={!canSelectResults}
                onClick={selectResults}>Pilih hasil</button>}
            </div>
          </div>}
          {query.data.files.length > 0 && visibleFiles.length === 0
            ? <p className="empty">Tidak ada item yang cocok dengan pencarian atau filter.</p>
            : <CloudFileList view={view} onPreview={onPreview} selection={{ paths: selection, full, toggle }} files={visibleFiles} />}
        </>}
    </div>
    {creating && <NewFolder path={path} onClose={() => setCreating(false)} />}
    {bulk && <BulkFileActions {...bulk} path={path} onClose={() => setBulk(undefined)} onSuccess={(done) => {
      if (bulk.paste) controls?.removeFromClipboard(done)
      setSelection((current) => {
        const next = new Map(current)
        next.delete(done)
        return next
      })
    }} />}
  </>
}

function NewFolder({ path, onClose }: { path: string; onClose: () => void }) {
  const { mutate, invalidate } = useFileMutation()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<{ base: string; attempted: string; ordinal: number }>()

  async function create(candidate: string, base = candidate, ordinal = 1) {
    if (busy || !validName(candidate)) return
    setBusy(true)
    setError('')
    try {
      await mutate('/files/mkdir', { path: joinPath(path, candidate) })
      void invalidate()
      onClose()
    } catch (problem) {
      if (problem instanceof ApiError && problem.code === 'file_conflict') {
        setConflict({ base, attempted: candidate, ordinal: ordinal + 1 })
      } else {
        setConflict(undefined)
        setError(errorMessage(problem))
      }
    } finally {
      setBusy(false)
    }
  }

  return <Dialog title="Folder baru" onClose={() => { if (!busy) onClose() }}>
    <form onSubmit={(event) => { event.preventDefault(); void create(name) }}>
      <label className="field-label">Nama folder
        <input value={name} disabled={busy} autoFocus onChange={(event) => setName(event.target.value)} />
      </label>
      {error && <p className="feedback-error" role="alert">{error}</p>}
      {conflict && <p className="feedback-error" role="alert">Nama “{conflict.attempted}” sudah dipakai di folder ini.</p>}
      <div className="action-bar">
        {conflict && <>
          <button type="button" className="button" disabled={busy} onClick={onClose}>Lewati</button>
          <button type="button" className="button" disabled={busy} onClick={() =>
            void create(alternateName(conflict.base, true, conflict.ordinal), conflict.base, conflict.ordinal)
          }>Simpan keduanya</button>
        </>}
        <button className="button secondary" disabled={busy || !validName(name) || name === conflict?.attempted}>
          {busy ? 'Membuat…' : conflict ? 'Gunakan nama ini' : 'Buat folder'}
        </button>
      </div>
    </form>
  </Dialog>
}

export function CloudFiles({ onPreview }: { onPreview: (file: FileNode) => void }) {
  const [params] = useSearchParams()
  const path = params.get('path') ?? ''
  return <FolderFiles key={path} path={path} onPreview={onPreview} />
}

export function Favorites({ onPreview }: { onPreview: (file: FileNode) => void }) {
  const query = useAccountQuery<FileNode[]>('/favorites')
  const view = useAppearance((state) => state.view)
  return <>
    <div className="section-heading page-heading"><h1>Favorit</h1><ViewSwitch /></div>
    <div className="box file-box">
      {query.isError || !query.data
        ? <RequestState error={query.error} retry={() => void query.refetch()} />
        : <CloudFileList files={query.data} onPreview={onPreview} view={view} />}
    </div>
  </>
}
