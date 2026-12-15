import { Search } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAccountQuery } from './account'
import { API, filePath, type FileNode } from './api'
import { CloudFileList, RequestState, ViewSwitch } from './CloudFiles'
import { useAppearance } from './store'

export function SearchPage({ onPreview }: { onPreview: (file: FileNode) => void }) {
  const [params, setParams] = useSearchParams()
  const term = (params.get('q') ?? '').trim().slice(0, 120)
  const query = useAccountQuery<FileNode[]>('/files/search?' + new URLSearchParams({ q: term }), term.length >= 2)
  const view = useAppearance((state) => state.view)
  return <>
    <div className="section-heading page-heading"><h1>Cari file</h1><ViewSwitch /></div>
    <form className="file-toolbar feature-search" onSubmit={(event) => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      const value = String(data.get('q') ?? '').trim()
      if (value.length >= 2) setParams({ q: value })
    }}>
      <label className="field-label">Nama file atau folder
        <input name="q" type="search" defaultValue={term} key={term} minLength={2} maxLength={120} required />
      </label>
      <button className="button secondary"><Search size={18} /> Cari</button>
    </form>
    {term.length >= 2 && <section className="box file-box" aria-label="Hasil pencarian">
      {query.isError || !query.data
        ? <RequestState error={query.error} retry={() => void query.refetch()} />
        : <>
          {query.data.length === 100 && <p className="feedback">Menampilkan 100 hasil pertama. Persempit kata pencarian untuk menemukan item lain.</p>}
          <CloudFileList files={query.data} onPreview={onPreview} view={view} showLocation />
        </>}
    </section>}
  </>
}

export function RecentPage({ onPreview }: { onPreview: (file: FileNode) => void }) {
  const query = useAccountQuery<FileNode[]>('/files/recent')
  const view = useAppearance((state) => state.view)
  return <>
    <div className="section-heading page-heading"><h1>Terakhir diubah</h1><ViewSwitch /></div>
    <div className="box file-box">{query.isError || !query.data
      ? <RequestState error={query.error} retry={() => void query.refetch()} />
      : <CloudFileList files={query.data} onPreview={onPreview} view={view} showLocation />}</div>
  </>
}

const textMime = new Set(['text/plain', 'text/markdown', 'text/csv', 'application/json'])
const imageMime = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'])

export function previewKind(file: FileNode) {
  if (file.is_folder || file.hide_download || !file.permissions?.includes('G')) return null
  const mime = (file.mime_type ?? '').split(';', 1)[0].trim().toLowerCase()
  if (textMime.has(mime) && (file.size ?? 0) <= 512 * 1024) return 'text'
  if (imageMime.has(mime) && (file.size ?? 0) <= 8 * 1024 * 1024) return 'image'
  return null
}

export function ContentPreview({ file }: { file: FileNode }) {
  const route = filePath('/files/preview', file.path)
  const kind = previewKind(file)
  const text = useAccountQuery<{ text: string }>(route, kind === 'text')
  const [imageError, setImageError] = useState(false)
  if (!kind || imageError) return <p>Pratinjau tidak tersedia untuk file ini.</p>
  if (kind === 'image') return <img className="content-preview-image" src={API + route + '&' + new URLSearchParams({ etag: file.etag ?? '' })}
    alt={file.name} onError={() => setImageError(true)} />
  if (text.isError || !text.data) return <RequestState error={text.error} retry={() => void text.refetch()} />
  return <pre className="content-preview-text">{text.data.text || 'File kosong.'}</pre>
}
