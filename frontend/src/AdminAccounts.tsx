import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAccount, useAccountQuery, useFileMutation } from './account'
import { errorMessage } from './api'
import { RequestState } from './CloudFiles'
import { Dialog } from './ui'

type ManagedAccount = { id: string; display_name: string; email: string; groups: string[] | null; enabled: boolean | null }
type AccountPage = { accounts: ManagedAccount[]; next_offset: number | null }
type Operation = 'create' | 'update' | 'enable' | 'disable' | 'delete' | 'add_group' | 'remove_group'
type Task = { operation: 'create'; target?: undefined } | { operation: Exclude<Operation, 'create'>; target: ManagedAccount }

const labels: Record<Operation, string> = {
  create: 'Buat akun',
  update: 'Edit akun',
  enable: 'Aktifkan',
  disable: 'Nonaktifkan',
  delete: 'Hapus akun',
  add_group: 'Tambahkan ke grup',
  remove_group: 'Keluarkan dari grup',
}

function AccountForm({ task, onClose, onSaved }: { task: Task; onClose: () => void; onSaved: () => void }) {
  const { account } = useAccount()
  const { mutate } = useFileMutation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const { operation, target } = task
  const groups = useAccountQuery<{ groups: string[] }>('/admin/groups', operation === 'add_group')
  const choices = operation === 'add_group'
    ? groups.data?.groups.filter(group => !target.groups?.includes(group))
    : target?.groups?.filter(group => target.id !== account.user.id || group !== 'admin')
  const groupAction = operation === 'add_group' || operation === 'remove_group'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const value = (name: string) => String(fields.get(name) ?? '')
    const confirmation = { admin_password: value('admin_password') }
    setBusy(true)
    setError(undefined)
    const password = form.elements.namedItem('admin_password')
    if (password instanceof HTMLInputElement) password.value = ''
    try {
      if (operation === 'create') {
        await mutate('/admin/accounts/create', {
          ...confirmation, id: value('id').trim(), display_name: value('display_name'),
          email: value('email'), password: value('password'),
        })
      } else if (operation === 'update') {
        const profile = {
          ...(value('display_name') !== target.display_name && { display_name: value('display_name') }),
          ...(value('email') !== target.email && { email: value('email') }),
          ...(value('quota').trim() && { quota: value('quota') }),
          ...(value('password') && { password: value('password') }),
        }
        if (!Object.keys(profile).length) {
          setError('Ubah minimal satu isian akun.')
          return
        }
        await mutate('/admin/accounts/update', { ...confirmation, id: target.id, ...profile })
      } else {
        await mutate('/admin/accounts/action', {
          ...confirmation, id: target.id, action: operation,
          ...(groupAction && { group: value('group') }),
          ...(operation === 'delete' && { confirm_id: value('confirm_id') }),
        })
      }
      onSaved()
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  return <Dialog title={labels[operation]} onClose={() => { if (!busy) onClose() }}>
    {target && <p>{target.display_name} ({target.id})</p>}
    {error && <p role="alert" className="feedback-error">{error}</p>}
    <form onSubmit={submit} autoComplete="off">
      {operation === 'create' && <label className="field-label">ID pengguna
        <input name="id" pattern="[A-Za-z0-9_.@+\\-]{1,64}" maxLength={64} required />
      </label>}
      {(operation === 'create' || operation === 'update') && <>
        <label className="field-label">Nama tampilan
          <input name="display_name" defaultValue={target?.display_name} maxLength={254} required={operation === 'update'} />
        </label>
        <label className="field-label">Email
          <input name="email" type="email" defaultValue={target?.email} maxLength={254} />
        </label>
        {operation === 'update' && <label className="field-label">Kuota baru
          <input name="quota" placeholder="Contoh 10 GB atau default" maxLength={254} />
        </label>}
        {target?.id !== account.user.id && <label className="field-label">Kata sandi baru
          <input name="password" type="password" autoComplete="new-password" maxLength={1024} required={operation === 'create'} />
        </label>}
      </>}
      {groupAction && <>
        {operation === 'add_group' && !choices && <RequestState error={groups.error} retry={() => void groups.refetch()} />}
        {choices?.length === 0 && <p>Tidak ada grup yang dapat dipilih.</p>}
        {!!choices?.length && <label className="field-label">Grup Nextcloud
          <select name="group" defaultValue="" required>
            <option value="" disabled>Pilih grup</option>
            {choices.map(group => <option key={group} value={group}>{group === 'admin' ? 'admin · Administrator' : group}</option>)}
          </select>
        </label>}
      </>}
      {operation === 'delete' && <>
        <p>Penghapusan akun dan file yang dimilikinya bersifat permanen.</p>
        <label className="field-label">Ketik ID akun untuk mengonfirmasi<input name="confirm_id" required /></label>
      </>}
      <label className="field-label">Kata sandi admin saat ini
        <input name="admin_password" type="password" autoComplete="current-password" maxLength={1024} required />
      </label>
      <div className="action-bar">
        <button type="submit" className={operation === 'delete' ? 'button danger' : 'button secondary'}
          disabled={busy || (groupAction && !choices?.length)}>{busy ? 'Memproses…' : labels[operation]}</button>
        <button type="button" className="button" disabled={busy} onClick={onClose}>Batal</button>
      </div>
    </form>
  </Dialog>
}

export function AdminAccounts() {
  const { account } = useAccount()
  const [input, setInput] = useState('')
  const [filter, setFilter] = useState({ search: '', offset: 0 })
  const [task, setTask] = useState<Task>()
  const [message, setMessage] = useState('')
  const query = useAccountQuery<AccountPage>('/admin/accounts?' + new URLSearchParams({
    search: filter.search, offset: String(filter.offset),
  }))

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFilter({ search: input.trim(), offset: 0 })
  }

  return <section className="box settings-panel admin-accounts">
    <Link className="text-link" to="/settings">Kembali ke pengaturan</Link>
    <h1>Kelola akun Nextcloud</h1>
    <div className="action-bar">
      <button className="button secondary" onClick={() => setTask({ operation: 'create' })}>Buat akun</button>
      <a className="button" href="/index.php/settings/users" target="_blank" rel="noopener noreferrer">Buka panel Nextcloud</a>
    </div>
    <form onSubmit={search} className="action-bar">
      <label className="field-label">Cari akun<input type="search" value={input} onChange={event => setInput(event.target.value)} maxLength={100} /></label>
      <button className="button" type="submit">Cari</button>
    </form>
    {message && <p role="status">{message}</p>}
    {query.isError || !query.data
      ? <RequestState error={query.error} retry={() => void query.refetch()} />
      : <>
        {query.data.accounts.length === 0 && <p>Tidak ada akun pada halaman ini.</p>}
        <ul className="admin-account-list">
          {query.data.accounts.map(target => <li key={target.id}>
            <strong>{target.display_name}</strong>
            <p>{target.id}{target.email && <> · {target.email}</>}</p>
            <p>{target.groups === null ? 'Peran tidak tersedia' : target.groups.includes('admin') ? 'Administrator' : 'Pengguna'}
              {' · '}{target.enabled === null ? 'Status tidak tersedia' : target.enabled ? 'Aktif' : 'Nonaktif'}</p>
            {!!target.groups?.length && <p>Grup {target.groups.join(', ')}</p>}
            {target.groups !== null && <div className="action-bar">
              <button className="button" onClick={() => setTask({ operation: 'update', target })}>Edit akun</button>
              <button className="button" onClick={() => setTask({ operation: 'add_group', target })}>Tambah grup</button>
              {target.groups.some(group => target.id !== account.user.id || group !== 'admin') &&
                <button className="button" onClick={() => setTask({ operation: 'remove_group', target })}>Keluarkan dari grup</button>}
              {target.id !== account.user.id && <>
                {target.enabled !== null && <button className="button" onClick={() => setTask({ operation: target.enabled ? 'disable' : 'enable', target })}>
                  {target.enabled ? 'Nonaktifkan' : 'Aktifkan'}
                </button>}
                <button className="button danger" onClick={() => setTask({ operation: 'delete', target })}>Hapus</button>
              </>}
            </div>}
          </li>)}
        </ul>
        {(filter.offset > 0 || query.data.next_offset !== null) && <div className="action-bar">
          <button className="button" disabled={filter.offset === 0}
            onClick={() => setFilter({ ...filter, offset: Math.max(0, filter.offset - 25) })}>Sebelumnya</button>
          <button className="button" disabled={query.data.next_offset === null}
            onClick={() => setFilter({ ...filter, offset: query.data?.next_offset ?? filter.offset })}>Berikutnya</button>
        </div>}
      </>}
    {task && <AccountForm task={task} onClose={() => setTask(undefined)} onSaved={() => {
      setTask(undefined)
      setMessage('Perubahan akun berhasil disimpan di Nextcloud.')
      void query.refetch()
    }} />}
  </section>
}
