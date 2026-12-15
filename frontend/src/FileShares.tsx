import { ClipboardCopy, ExternalLink, FolderOpen, Link2, Users } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAccountQuery, useFileMutation } from './account'
import { errorMessage, filePath, type FileNode, type Share } from './api'
import { RequestState } from './CloudFiles'
import { parentPath, permitted } from './FolderPicker'
import { type Team } from './CollaborationTypes'

function ShareList({ endpoint, incoming = false, showPath = false }: {
  endpoint: string; incoming?: boolean; showPath?: boolean
}) {
  const query = useAccountQuery<Share[]>(endpoint)
  const { mutate, invalidate } = useFileMutation()
  const [pending, setPending] = useState<number>()
  const [confirm, setConfirm] = useState<number>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  async function change(share: Share, revoke: boolean) {
    setPending(share.id)
    setNotice('')
    setError('')
    try {
      await mutate(revoke ? '/shares/revoke' : '/shares/update', revoke ? { id: share.id } : { id: share.id, writable: !share.writable })
      setConfirm(undefined)
      setNotice(revoke ? 'Akses dicabut.' : 'Izin berbagi diperbarui.')
      await invalidate()
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setPending(undefined)
    }
  }

  async function copy(link: string) {
    setNotice('')
    setError('')
    try {
      await navigator.clipboard.writeText(new URL(link, window.location.origin).href)
      setNotice('Tautan disalin.')
    } catch {
      setError('Tautan gagal disalin. Buka tautan dan salin dari bilah alamat.')
    }
  }

  if (query.isError || !query.data) return <RequestState error={query.error} retry={() => void query.refetch()} />
  return <>
    {notice && <p className="feedback" role="status">{notice}</p>}
    {error && <p className="feedback-error" role="alert">{error}</p>}
    {query.data.length === 0 ? <p className="empty">Belum ada item yang dibagikan.</p> :
      <ul className="history-list">{query.data.map((share) => <li className="history-item" key={share.id}>
        {share.link ? <Link2 size={19} /> : <Users size={19} />}
        <div className="history-copy">
          <strong>{incoming ? share.owner || 'Pengguna Nextcloud' : share.link ? 'Tautan berbagi' : share.recipient || 'Akses berbagi'}</strong>
          {showPath && <small>/{share.path}</small>}
          <small>{share.writable ? 'Bisa mengedit' : 'Hanya baca'}</small>
        </div>
        <div className="action-bar history-actions">
          {showPath && <Link className="button" to={filePath('/files', parentPath(share.path))}><FolderOpen size={17} /> Buka lokasi</Link>}
          {share.link && <>
            <a className="button" href={share.link} target="_blank" rel="noreferrer"><ExternalLink size={17} /> Buka tautan</a>
            <button className="button" onClick={() => void copy(share.link!)}><ClipboardCopy size={17} /> Salin tautan</button>
          </>}
          {share.manageable && (confirm === share.id ? <>
            <button className="button" disabled={pending !== undefined} onClick={() => setConfirm(undefined)}>Batal</button>
            <button className="button danger" disabled={pending !== undefined} onClick={() => void change(share, true)}>Konfirmasi cabut</button>
          </> : <>
            {share.kind === 0 && <button className="button" disabled={pending !== undefined} onClick={() => void change(share, false)}>
              {share.writable ? 'Jadikan hanya baca' : 'Izinkan edit'}
            </button>}
            <button className="button" disabled={pending !== undefined} onClick={() => setConfirm(share.id)}>Cabut akses</button>
          </>)}
        </div>
      </li>)}</ul>}
  </>
}

export function SharedPage() {
  const [direction, setDirection] = useState<'outgoing' | 'incoming'>('outgoing')
  return <>
    <div className="section-heading page-heading"><h1>Dibagikan</h1></div>
    <div className="file-toolbar" role="group" aria-label="Arah berbagi">
      <button className="button" aria-pressed={direction === 'outgoing'} onClick={() => setDirection('outgoing')}>Dibagikan oleh saya</button>
      <button className="button" aria-pressed={direction === 'incoming'} onClick={() => setDirection('incoming')}>Dibagikan kepada saya</button>
    </div>
    <div className="box file-box">
      <ShareList key={direction} endpoint={direction === 'incoming' ? '/shares?incoming=true' : '/shares'} incoming={direction === 'incoming'} showPath />
    </div>
  </>
}

export function FileShares({ file }: { file: FileNode }) {
  const { mutate, invalidate } = useFileMutation()
  const [kind, setKind] = useState<'user' | 'team' | 'link'>('user')
  const teams = useAccountQuery<Team[]>('/collaboration/teams', kind === 'team')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await mutate('/shares/create', {
        path: file.path, kind, recipient: data.get('recipient') || '', writable: data.has('writable'),
        password: data.get('password') || '',
      })
      form.reset()
      setNotice('Akses berbagi dibuat.')
      await invalidate()
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }

  return <>
    {permitted(file, 'R') && <form className="feature-form" onSubmit={(event) => void create(event)}>
      <label className="field-label">Jenis berbagi
        <select value={kind} disabled={busy} onChange={(event) => {
          const value = event.target.value
          setKind(value === 'team' || value === 'link' ? value : 'user')
        }}>
          <option value="user">Pengguna Nextcloud</option><option value="team">Tim</option><option value="link">Tautan publik</option>
        </select>
      </label>
      {kind !== 'link' ? <>
        {kind === 'user' ? <label className="field-label">ID pengguna Nextcloud<input name="recipient" autoComplete="off" required maxLength={255} /></label>
          : <label className="field-label">Tim tujuan
            <select name="recipient" defaultValue="" required disabled={!teams.data?.length}>
              <option value="">{teams.isPending ? 'Memuat tim…' : 'Pilih tim'}</option>
              {teams.data?.filter((team) => team.role !== 'invited').map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select>
          </label>}
        {kind === 'team' && teams.isError && <RequestState error={teams.error} retry={() => void teams.refetch()} />}
        <label className="feature-check"><input type="checkbox" name="writable" /> Izinkan edit{file.is_folder ? ', tambah, dan hapus isi folder' : ''}</label>
      </> : <label className="field-label">Kata sandi tautan (opsional)<input name="password" type="password" autoComplete="new-password" maxLength={255} /></label>}
      <button className="button secondary" disabled={busy || (kind === 'team' && !teams.data?.some((team) => team.role !== 'invited'))}>
        {busy ? 'Menyimpan…' : 'Bagikan'}
      </button>
    </form>}
    {notice && <p role="status">{notice}</p>}
    {error && <p className="feedback-error" role="alert">{error}</p>}
    <ShareList endpoint={filePath('/shares', file.path)} />
  </>
}
