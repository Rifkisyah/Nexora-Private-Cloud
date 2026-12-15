import { Download, Folder, FileText, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { useAccountQuery, useFileMutation } from './account'
import { API, errorMessage, filePath, type FileNode, type FileVersion, type TrashItem } from './api'
import { formatSize, RequestState } from './CloudFiles'
import { permitted } from './FolderPicker'

const timestamp = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

function displayTime(value: string | null) {
  const time = value ? Date.parse(value) : NaN
  return Number.isFinite(time) ? timestamp.format(time) : 'Waktu tidak tersedia'
}

function useRestore() {
  const { mutate, invalidate } = useFileMutation()
  const [selected, setSelected] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  async function restore(route: string, body: object) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await mutate(route, body)
      setSelected(undefined)
      setNotice('Pemulihan berhasil.')
      await invalidate()
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setBusy(false)
    }
  }
  return { selected, select: setSelected, busy, error, notice, restore }
}

function RestoreButtons({ active, busy, onSelect, onRestore, onCancel }: {
  active: boolean; busy: boolean; onSelect: () => void; onRestore: () => void; onCancel: () => void
}) {
  return <div className="action-bar history-actions">
    {active ? <>
      <button className="button" disabled={busy} onClick={onCancel}>Batal</button>
      <button className="button secondary" disabled={busy} onClick={onRestore}>Konfirmasi pemulihan</button>
    </> : <button className="button" disabled={busy} onClick={onSelect}><RotateCcw size={17} /> Pulihkan</button>}
  </div>
}

export function TrashPage() {
  const query = useAccountQuery<TrashItem[]>('/trash')
  const action = useRestore()
  return <>
    <div className="section-heading page-heading"><h1>Tempat sampah</h1></div>
    <div className="box file-box">
      {action.notice && <p className="feedback" role="status">{action.notice}</p>}
      {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
      {query.isError || !query.data
        ? <RequestState error={query.error} retry={() => void query.refetch()} />
        : query.data.length === 0 ? <p className="empty">Tempat sampah kosong.</p> :
          <ul className="history-list">{query.data.map((item) => {
            const Icon = item.is_folder ? Folder : FileText
            return <li key={item.id} className="history-item">
              <Icon size={20} aria-hidden="true" />
              <div className="history-copy">
                <strong>{item.name}</strong>
                <small>{item.original_location ? '/' + item.original_location.replace(/^\//, '') : 'Lokasi asal tidak tersedia'}</small>
                <small>Dihapus {displayTime(item.deleted)}</small>
              </div>
              <RestoreButtons active={action.selected === item.id} busy={action.busy}
                onSelect={() => action.select(item.id)} onCancel={() => action.select(undefined)}
                onRestore={() => void action.restore('/trash/restore', { id: item.id })} />
            </li>
          })}</ul>}
    </div>
  </>
}

export function FileVersions({ file }: { file: FileNode }) {
  const query = useAccountQuery<FileVersion[]>(filePath('/files/versions', file.path))
  const action = useRestore()
  if (query.isError || !query.data) return <RequestState error={query.error} retry={() => void query.refetch()} />
  return <>
    {action.notice && <p role="status">{action.notice}</p>}
    {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
    {query.data.length === 0 ? <p>Belum ada versi terdahulu.</p> :
      <ul className="history-list">{query.data.map((version) => <li key={version.id} className="history-item">
        <div className="history-copy">
          <strong>{version.label || displayTime(version.modified)}</strong>
          {version.label && <small>{displayTime(version.modified)}</small>}
          {version.size !== null && <small>{formatSize(version.size)}</small>}
          {action.selected === version.id && <small>Pemulihan mengganti isi file saat ini dengan versi ini.</small>}
        </div>
        <a className="button" href={API + '/files/versions/download?' + new URLSearchParams({ path: file.path, version: version.id })}
          target="_blank" rel="noreferrer"><Download size={17} /> Unduh versi</a>
        {permitted(file, 'W') && <RestoreButtons active={action.selected === version.id} busy={action.busy}
          onSelect={() => action.select(version.id)} onCancel={() => action.select(undefined)}
          onRestore={() => void action.restore('/files/versions/restore', { path: file.path, version: version.id })} />}
      </li>)}</ul>}
  </>
}
