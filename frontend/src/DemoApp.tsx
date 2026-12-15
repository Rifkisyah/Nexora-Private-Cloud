import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft, ArrowRight, Cloud, Clock3, FileText, Folder, HardDrive, House, Image, LayoutGrid,
  List, PanelLeftClose, PanelLeftOpen, Search, Settings, Sheet, Star, Trash2, Upload, Users,
} from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, Route, Routes, useParams } from 'react-router-dom'
import { demoFiles, demoQuota, type DemoFile } from './demo'
import { AppearancePage, Brand, Dialog, ThemeFrame } from './ui'
import { useAppearance } from './store'

const navigation = [
  { to: '/', label: 'Dasbor', icon: House },
  { to: '/files', label: 'File Saya', icon: Folder },
  { to: '/recent', label: 'Terbaru', icon: Clock3 },
  { to: '/favorites', label: 'Favorit', icon: Star },
  { to: '/shared', label: 'Dibagikan', icon: Users },
  { to: '/trash', label: 'Sampah', icon: Trash2 },
  { to: '/settings', label: 'Pengaturan', icon: Settings },
]

const fileIcons = { folder: Folder, document: FileText, image: Image, sheet: Sheet }

function Navigation({ items = navigation }: { items?: typeof navigation }) {
  return items.map(({ to, label, icon: Icon }) =>
    <NavLink key={to} to={to} end={to === '/'} title={label} aria-label={label}>
      <Icon size={19} aria-hidden="true" /><span>{label}</span>
    </NavLink>,
  )
}

function FileCollection({ files, preview, view, onOpenFolder }: {
  files: DemoFile[]
  preview: (file: DemoFile) => void
  view: 'list' | 'grid'
  onOpenFolder?: () => void
}) {
  if (files.length === 0) return <p className="empty">Tidak ada file simulasi di sini.</p>

  return <ul className={`file-collection file-${view}`}>
    {files.map((file) => {
      const Icon = fileIcons[file.kind]
      const content = <>
        <span className={`file-icon ${file.kind}`}><Icon size={20} aria-hidden="true" /></span>
        <span className="file-name">{file.name}</span>
        <span className="file-date">{file.updated}</span>
        <span className="file-size">{file.size}</span>
        <span className="file-indicator">
          {file.favorite && <Star size={16} aria-label="Favorit" fill="var(--secondary)" />}
          <ArrowRight size={17} aria-hidden="true" />
        </span>
      </>
      return <li key={file.id}>
        {file.kind === 'folder'
          ? <Link className="file-entry" to={`/files/${file.id}`} onClick={onOpenFolder}>{content}</Link>
          : <button className="file-entry" onClick={() => preview(file)}>{content}</button>}
      </li>
    })}
  </ul>
}

function Quota() {
  const { used, total } = demoQuota
  return <section className="box quota" aria-labelledby="quota-title">
    <div className="quota-header"><span className="file-icon sheet"><HardDrive size={20} /></span><h2 id="quota-title">Penyimpanan</h2></div>
    <div className="quota-value"><strong>{used.toLocaleString('id-ID')}</strong><span> / {total} GB</span></div>
    <progress value={used} max={total} aria-label="Contoh kuota penyimpanan" />
    <p>{Math.round(used / total * 100)}% terpakai · Kuota simulasi</p>
  </section>
}

function Dashboard({ files, preview, openUpload }: {
  files: DemoFile[]
  preview: (file: DemoFile) => void
  openUpload: () => void
}) {
  const active = files.filter((file) => !file.trashed && !file.parent)
  return <>
    <div className="bento">
      <section className="box hero">
        <div className="hero-copy">
          <h1>Ruang file<br />pribadi Anda.</h1>
          <p>Telusuri file, folder, dan bagikan dari satu tempat.</p>
          <button className="button secondary" onClick={openUpload}><Upload size={18} /> Coba unggah</button>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="art-chip art-chip-back" /><div className="art-chip art-chip-front"><Cloud strokeWidth={2.4} /></div>
          <div className="art-spark">✦</div>
        </div>
      </section>
      <Quota />
      <div className="quick-links">
        {navigation.slice(3, 6).map(({ to, label, icon: Icon }, index) => {
          const counts = [files.filter((file) => file.favorite && !file.trashed).length,
            files.filter((file) => file.shared && !file.trashed).length,
            files.filter((file) => file.trashed).length]
          return <Link key={to} className={`box shortcut shortcut-${index}`} to={to}>
            <Icon size={21} /><span><strong>{label}</strong><small>{counts[index]} item</small></span><ArrowRight size={17} />
          </Link>
        })}
      </div>
    </div>
    <section className="recent-section" aria-labelledby="recent-title">
      <div className="section-heading"><h2 id="recent-title">File terbaru</h2><Link className="text-link" to="/recent">Lihat semua <ArrowRight size={16} /></Link></div>
      <div className="box file-box"><FileCollection files={active.slice(0, 4)} preview={preview} view="list" /></div>
    </section>
  </>
}

function FilesPage({ files, preview, title }: { files: DemoFile[]; preview: (file: DemoFile) => void; title: string }) {
  const { folderId } = useParams()
  const { view, setView } = useAppearance()
  const folder = files.find((file) => file.id === folderId && file.kind === 'folder')
  const visibleFiles = folderId ? files.filter((file) => file.parent === folderId) : files

  if (folderId && !folder) return <ErrorPage title="Folder tidak ditemukan" />

  return <>
    {folder && <Link className="text-link back-link" to="/files"><ArrowLeft size={17} /> File Saya</Link>}
    <div className="section-heading page-heading">
      <h1>{folder?.name ?? title}</h1>
      <div className="view-switch" role="group" aria-label="Tampilan file">
        <button className="icon-button" aria-label="Daftar" aria-pressed={view === 'list'} onClick={() => setView('list')}><List size={19} /></button>
        <button className="icon-button" aria-label="Grid" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><LayoutGrid size={19} /></button>
      </div>
    </div>
    <div className="box file-box"><FileCollection files={visibleFiles} preview={preview} view={view} /></div>
  </>
}

