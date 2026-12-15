import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Building2, Cloud, Clock3, Download, Folder, Folders, HardDrive, House, LogOut, PanelLeftClose, PanelLeftOpen, Search, Settings, Star, Trash2, UserRound, Users,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { AccountContext, useAccount, useAccountQuery } from './account'
import { API, api, ApiError, currentUser, errorMessage, filePath, type Account, type DashboardData, type FileNode, type Quota, type ServerStatus } from './api'
import { CloudFileList, CloudFiles, Favorites, formatDate, formatSize, RequestState } from './CloudFiles'
import { ContentPreview, previewKind, RecentPage, SearchPage } from './FileDiscovery'
import { FileVersions, TrashPage } from './FileHistory'
import { FileShares, SharedPage } from './FileShares'
import { FileControls } from './FileControls'
import { LoginScreen } from './LoginScreen'
import { AdminAccounts } from './AdminAccounts'
import { useAppearance } from './store'
import { AppearancePage, Brand, Dialog, ThemeFrame } from './ui'
import { UploadButton, UploadManager } from './UploadManager'
import { permitted } from './FolderPicker'
import { FolderTree, SidebarFolderTree } from './FolderTree'
import { MessagesPage } from './CollaborationChat'
import { CollaborationLayout, NotificationsButton, NotificationsPage } from './CollaborationFeed'
import { TeamsPage } from './CollaborationTeams'
import { ProfileSettings } from './ProfileSettings'

const navigation = [
  { to: '/', label: 'Dasbor', icon: House },
  { to: '/files', label: 'File Saya', icon: Folder },
  { to: '/collaboration', label: 'Kolaborasi', icon: Building2 },
  { to: '/recent', label: 'Terbaru', icon: Clock3 },
  { to: '/favorites', label: 'Favorit', icon: Star },
  { to: '/shared', label: 'Dibagikan', icon: Users },
  { to: '/trash', label: 'Tempat sampah', icon: Trash2 },
  { to: '/settings', label: 'Pengaturan', icon: Settings },
]

const authKey = ['session']
const accountKey = ['account']

function Navigation({ mobile = false }: { mobile?: boolean }) {
  return navigation.filter(({ to }) => !mobile || (to !== '/shared' && to !== '/trash' && to !== '/recent')).map(({ to, label, icon: Icon }) =>
    <NavLink key={to} to={to} end={to === '/'} title={label} aria-label={label}>
      <Icon size={19} aria-hidden="true" /><span>{label}</span>
    </NavLink>,
  )
}

function ServerIndicator() {
  const status = useQuery({
    queryKey: ['server-status'],
    queryFn: ({ signal }) => api<ServerStatus>('/server/status', { signal }),
    refetchInterval: 45000,
    retry: false,
  })
  const available = status.data?.available === true
  return <span className="server-status" role="status" title={status.data?.version ? `Nextcloud ${status.data.version}` : undefined}>
    <span className={available ? 'status-online' : status.isPending ? 'status-pending' : 'status-offline'} />
    {status.isPending ? 'Memeriksa server' : available ? 'Server tersedia' : 'Server tidak tersedia'}
  </span>
}

function StorageCard({ quota }: { quota: Quota }) {
  const details = {
    limited: quota.available !== null ? `${formatSize(quota.available)} tersedia` : 'Ruang tersedia belum diketahui',
    unlimited: 'Kuota tidak terbatas',
    unknown: 'Kuota tidak diketahui',
    uncomputed: 'Kuota belum dihitung',
  }
  return <section className="box quota" aria-labelledby="quota-title">
    <div className="quota-header"><span className="file-icon sheet"><HardDrive size={20} /></span><h2 id="quota-title">Penyimpanan</h2></div>
    <div className="quota-value"><strong>{quota.used === null ? '—' : formatSize(quota.used)}</strong>
      {quota.total !== null && <span> / {formatSize(quota.total)}</span>}
    </div>
    {quota.percentage !== null && <progress value={quota.percentage} max={100} aria-label="Persentase kuota terpakai" />}
    <p>{quota.percentage !== null && <>{quota.percentage.toLocaleString('id-ID')}% terpakai · </>}{details[quota.state]}</p>
  </section>
}

