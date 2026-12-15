import { Folder, Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useAccountQuery, useFileMutation } from './account'
import { errorMessage, filePath, type FileListing, type FileNode } from './api'

export const joinPath = (folder: string, name: string) => folder ? folder + '/' + name : name
export const parentPath = (path: string) => path.split('/').slice(0, -1).join('/')
export const permitted = (node: FileNode | null | undefined, permission: string) =>
  node?.permissions?.includes(permission) === true

export function validName(name: string) {
  return name.trim().length > 0 && name !== '.' && name !== '..' &&
    !/[\/\\\x00-\x1f\x7f]/.test(name) && new TextEncoder().encode(name).length <= 255
}

export function FolderPicker({ path, onChange, excluded, disabled }: {
  path: string
  onChange: (path: string, node?: FileNode | null) => void
  excluded?: string
  disabled?: boolean
}) {
  const query = useAccountQuery<FileListing>(filePath('/files', path))
  const { mutate, invalidate } = useFileMutation()
  const [search, setSearch] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const folders = (query.data?.files ?? []).filter((node) => node.is_folder &&
    node.name.toLocaleLowerCase('id').includes(search.trim().toLocaleLowerCase('id')))
  const parts = path ? path.split('/') : []

  function navigate(next: string, node?: FileNode | null) {
    setSearch('')
    setName('')
    setError('')
    onChange(next, node)
  }

  async function create(event: FormEvent) {
    event.preventDefault()
    if (creating || !validName(name)) return
    setCreating(true)
    setError('')
    try {
      const target = joinPath(path, name)
      await mutate('/files/mkdir', { path: target })
      void invalidate()
      navigate(target)
    } catch (problem) {
      setError(errorMessage(problem))
    } finally {
      setCreating(false)
    }
  }

  return <fieldset className="folder-picker" disabled={disabled || creating}>
    <legend>Folder tujuan</legend>
    <nav className="breadcrumbs" aria-label="Lokasi tujuan">
      <button type="button" className="text-link" onClick={() => navigate('')}>File Saya</button>
      {parts.map((part, index) => {
        const prefix = parts.slice(0, index + 1).join('/')
        return <button type="button" key={prefix} className="text-link" onClick={() => navigate(prefix)}
          aria-current={prefix === path ? 'location' : undefined}>{part}</button>
      })}
    </nav>
    {query.isError ? <p role="alert">{errorMessage(query.error)} <button type="button" className="button"
      onClick={() => void query.refetch()}>Coba lagi</button></p>
      : !query.data ? <p role="status">Memuat folder…</p>
      : <>
        <label className="search-field"><input value={search} onChange={(event) => setSearch(event.target.value)}
          placeholder="Cari nama folder" aria-label="Cari folder tujuan" /></label>
        <ul className="destination-list">
          {folders.map((folder) => <li key={folder.path}>
            <button type="button" className="file-entry" disabled={folder.path === excluded}
              onClick={() => navigate(folder.path, folder)}><Folder size={18} />{folder.name}</button>
          </li>)}
        </ul>
        {!folders.length && <p>Tidak ada folder yang cocok.</p>}
        {permitted(query.data.folder, 'K') && <form className="inline-form" onSubmit={(event) => void create(event)}>
          <label className="search-field"><input value={name} aria-label="Nama folder tujuan baru"
            placeholder="Folder baru" onChange={(event) => setName(event.target.value)} /></label>
          <button className="button" disabled={!validName(name)}><Plus size={17} /> Buat</button>
        </form>}
      </>}
    {error && <p role="alert">{error}</p>}
  </fieldset>
}
