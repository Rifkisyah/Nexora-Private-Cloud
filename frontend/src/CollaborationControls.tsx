import { useQueryClient } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { useAccount, useAccountQuery, useFileMutation } from './account'
import { errorMessage } from './api'
import { COLLAB, queryLink, type Person } from './CollaborationTypes'
import { RequestState } from './CloudFiles'

export function useCollaborationAction() {
  const client = useQueryClient()
  const { account } = useAccount()
  const { mutate } = useFileMutation()
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [error, setError] = useState('')
  async function run<T = { ok: true }>(route: string, body: object = {}) {
    if (busyRef.current) return undefined
    busyRef.current = true
    setBusy(true)
    setError('')
    try {
      const result = await mutate<T>(route, body)
      void client.invalidateQueries({
        queryKey: ['account', account.cache_scope],
        predicate: ({ queryKey }) => String(queryKey[2]).startsWith(COLLAB),
      })
      return result
    } catch (problem) {
      setError(errorMessage(problem))
      return undefined
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }
  return { busy, error, run }
}

export function PeopleSearch({ label, actionLabel, onSelect, busy, exclude }: {
  label: string; actionLabel: string; onSelect: (person: Person) => void; busy: boolean; exclude?: Set<string>
}) {
  const [term, setTerm] = useState('')
  const people = useAccountQuery<Person[]>(queryLink(COLLAB + '/users', 'q', term), term.length >= 2)
  const items = people.data?.filter((person) => !exclude?.has(person.id)) ?? []
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = String(new FormData(event.currentTarget).get('term') ?? '').trim()
    setTerm(next)
  }
  return <>
    <form className="collab-search" onSubmit={search}>
      <label className="field-label">{label}
        <input name="term" type="search" autoComplete="off" required minLength={2} maxLength={100} />
      </label>
      <button className="button"><Search size={17} aria-hidden="true" /> Cari</button>
    </form>
    {term.length >= 2 && (people.isError || !people.data
      ? <RequestState error={people.error} retry={() => void people.refetch()} />
      : !items.length ? <p className="collab-note">Tidak ada akun yang cocok.</p>
      : <ul className="history-list">{items.map((person) => <li className="history-item" key={person.id}>
        <div className="history-copy"><strong>{person.name}</strong><small>{person.id}</small></div>
        <button className="button" disabled={busy} onClick={() => onSelect(person)}>{actionLabel}</button>
      </li>)}</ul>)}
  </>
}