function CloudDashboard({ onPreview }: { onPreview: (file: FileNode) => void }) {
  const { account } = useAccount()
  const query = useAccountQuery<DashboardData>('/dashboard')
  return <>
    <div className="bento">
      <section className="box hero">
        <div className="hero-copy">
          <h1>Ruang file<br />pribadi Anda.</h1>
          <p>Halo, {account.user.display_name}. Buka file yang dapat diakses dari akun Nextcloud Anda.</p>
          <Link className="button secondary" to="/files"><Folder size={18} /> Buka File Saya</Link>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="art-chip art-chip-back" /><div className="art-chip art-chip-front"><Cloud strokeWidth={2.4} /></div>
          <div className="art-spark">✦</div>
        </div>
      </section>
      {query.isError || !query.data
        ? <section className="box quota"><h2>Penyimpanan</h2><RequestState error={query.error} retry={() => void query.refetch()} /></section>
        : <StorageCard quota={query.data.quota} />}
      <div className="quick-links">
        <Link className="box shortcut shortcut-0" to="/favorites"><Star size={21} /><span><strong>Favorit</strong></span></Link>
        <Link className="box shortcut shortcut-1" to="/shared"><Users size={21} /><span><strong>Dibagikan</strong></span></Link>
        <Link className="box shortcut shortcut-2" to="/files"><Folder size={21} /><span><strong>File Saya</strong>{query.data && <small>{query.data.root_count} item di root</small>}</span></Link>
      </div>
    </div>
    <section className="recent-section" aria-labelledby="recent-title">
      <div className="section-heading"><h2 id="recent-title">Terakhir diubah di root</h2><Link className="text-link" to="/recent">Lihat semua</Link></div>
      <div className="box file-box">{query.isError || !query.data
        ? <RequestState error={query.error} retry={() => void query.refetch()} />
        : <CloudFileList files={query.data.recent.slice(0, 4)} onPreview={onPreview} />}</div>
    </section>
    {query.data && query.data.root_favorites.length > 0 && <section className="recent-section" aria-labelledby="root-favorites-title">
      <div className="section-heading"><h2 id="root-favorites-title">Favorit di root</h2><Link className="text-link" to="/favorites">Lihat favorit</Link></div>
      <div className="box file-box"><CloudFileList files={query.data.root_favorites} onPreview={onPreview} /></div>
    </section>}
  </>
}

function FileDetails({ file, onClose }: { file: FileNode; onClose: () => void }) {
  const query = useAccountQuery<FileNode>(filePath('/files/metadata', file.path))
  const [selectedSection, setSection] = useState<'preview' | 'details' | 'versions' | 'share'>()
  const section = selectedSection ?? (query.data && previewKind(query.data) ? 'preview' : 'details')
  return <Dialog title={file.name} onClose={onClose}>
    {query.isError || !query.data
      ? <RequestState error={query.error} retry={() => void query.refetch()} />
      : <>
        <div className="file-toolbar feature-tabs" role="group" aria-label="Informasi file">
          {previewKind(query.data) && <button className="button" aria-pressed={section === 'preview'} onClick={() => setSection('preview')}>Pratinjau</button>}
          <button className="button" aria-pressed={section === 'details'} onClick={() => setSection('details')}>Detail</button>
          {!query.data.is_folder && permitted(query.data, 'G') && !query.data.hide_download &&
            <button className="button" aria-pressed={section === 'versions'} onClick={() => setSection('versions')}>Versi</button>}
          <button className="button" aria-pressed={section === 'share'} onClick={() => setSection('share')}>Berbagi</button>
        </div>
        {section === 'preview' && <ContentPreview file={query.data} key={query.data.etag} />}
        {section === 'versions' && <FileVersions file={query.data} />}
        {section === 'share' && <FileShares file={query.data} />}
        {section === 'details' && <dl className="profile-details">
        <dt>Jenis</dt><dd>{query.data.mime_type ?? 'Tidak tersedia'}</dd>
        <dt>ID file</dt><dd>{query.data.id ?? 'Tidak tersedia'}</dd>
        <dt>Lokasi</dt><dd>/{query.data.path}</dd>
        <dt>Ukuran</dt><dd>{formatSize(query.data.size)}</dd>
        <dt>Diubah</dt><dd>{formatDate(query.data.modified)}</dd>
        <dt>Pemilik</dt><dd>{query.data.owner ?? 'Tidak tersedia'}</dd>
        <dt>Izin WebDAV</dt><dd>{query.data.permissions ?? 'Tidak tersedia'}</dd>
        <dt>Favorit</dt><dd>{query.data.favorite == null ? 'Belum diketahui' : query.data.favorite ? 'Ya' : 'Tidak'}</dd>
        <dt>Dibagikan</dt><dd>{query.data.shared == null ? 'Belum diketahui' : query.data.shared ? 'Ya' : 'Tidak'}</dd>
        <dt>Pratinjau</dt><dd>{query.data.has_preview === true ? 'Tersedia di Nextcloud' : query.data.has_preview === false ? 'Tidak tersedia' : 'Belum diketahui'}</dd>
      </dl>}
        {(section === 'details' || section === 'preview') && permitted(query.data, 'G') && !query.data.hide_download && <div className="action-bar file-detail-actions">
          <a className="button secondary" href={API + filePath('/files/download', query.data.path)}
            target="_blank" rel="noopener noreferrer"><Download size={18} />{query.data.is_folder ? 'Unduh ZIP' : 'Unduh file'}</a>
        </div>}
      </>}
  </Dialog>
}

