import { CalendarDays, ClipboardList, Folder, MessageSquare, Plus, Users } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAccount, useAccountQuery } from './account'
import { filePath } from './api'
import { RequestState } from './CloudFiles'
import { ChatPanel } from './CollaborationChat'
import { PeopleSearch, useCollaborationAction } from './CollaborationControls'
import { COLLAB, queryLink, roles, teamKinds, teamRoute, type Room, type Team, type TeamDetails } from './CollaborationTypes'
import { TeamTasks } from './TeamTasks'
import { Dialog } from './ui'

function TeamForm({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const action = useCollaborationAction()
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const team = await action.run<Team>(COLLAB + '/teams', {
      name: data.get('name'), kind: data.get('kind'), description: data.get('description'),
    })
    if (team) onCreated(team.id)
  }
  return <Dialog title="Buat tim" onClose={() => { if (!action.busy) onClose() }}>
    <form className="collab-form" onSubmit={(event) => void create(event)}>
      <label className="field-label">Nama tim<input name="name" minLength={2} maxLength={60} required autoFocus /></label>
      <label className="field-label">Jenis tim<select name="kind" defaultValue="project">
        {Object.entries(teamKinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className="field-label">Tujuan tim<textarea name="description" maxLength={500} rows={3} /></label>
      {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
      <button className="button secondary" disabled={action.busy}>{action.busy ? 'Membuat…' : 'Buat tim'}</button>
    </form>
  </Dialog>
}

const teamTabs = [
  { id: 'members', label: 'Anggota', icon: Users },
  { id: 'chat', label: 'Percakapan', icon: MessageSquare },
  { id: 'tasks', label: 'Tugas', icon: ClipboardList },
  { id: 'agenda', label: 'Jadwal', icon: CalendarDays },
] as const

function TeamMembers({ team }: { team: TeamDetails }) {
  const { account } = useAccount()
  const action = useCollaborationAction()
  const [finding, setFinding] = useState(false)
  const [confirm, setConfirm] = useState<string>()
  const canManage = team.role === 'owner' || team.role === 'admin'
  const manageable = (person: TeamDetails['members'][number]) => canManage && person.role !== 'owner'
    && person.user_id !== account.user.id && (team.role === 'owner' || person.role !== 'admin') && person.local_user
  return <section className="box collab-panel">
    <div className="section-heading collab-panel-head">
      <h2>Anggota tim</h2>
      {(canManage || team.role === 'moderator') && <button className="button" aria-expanded={finding}
        onClick={() => setFinding(!finding)}><Plus size={17} /> Tambah anggota</button>}
    </div>
    {finding && <PeopleSearch label="Nama atau ID calon anggota" actionLabel="Tambahkan" busy={action.busy}
      exclude={new Set(team.members.map((person) => person.user_id))}
      onSelect={(person) => void action.run(teamRoute(team.id) + '/members', { user_id: person.id })} />}
    {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
    <ul className="history-list">{team.members.map((person) => <li className="history-item" key={person.id}>
      <div className="history-copy"><strong>{person.name}</strong><small>{roles[person.role]}</small></div>
      {manageable(person) && <div className="action-bar">
        {person.role !== 'invited' && <select aria-label={`Peran ${person.name}`} value={person.role} disabled={action.busy}
          onChange={(event) => void action.run(teamRoute(team.id) + '/members/' + encodeURIComponent(person.id) + '/role',
            { role: event.target.value })}>
          <option value="member">Anggota</option><option value="moderator">Moderator</option>
          {team.role === 'owner' && <option value="admin">Admin</option>}
        </select>}
        {confirm === person.id ? <>
          <button className="button" onClick={() => setConfirm(undefined)}>Batal</button>
          <button className="button danger" disabled={action.busy} onClick={() => void action.run(
            teamRoute(team.id) + '/members/' + encodeURIComponent(person.id) + '/remove',
          ).then((result) => { if (result) setConfirm(undefined) })}>Konfirmasi keluarkan</button>
        </> : <button className="button" onClick={() => setConfirm(person.id)}>Keluarkan</button>}
      </div>}
    </li>)}</ul>
  </section>
}

function TeamRoom({ team }: { team: TeamDetails }) {
  const action = useCollaborationAction()
  if (team.room) return <ChatPanel room={team.room} title={team.name} />
  const canCreate = team.role === 'owner' || team.role === 'admin'
  return <section className="box collab-panel">
    <h2>Percakapan tim</h2>
    <p>{canCreate ? 'Buat ruang Talk untuk pesan dan rapat anggota tim.' : 'Admin atau pemilik tim dapat menyiapkan ruang percakapan.'}</p>
    {canCreate && <button className="button secondary" disabled={action.busy} onClick={() =>
      void action.run<Room>(teamRoute(team.id) + '/room')}>{action.busy ? 'Menyiapkan…' : 'Buat ruang percakapan'}</button>}
    {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
  </section>
}

function TeamSpace({ teamId }: { teamId: string }) {
  const details = useAccountQuery<TeamDetails>(teamRoute(teamId))
  const folder = useAccountQuery<{ path: string | null }>(teamRoute(teamId) + '/folder', Boolean(details.data))
  const [tab, setTab] = useState<(typeof teamTabs)[number]['id']>('members')
  if (details.isError || !details.data) return <div className="box collab-panel">
    <RequestState error={details.error} retry={() => void details.refetch()} />
  </div>
  const team = details.data
  return <div className="collab-workspace">
    <section className="box collab-panel">
      <div className="section-heading collab-panel-head"><h2>{team.name}</h2><span>{roles[team.role]}</span></div>
      {team.description && <p className="collab-note">{team.description}</p>}
      <div className="action-bar collab-team-actions" role="group" aria-label="Ruang kerja tim">
        {teamTabs.map(({ label, id, icon: Icon }) => <button className="button" aria-pressed={tab === id} key={id}
          onClick={() => setTab(id)}><Icon size={18} /> {label}</button>)}
        {folder.data?.path && <Link className="button" to={filePath('/files', folder.data.path)}>
          <Folder size={18} /> Folder tim
        </Link>}
        <Link className="button" to="/files"><Folder size={18} /> Bagikan dari File Saya</Link>
      </div>
    </section>
    {tab === 'members' && <TeamMembers team={team} />}
    {tab === 'chat' && <TeamRoom team={team} />}
    {(tab === 'tasks' || tab === 'agenda') && <TeamTasks team={team} agenda={tab === 'agenda'} />}
  </div>
}

export function TeamsPage() {
  const teams = useAccountQuery<Team[]>(COLLAB + '/teams')
  const [params, setParams] = useSearchParams()
  const [creating, setCreating] = useState(false)
  const selection = params.get('team')
  const current = teams.data?.find((team) => team.id === selection)
  const action = useCollaborationAction()
  return <>
    <div className="section-heading page-heading collab-team-heading"><h1>Tim dan organisasi</h1>
      <button className="button secondary" onClick={() => setCreating(true)}><Plus size={18} /> Buat tim</button>
    </div>
    <div className="collab-layout">
      <section className="box collab-panel">
        <h2>Tim saya</h2>
        {teams.isError || !teams.data ? <RequestState error={teams.error} retry={() => void teams.refetch()} /> :
          teams.data.length === 0 ? <p>Tim yang Anda buat atau ikuti akan muncul di sini.</p> :
            <ul className="collab-room-list">{teams.data.map((team) => <li key={team.id}>
              <Link to={queryLink('/collaboration', 'team', team.id)} aria-current={selection === team.id ? 'location' : undefined}>
                <span>{team.name}</span><small>{team.kind === 'general' ? 'Tim' : teamKinds[team.kind]}</small>
              </Link>
              {team.role === 'invited' && <button className="button" disabled={action.busy}
                onClick={() => void action.run(teamRoute(team.id) + '/join')}>Terima undangan</button>}
            </li>)}</ul>}
        {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
      </section>
      {selection && current?.role !== 'invited' ? <TeamSpace key={selection} teamId={selection} /> :
        <section className="box collab-panel"><p>Buka tim untuk melihat anggota, percakapan, tugas, dan jadwal.</p></section>}
    </div>
    {creating && <TeamForm onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setParams({ team: id }) }} />}
  </>
}
