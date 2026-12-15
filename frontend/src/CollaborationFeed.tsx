import { Bell, ExternalLink, History } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { useAccount, useAccountQuery } from './account'
import { RequestState } from './CloudFiles'
import { useCollaborationAction } from './CollaborationControls'
import { COLLAB, type FeedItem } from './CollaborationTypes'

const dates = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const navigation = [
  { to: '/collaboration', label: 'Tim' },
  { to: '/collaboration/messages', label: 'Pesan dan kontak' },
  { to: '/collaboration/notifications', label: 'Notifikasi' },
]

const activityKeyPrefix = 'nexora.activity-seen.'
const activitySeenEvent = 'nexora:activity-seen'

function readActivity(key: string) {
  try {
    return Math.max(0, Number(localStorage.getItem(key)) || 0)
  } catch {
    return 0
  }
}

function useActivityCount() {
  const { account } = useAccount()
  const activity = useAccountQuery<FeedItem[]>(COLLAB + '/activity', true, 30000)
  const key = activityKeyPrefix + account.user.id
  const [seen, setSeen] = useState(() => readActivity(key))

  useEffect(() => {
    const update = () => setSeen((value) => Math.max(value, readActivity(key)))
    window.addEventListener('storage', update)
    window.addEventListener(activitySeenEvent, update)
    return () => {
      window.removeEventListener('storage', update)
      window.removeEventListener(activitySeenEvent, update)
    }
  }, [key])

  const latest = Math.max(0, ...(activity.data ?? []).map((item) => item.id))
  const count = (activity.data ?? []).filter((item) => item.id > seen).length
  return { count, latest, seen, key, setSeen }
}

export function CollaborationLayout() {
  return <>
    <nav className="collab-tabs" aria-label="Ruang kolaborasi">
      {navigation.map(({ to, label }) => <NavLink className="button" to={to} end key={to}>{label}</NavLink>)}
    </nav>
    <Outlet />
  </>
}

export function NotificationsButton() {
  const query = useAccountQuery<FeedItem[]>(COLLAB + '/notifications', true, 30000)
  const activity = useActivityCount()
  const count = (query.data?.length ?? 0) + activity.count
  return <Link className="icon-button collab-bell" to="/collaboration/notifications"
    aria-label={count ? `Notifikasi, ${count} baru` : 'Notifikasi'}>
    <Bell size={19} aria-hidden="true" />
    {count > 0 && <span className="collab-badge" aria-hidden="true">{count > 9 ? '9+' : count}</span>}
  </Link>
}

export function NotificationsPage() {
  const [activity, setActivity] = useState(false)
  const query = useAccountQuery<FeedItem[]>(COLLAB + (activity ? '/activity' : '/notifications'), true, 30000)
  const action = useCollaborationAction()
  const { latest, seen, key, setSeen } = useActivityCount()
  useEffect(() => {
    if (!activity || latest <= seen) return
    setSeen(latest)
    try {
      localStorage.setItem(key, String(Math.max(latest, readActivity(key))))
      window.dispatchEvent(new Event(activitySeenEvent))
    } catch {
      // Keep the current tab's indicator usable if storage is unavailable.
    }
  }, [activity, key, latest, seen, setSeen])
  return <>
    <div className="section-heading page-heading"><h1>Notifikasi</h1></div>
    <div className="collab-tabs" role="group" aria-label="Jenis pemberitahuan">
      <button className="button" aria-pressed={!activity} onClick={() => setActivity(false)}><Bell size={17} /> Kotak masuk</button>
      <button className="button" aria-pressed={activity} onClick={() => setActivity(true)}><History size={17} /> Aktivitas</button>
    </div>
    <section className="box collab-panel">
      {action.error && <p className="feedback-error" role="alert">{action.error}</p>}
      {query.isError || !query.data ? <RequestState error={query.error} retry={() => void query.refetch()} /> :
        query.data.length === 0 ? <p>{activity ? 'Belum ada aktivitas yang dilaporkan Nextcloud.' : 'Tidak ada notifikasi baru.'}</p> :
          <ul className="history-list">{query.data.map((item) => <li className="history-item" key={item.id}>
            <div className="history-copy">
              <strong>{item.title}</strong>{item.detail && <p>{item.detail}</p>}
              {Number.isFinite(Date.parse(item.time)) && <small>{dates.format(new Date(item.time))}</small>}
            </div>
            {!activity && <button className="button" disabled={action.busy}
              onClick={() => void action.run(COLLAB + '/notifications/' + item.id + '/dismiss')}>Tandai selesai</button>}
          </li>)}</ul>}
      <a className="button" href="/index.php/settings/user/notifications" target="_blank" rel="noreferrer">
        <ExternalLink size={17} /> Pengaturan pemberitahuan
      </a>
    </section>
  </>
}