function Profile({ onLogout, signingOut }: { onLogout: () => void; signingOut: boolean }) {
  const { account } = useAccount()
  const quota = useAccountQuery<Quota>('/storage/quota')
  const [noAvatar, setNoAvatar] = useState(false)
  return <>
    <section className="box settings-panel profile-panel">
      <h2>Profil Nextcloud</h2>
      <div className="account-name">
        {noAvatar ? <UserRound size={28} aria-hidden="true" /> : <img src={API + '/auth/avatar'} width="48" height="48" alt="" onError={() => setNoAvatar(true)} />}
        <strong>{account.user.display_name}</strong>
      </div>
      <dl className="profile-details">
        <dt>ID pengguna</dt><dd>{account.user.id}</dd>
        <dt>Peran</dt><dd>{account.user.is_admin ? 'Administrator' : 'Pengguna'}</dd>
        {account.user.email && <><dt>Email</dt><dd>{account.user.email}</dd></>}
        <dt>Status akun</dt><dd>{account.user.enabled === true ? 'Aktif' : 'Tidak dilaporkan Nextcloud'}</dd>
      </dl>
      <ProfileSettings />
      {account.user.is_admin && <Link className="button secondary" to="/settings/accounts">Kelola akun Nextcloud</Link>}
      <button className="button" disabled={signingOut} onClick={onLogout}><LogOut size={18} /> {signingOut ? 'Mengakhiri sesi…' : 'Keluar'}</button>
    </section>
    <div className="profile-panel">{quota.isError || !quota.data
      ? <div className="box settings-panel"><RequestState error={quota.error} retry={() => void quota.refetch()} /></div>
      : <StorageCard quota={quota.data} />}</div>
  </>
}

function Workspace({ onLogout, signingOut, logoutError }: { onLogout: () => void; signingOut: boolean; logoutError: string | null }) {
  const { account } = useAccount()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileFolders, setMobileFolders] = useState(false)
  const [preview, setPreview] = useState<FileNode>()
  return <ThemeFrame className={collapsed ? 'collapsed' : ''}>
    <UploadManager><FileControls onDetails={setPreview}>
    <a className="skip-link" href="#main">Ke konten utama</a>
    <aside className="sidebar cloud-sidebar">
      <Brand />
      <nav className="side-nav" aria-label="Navigasi utama"><Navigation /></nav>
      {!collapsed && <SidebarFolderTree />}
      <button className="button sidebar-toggle" onClick={() => setCollapsed(!collapsed)}
        aria-label={collapsed ? 'Buka sidebar' : 'Ringkas sidebar'} aria-expanded={!collapsed}>
        {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}<span>Ringkas sidebar</span>
      </button>
    </aside>
    <div className="workspace">
      <header className="topbar cloud-topbar">
        <div className="mobile-brand"><Brand /></div>
        <ServerIndicator />
        <div className="header-actions">
          <button className="icon-button mobile-folders-button" aria-label="Buka pohon folder" aria-haspopup="dialog"
            onClick={() => setMobileFolders(true)}><Folders size={19} aria-hidden="true" /></button>
          <Link className="icon-button cloud-search-link" to="/search" aria-label="Cari semua file"><Search size={20} /></Link>
          <NotificationsButton />
          <UploadButton compact />
          <Link className="icon-button avatar" to="/settings" aria-label={`Profil ${account.user.display_name}`}><UserRound size={20} /></Link>
        </div>
      </header>
      <main id="main" className="content" tabIndex={-1}>
        {logoutError && <p role="alert" className="feedback-error">{logoutError}</p>}
        <Routes>
          <Route index element={<CloudDashboard onPreview={setPreview} />} />
          <Route path="login" element={<Navigate to="/" replace />} />
          <Route path="files" element={<CloudFiles onPreview={setPreview} />} />
          <Route path="recent" element={<RecentPage onPreview={setPreview} />} />
          <Route path="favorites" element={<Favorites onPreview={setPreview} />} />
          <Route path="shared" element={<SharedPage />} />
          <Route path="search" element={<SearchPage onPreview={setPreview} />} />
          <Route path="trash" element={<TrashPage />} />
          <Route path="collaboration" element={<CollaborationLayout />}>
            <Route index element={<TeamsPage />} />
            <Route path="messages" element={<MessagesPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
          </Route>
          <Route path="settings" element={<><AppearancePage /><Profile onLogout={onLogout} signingOut={signingOut} /></>} />
          <Route path="settings/accounts" element={account.user.is_admin ? <AdminAccounts /> : <Navigate to="/settings" replace />} />
          <Route path="*" element={<section className="box settings-panel"><h1>Halaman tidak ditemukan</h1><Link className="text-link" to="/">Kembali ke dasbor</Link></section>} />
        </Routes>
      </main>
    </div>
    <nav className="bottom-nav" aria-label="Navigasi seluler"><Navigation mobile /></nav>
    {mobileFolders && <Dialog title="Pohon folder" onClose={() => setMobileFolders(false)}>
      <FolderTree onNavigate={() => setMobileFolders(false)} />
    </Dialog>}
    {preview && <FileDetails key={preview.path} file={preview} onClose={() => setPreview(undefined)} />}
    </FileControls></UploadManager>
  </ThemeFrame>
}

