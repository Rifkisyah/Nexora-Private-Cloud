import { CalendarDays, ExternalLink, Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useAccountQuery } from './account'
import { RequestState } from './CloudFiles'
import { useCollaborationAction } from './CollaborationControls'
import { COLLAB, teamRoute, type Board, type Card, type Stack, type TeamDetails } from './CollaborationTypes'

const dueFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const dateLabel = (date: string) => date && Number.isFinite(Date.parse(date)) ? dueFormat.format(new Date(date)) : ''

function TaskList({ stack, stacks, board, move }: {
  stack: Stack; stacks: Stack[]; board: Board; move: boolean
}) {
  const action = useCollaborationAction()
  return <section className="collab-task-column">
    <h3>{stack.title}</h3>
    {stack.cards.length === 0 ? <p className="collab-note">Belum ada item.</p> :
      <ul className="collab-list">{(move ? stack.cards : [...stack.cards].sort((a, b) => a.due.localeCompare(b.due))).map((card) => <TaskCard key={card.id}
        card={card} stack={stack} stacks={stacks} board={board} action={action} move={move} />)}</ul>}
    {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
  </section>
}

function TaskCard({ card, stack, stacks, board, action, move }: {
  card: Card; stack: Stack; stacks: Stack[]; board: Board; action: ReturnType<typeof useCollaborationAction>; move: boolean
}) {
  return <li className="collab-task">
    <strong>{card.title}</strong>
    {card.description && <p>{card.description}</p>}
    {dateLabel(card.due) && <small><CalendarDays size={15} /> {dateLabel(card.due)}</small>}
    {card.assignees.length > 0 && <small>Penanggung jawab {card.assignees.join(', ')}</small>}
    {move && stacks.length > 1 && <label className="field-label">Pindah status
      <select aria-label={'Pindah status ' + card.title} value={stack.id} disabled={action.busy}
        onChange={(event) => void action.run(COLLAB + `/boards/${board.id}/stacks/${stack.id}/cards/${card.id}/move`,
          { stack_id: Number(event.target.value) })}>
        {stacks.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>
    </label>}
  </li>
}

function BoardView({ board, team, agenda }: { board: Board; team: TeamDetails; agenda: boolean }) {
  const stacks = useAccountQuery<Stack[]>(COLLAB + `/boards/${board.id}/stacks`)
  const action = useCollaborationAction()
  const [editing, setEditing] = useState(false)
  const visible = stacks.data?.filter((stack) => (stack.title === 'Agenda') === agenda) ?? []
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const due = String(data.get('due') || '')
    const assignee = String(data.get('assignee') || '')
    if (await action.run(COLLAB + `/boards/${board.id}/stacks/${data.get('stack')}/cards`, {
      title: String(data.get('title') ?? ''), description: String(data.get('description') ?? ''),
      due: due ? new Date(due).toISOString() : null, assignee: assignee || null,
    })) {
      form.reset()
      setEditing(false)
    }
  }
  return <section className="box collab-panel">
    <div className="section-heading collab-panel-head">
      <h2>{agenda ? 'Agenda tim' : 'Papan tugas'}</h2>
      <div className="action-bar">
        <a className="button" href={'/index.php/apps/deck/#/board/' + board.id} target="_blank" rel="noreferrer">
          <ExternalLink size={16} /> Buka Deck
        </a>
        {agenda && <a className="button" href="/index.php/apps/calendar/" target="_blank" rel="noreferrer">
          <CalendarDays size={17} /> Buka Calendar
        </a>}
        {visible.length > 0 && <button className="button secondary" aria-expanded={editing} onClick={() => setEditing(!editing)}>
          <Plus size={17} /> {agenda ? 'Tambah agenda' : 'Tambah tugas'}
        </button>}
      </div>
    </div>
    {editing && <form className="collab-form" onSubmit={(event) => void create(event)}>
      <label className="field-label">{agenda ? 'Judul agenda' : 'Judul tugas'}<input name="title" required maxLength={120} /></label>
      <label className="field-label">Catatan<textarea name="description" maxLength={2000} rows={2} /></label>
      <label className="field-label">{agenda ? 'Waktu agenda' : 'Batas waktu'}<input type="datetime-local" name="due" required={agenda} /></label>
      <label className="field-label">Penanggung jawab<select name="assignee" defaultValue="">
        <option value="">Pilih jika diperlukan</option>
        {team.members.filter((person) => person.local_user && person.role !== 'invited')
          .map((person) => <option key={person.id} value={person.user_id}>{person.name}</option>)}
      </select></label>
      {agenda ? <input type="hidden" name="stack" value={visible[0]?.id ?? ''} /> :
        <label className="field-label">Status awal<select name="stack" required>
          {visible.map((stack) => <option key={stack.id} value={stack.id}>{stack.title}</option>)}
        </select></label>}
      <button className="button secondary" disabled={action.busy}>Simpan {agenda ? 'agenda' : 'tugas'}</button>
    </form>}
    {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
    {stacks.isError || !stacks.data ? <RequestState error={stacks.error} retry={() => void stacks.refetch()} /> :
      visible.length ? <div className="collab-board">{visible.map((stack) => <TaskList key={stack.id}
        stack={stack} stacks={visible} board={board} move={!agenda} />)}</div> :
        <p className="collab-note">{agenda ? 'Buat kolom Agenda di Deck untuk mengatur jadwal dari Nexora.' : 'Buat kolom tugas di Deck untuk memulai.'}</p>}
  </section>
}

export function TeamTasks({ team, agenda }: { team: TeamDetails; agenda: boolean }) {
  const boards = useAccountQuery<Board[]>(teamRoute(team.id) + '/boards')
  const action = useCollaborationAction()
  return <>
    {boards.isError || !boards.data ? <div className="box collab-panel">
      <RequestState error={boards.error} retry={() => void boards.refetch()} />
    </div> : boards.data.length === 0 ? <section className="box collab-panel">
      <h2>{agenda ? 'Agenda tim' : 'Papan tugas'}</h2>
      <p>Siapkan papan tim agar anggota bisa menerima tugas dan melihat jadwal.</p>
      {(team.role === 'admin' || team.role === 'owner') && <button className="button secondary" disabled={action.busy}
        onClick={() => void action.run(teamRoute(team.id) + '/boards')}>{action.busy ? 'Menyiapkan…' : 'Siapkan papan tim'}</button>}
      {agenda && <a className="button" href="/index.php/apps/calendar/" target="_blank" rel="noreferrer">Buka Calendar</a>}
      {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
    </section> : boards.data.map((board) => <BoardView key={board.id + ':' + agenda} board={board} team={team} agenda={agenda} />)}
  </>
}
