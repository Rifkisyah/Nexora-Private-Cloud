import { ChevronDown, ChevronRight, Folder, FolderOpen, Folders } from 'lucide-react'
import { useId, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAccountQuery } from './account'
import { errorMessage, filePath, type FileListing } from './api'

type BranchState = {
  activePath: string | null
  isOpen: (path: string) => boolean
  toggle: (path: string) => void
  onNavigate?: () => void
}

function FolderBranches({ path, state }: { path: string; state: BranchState }) {
  const listing = useAccountQuery<FileListing>(filePath('/files', path))
  if (listing.isError) return <div className="folder-tree-status" role="alert">
    {errorMessage(listing.error)}
    <button type="button" className="text-link" onClick={() => void listing.refetch()}>Coba lagi</button>
  </div>
  if (!listing.data) return <p className="folder-tree-status" role="status">Memuat folder…</p>
  const folders = listing.data.files.filter((file) => file.is_folder)
  if (folders.length === 0) return <p className="folder-tree-status">Tidak ada subfolder.</p>

  return <ul className="folder-tree-list">
    {folders.map((folder) => {
      const expanded = state.isOpen(folder.path)
      const Chevron = expanded ? ChevronDown : ChevronRight
      const Icon = expanded ? FolderOpen : Folder
      return <li key={folder.path}>
        <div className="folder-tree-row">
          <button type="button" className="folder-tree-toggle" aria-label={`${expanded ? 'Tutup' : 'Buka'} subfolder ${folder.name}`}
            aria-expanded={expanded} onClick={() => state.toggle(folder.path)}><Chevron size={16} aria-hidden="true" /></button>
          <Link to={filePath('/files', folder.path)} title={folder.name}
            aria-current={state.activePath === folder.path ? 'location' : undefined} onClick={state.onNavigate}>
            <Icon size={16} aria-hidden="true" /><span>{folder.name}</span>
          </Link>
        </div>
        {expanded && <FolderBranches path={folder.path} state={state} />}
      </li>
    })}
  </ul>
}

export function FolderTree({ onNavigate, visible = true }: { onNavigate?: () => void; visible?: boolean }) {
  const location = useLocation()
  const current = location.pathname === '/files' ? new URLSearchParams(location.search).get('path') ?? '' : null
  const [branches, setBranches] = useState(() => new Map<string, boolean>())
  if (!visible) return null
  const isOpen = (path: string) => branches.get(path) ?? (current?.startsWith(path + '/') ?? false)
  const state: BranchState = {
    activePath: current,
    isOpen,
    toggle: (path) => setBranches((previous) => new Map(previous).set(path, !isOpen(path))),
    onNavigate,
  }

  return <nav className="folder-tree" aria-label="Pohon folder">
    <div className="folder-tree-row folder-tree-root">
      <Link to="/files" aria-current={current === '' ? 'location' : undefined} onClick={onNavigate}>
        <FolderOpen size={16} aria-hidden="true" /><span>File Saya</span>
      </Link>
    </div>
    <FolderBranches path="" state={state} />
  </nav>
}

export function SidebarFolderTree() {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  const Chevron = expanded ? ChevronDown : ChevronRight
  return <section className="sidebar-folder-tree">
    <button type="button" className="button sidebar-tree-button" aria-expanded={expanded} aria-controls={id}
      onClick={() => setExpanded(!expanded)}>
      <Folders size={17} aria-hidden="true" /><span>Pohon folder</span><Chevron size={16} aria-hidden="true" />
    </button>
    <div id={id} hidden={!expanded}><FolderTree visible={expanded} /></div>
  </section>
}