export function CloudApp() {
  const client = useQueryClient()
  const session = useQuery({ queryKey: authKey, queryFn: ({ signal }) => currentUser(signal), retry: false, staleTime: 120000 })
  const [notice, setNotice] = useState<string | null>(null)
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const [signingOut, setSigningOut] = useState(false)
  const previousScope = useRef<string | undefined>(undefined)
  const scope = session.data?.cache_scope

  useEffect(() => {
    const previous = previousScope.current
    previousScope.current = scope
    if (previous && previous !== scope) {
      const queries = { queryKey: ['account', previous] }
      void client.cancelQueries(queries).then(() => client.removeQueries(queries))
    }
  }, [client, scope])

  const applyAccount = useCallback(async (account: Account | null) => {
    await client.cancelQueries({ queryKey: authKey })
    await client.cancelQueries({ queryKey: accountKey })
    client.removeQueries({ queryKey: accountKey })
    client.setQueryData(authKey, account)
  }, [client])

  const onUnauthorized = useCallback((scope: string) => {
    if (client.getQueryData<Account | null>(authKey)?.cache_scope !== scope) return
    client.setQueryData(authKey, null)
    const previous = { queryKey: ['account', scope] }
    void client.cancelQueries(previous).then(() => client.removeQueries(previous))
    setNotice('Sesi berakhir. Masuk kembali untuk membuka file.')
  }, [client])

  async function logout(account: Account) {
    setSigningOut(true)
    setLogoutError(null)
    try {
      const { revoked } = await api<{ revoked: boolean }>('/auth/logout', { post: true, csrf: account.csrf_token })
      setNotice(revoked ? null : 'Sesi lokal berakhir. Cabut akses Nexora Cloud dari pengaturan Keamanan Nextcloud.')
      await applyAccount(null)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) onUnauthorized(account.cache_scope)
      else setLogoutError(errorMessage(error))
    } finally {
      setSigningOut(false)
    }
  }

  const authorized = useCallback(async (account: Account) => {
    setNotice(null)
    await applyAccount(account)
  }, [applyAccount])

  if (session.isError || session.isPending) return <ThemeFrame className="auth-frame">
    <main className="login-page"><section className="box login-panel"><Brand /><RequestState error={session.error} retry={() => void session.refetch()} /></section></main>
  </ThemeFrame>

  if (!session.data) return <ThemeFrame className="auth-frame">
    <Routes>
      <Route path="login" element={<LoginScreen onAuthorized={authorized} notice={notice} />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  </ThemeFrame>

  const account = session.data
  return <AccountContext.Provider value={{ account, onUnauthorized }}>
    <Workspace key={account.cache_scope} onLogout={() => void logout(account)} signingOut={signingOut} logoutError={logoutError} />
  </AccountContext.Provider>
}