function ErrorPage({ title }: { title: string }) {
  return <section className="box settings-panel"><h1>{title}</h1><Link className="text-link" to="/"><ArrowLeft size={17} /> Kembali ke dasbor</Link></section>
}

function UploadDialog({ onClose }: { onClose: () => void }) {
  const [names, setNames] = useState<string[]>([])
  return <Dialog title="Simulasi unggah" onClose={onClose}>
    <p>Pilih file untuk melihat daftar antrean. Isi file tidak dibaca atau dikirim.</p>
    <label className="upload-target">
      <span>Pilih file</span>
      <input type="file" multiple onChange={(event) => setNames(Array.from(event.target.files ?? [], (file) => file.name))} />
    </label>
    {names.length > 0 && <ul className="upload-names" aria-label="Antrean simulasi">{names.map((name, index) => <li key={`${index}-${name}`}>{name}</li>)}</ul>}
  </Dialog>
}

export function DemoApp() {
  const { data: files = [] } = useQuery({ queryKey: ['demo-files'], queryFn: () => Promise.resolve(demoFiles), initialData: demoFiles, staleTime: Infinity })
  const [collapsed, setCollapsed] = useState(false)
  const [uploadOpen, setUploadOpen] = useState(false)
  const [preview, setPreview] = useState<DemoFile>()
  const [searchOpen, setSearchOpen] = useState(false)
  const [keyword, setKeyword] = useState('')
  const active = files.filter((file) => !file.trashed)
  const searchResults = keyword.trim()
    ? active.filter((file) => file.name.toLocaleLowerCase('id').includes(keyword.trim().toLocaleLowerCase('id')))
    : []
  const openUpload = () => setUploadOpen(true)
  const closeSearch = () => { setKeyword(''); setSearchOpen(false) }

  return <ThemeFrame className={collapsed ? 'collapsed' : ''}>
    <a className="skip-link" href="#main">Ke konten utama</a>
    <aside className="sidebar">
      <Brand />
      <nav className="side-nav" aria-label="Navigasi utama"><Navigation /></nav>
      <button className="button sidebar-toggle" onClick={() => setCollapsed(!collapsed)}
        aria-label={collapsed ? 'Buka sidebar' : 'Ringkas sidebar'} aria-expanded={!collapsed}>
        {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}<span>Ringkas sidebar</span>
      </button>
    </aside>
    <div className="workspace">
      <header className="topbar">
        <div className="mobile-brand"><Brand /></div>
        <button className="search-button" onClick={() => setSearchOpen(true)} aria-label="Cari file simulasi"><Search size={18} /><span>Cari file simulasi</span></button>
        <div className="header-actions">
          <button className="button secondary" onClick={openUpload}><Upload size={18} /> Unggah</button>
          <Link className="icon-button avatar" to="/settings" aria-label="Buka pengaturan"><Settings size={20} /></Link>
        </div>
      </header>
      <main id="main" className="content" tabIndex={-1}>
        <p className="demo-notice"><span aria-hidden="true" /> Prototipe · Semua data di halaman ini adalah simulasi.</p>
        <Routes>
          <Route index element={<Dashboard files={files} preview={setPreview} openUpload={openUpload} />} />
          <Route path="files" element={<FilesPage title="File Saya" files={active.filter((file) => !file.parent)} preview={setPreview} />} />
          <Route path="files/:folderId" element={<FilesPage title="File Saya" files={active} preview={setPreview} />} />
          <Route path="recent" element={<FilesPage title="Terbaru" files={active} preview={setPreview} />} />
          <Route path="favorites" element={<FilesPage title="Favorit" files={active.filter((file) => file.favorite)} preview={setPreview} />} />
          <Route path="shared" element={<FilesPage title="Dibagikan" files={active.filter((file) => file.shared)} preview={setPreview} />} />
          <Route path="trash" element={<FilesPage title="Sampah" files={files.filter((file) => file.trashed)} preview={setPreview} />} />
          <Route path="settings" element={<AppearancePage />} />
          <Route path="*" element={<ErrorPage title="Halaman tidak ditemukan" />} />
        </Routes>
      </main>
    </div>
    <nav className="bottom-nav" aria-label="Navigasi seluler">
      <Navigation items={navigation.slice(0, 2)} />
      <button onClick={openUpload}><Upload size={20} /><span>Unggah</span></button>
      <Navigation items={[navigation[3], navigation[6]]} />
    </nav>
    {uploadOpen && <UploadDialog onClose={() => setUploadOpen(false)} />}
    {preview && <Dialog title={preview.name} onClose={() => setPreview(undefined)}>
      <div className="preview-placeholder"><FileText size={55} /><span>Pratinjau simulasi</span></div>
      <p>{preview.size} · {preview.updated}</p>
    </Dialog>}
    {searchOpen && <Dialog title="Cari file simulasi" onClose={closeSearch}>
      <label className="search-field"><Search size={18} /><input autoFocus aria-label="Nama file" value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="Ketik nama file…" /></label>
      {keyword.trim() && <FileCollection files={searchResults} view="list" onOpenFolder={closeSearch} preview={(file) => {
        closeSearch()
        setPreview(file)
      }} />}
    </Dialog>}
  </ThemeFrame>
}
