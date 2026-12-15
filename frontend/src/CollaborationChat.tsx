import { ExternalLink, Paperclip, Send, Video } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAccountQuery } from './account'
import { RequestState } from './CloudFiles'
import { PeopleSearch, useCollaborationAction } from './CollaborationControls'
import { COLLAB, queryLink, roomHref, roomRoute, type Message, type Room } from './CollaborationTypes'
import { filePath, type FileListing } from './api'
import { FolderPicker, permitted } from './FolderPicker'
import { Dialog } from './ui'

const timeFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'short', timeStyle: 'short' })

export function ChatPanel({ room, title }: { room: string; title: string }) {
  const messages = useAccountQuery<Message[]>(roomRoute(room), true, 5000)
  const { busy, error, run } = useCollaborationAction()
  const [message, setMessage] = useState('')
  const [sharing, setSharing] = useState(false)
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (await run(roomRoute(room), { message })) setMessage('')
  }

  return <section className="box collab-panel" aria-label={title}>
    <div className="section-heading collab-panel-head">
      <h2>{title}</h2>
      <div className="action-bar">
        <button className="button" onClick={() => setSharing(true)}><Paperclip size={17} /> Bagikan berkas</button>
        <a className="button" href={roomHref(room)} target="_blank" rel="noreferrer"><Video size={18} /> Buka rapat di Talk</a>
      </div>
    </div>
    {messages.isError || !messages.data ? <RequestState error={messages.error} retry={() => void messages.refetch()} /> :
      messages.data.length === 0 ? <p className="collab-note">Belum ada pesan. Mulai percakapan dari kolom di bawah.</p> :
        <ol className="chat-thread" aria-label="Riwayat pesan">{messages.data.map((item) => <li
          className="chat-line" data-own={item.own || undefined} data-system={item.system || undefined} key={item.id}>
          <div className="chat-bubble">
            <small>{item.own ? 'Anda' : item.author || 'Nextcloud'}{item.timestamp > 0 && <> · {timeFormat.format(item.timestamp * 1000)}</>}</small>
            <p>{item.message}</p>
            {item.file_id && <a className="text-link" href={'/index.php/f/' + item.file_id} target="_blank" rel="noreferrer">Buka berkas</a>}
          </div>
        </li>)}</ol>}
    <form className="collab-search chat-form" onSubmit={(event) => void send(event)}>
      <label className="field-label">Pesan
        <textarea value={message} onChange={(event) => setMessage(event.target.value)} maxLength={2000}
          placeholder="Tulis pesan…" rows={2} required disabled={busy} />
      </label>
      <button className="button secondary" disabled={busy || !message.trim()}><Send size={18} /> {busy ? 'Mengirim…' : 'Kirim'}</button>
    </form>
    {error && <p className="feedback-error" role="alert">{error}</p>}
    {sharing && <ShareToRoom room={room} onClose={() => setSharing(false)} />}
  </section>
}

function ShareToRoom({ room, onClose }: { room: string; onClose: () => void }) {
  const [path, setPath] = useState('')
  const [selection, setSelection] = useState('')
  const folder = useAccountQuery<FileListing>(filePath('/files', path))
  const action = useCollaborationAction()
  const options = folder.data?.files.filter((file) => !file.is_folder && permitted(file, 'R')) ?? []
  async function share(target: string) {
    if (await action.run('/shares/create', { path: target, kind: 'room', recipient: room })) onClose()
  }
  return <Dialog title="Bagikan file atau folder" onClose={() => { if (!action.busy) onClose() }}>
    <FolderPicker path={path} onChange={(next) => { setPath(next); setSelection('') }} disabled={action.busy} />
    <label className="field-label">File di folder ini
      <select value={selection} onChange={(event) => setSelection(event.target.value)} disabled={action.busy}>
        <option value="">{options.length ? 'Pilih file' : 'Tidak ada file yang bisa dibagikan'}</option>
        {options.map((file) => <option key={file.path} value={file.path}>{file.name}</option>)}
      </select>
    </label>
    {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
    <div className="action-bar">
      {path && permitted(folder.data?.folder, 'R') && <button className="button" disabled={action.busy}
        onClick={() => void share(path)}>Bagikan folder ini</button>}
      <button className="button secondary" disabled={action.busy || !selection} onClick={() => void share(selection)}>Bagikan file</button>
    </div>
  </Dialog>
}

export function MessagesPage() {
  const [params, setParams] = useSearchParams()
  const rooms = useAccountQuery<Room[]>(COLLAB + '/rooms', true, 20000)
  const action = useCollaborationAction()
  const current = rooms.data?.find((room) => room.id === params.get('room'))
  const [finding, setFinding] = useState(false)
  return <>
    <div className="section-heading page-heading"><h1>Pesan dan kontak</h1></div>
    <div className="collab-layout">
      <section className="box collab-panel" aria-labelledby="contacts-title">
        <div className="section-heading collab-panel-head">
          <h2 id="contacts-title">Percakapan</h2>
          <button className="button" aria-expanded={finding} onClick={() => setFinding(!finding)}>Cari kontak</button>
        </div>
        {finding && <PeopleSearch label="Nama atau ID akun Nextcloud" actionLabel="Mulai pesan" busy={action.busy}
          onSelect={(person) => void action.run<Room>(COLLAB + '/rooms/direct', { user_id: person.id }).then((room) => {
            if (room) {
              setParams({ room: room.id })
              setFinding(false)
            }
          })} />}
        {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
        {rooms.isError || !rooms.data ? <RequestState error={rooms.error} retry={() => void rooms.refetch()} /> :
          rooms.data.length ? <ul className="collab-room-list">{rooms.data.map((room) => <li key={room.id}>
            <Link to={queryLink('/collaboration/messages', 'room', room.id)}
              aria-current={room.id === current?.id ? 'location' : undefined}>
              <span>{room.name}</span>{room.unread > 0 && <small>{room.unread} baru</small>}
            </Link>
          </li>)}</ul> : <p className="collab-note">Cari akun untuk memulai percakapan pribadi.</p>}
        <a className="button" href="/index.php/apps/contacts/" target="_blank" rel="noreferrer">
          <ExternalLink size={17} /> Buka buku alamat
        </a>
      </section>
      {current ? <ChatPanel key={current.id} room={current.id} title={current.name} /> :
        <section className="box collab-panel"><p>Pilih percakapan atau cari kontak untuk mengirim pesan.</p></section>}
    </div>
  </>
}
