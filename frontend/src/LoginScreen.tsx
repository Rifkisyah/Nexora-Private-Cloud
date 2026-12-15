import { ExternalLink, ShieldCheck } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api, ApiError, errorMessage, type Account, type LoginPoll, type LoginStart } from './api'
import { Brand } from './ui'

type Transaction = LoginStart & { deadline: number }

export function LoginScreen({ onAuthorized, notice }: { onAuthorized: (account: Account) => Promise<void>; notice: string | null }) {
  const [flow, setFlow] = useState<Transaction>()
  const [busy, setBusy] = useState(false)
  const [polling, setPolling] = useState(false)
  const [error, setError] = useState<string>()
  const registration = useQuery({
    queryKey: ['registration'],
    queryFn: ({ signal }) => api<{ url: string | null }>('/auth/registration', { signal }),
    retry: false,
  })

  useEffect(() => {
    if (!flow || busy) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    function schedule(current: Transaction) {
      timer = setTimeout(() => void poll(current), current.poll_after * 1000)
    }

    async function poll(current: Transaction) {
      if (Date.now() >= current.deadline) {
        setError('Permintaan masuk kedaluwarsa. Mulai lagi untuk masuk.')
        setFlow(undefined)
        return
      }

      setPolling(true)
      try {
        const result = await api<LoginPoll>('/auth/login/poll', { post: true, csrf: current.csrf_token, signal: controller.signal })
        if (controller.signal.aborted) return
        setError(undefined)
        if (result.state === 'authorized' && result.session) {
          await onAuthorized(result.session)
        } else if (result.state === 'pending') {
          schedule(current)
        } else {
          setFlow(undefined)
          setError(result.state === 'cancelled' ? 'Permintaan masuk dibatalkan.' : 'Permintaan masuk kedaluwarsa.')
        }
      } catch (failure) {
        if (controller.signal.aborted) return
        if (failure instanceof ApiError && failure.status === 429) {
          schedule(current)
        } else if (failure instanceof ApiError && (failure.status === 503 || failure.status === 504)) {
          setError(errorMessage(failure))
          schedule(current)
        } else {
          setFlow(undefined)
          setError(errorMessage(failure))
        }
      } finally {
        if (!controller.signal.aborted) setPolling(false)
      }
    }

    schedule(flow)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [busy, flow, onAuthorized])

  async function start() {
    setBusy(true)
    setError(undefined)
    try {
      const result = await api<LoginStart>('/auth/login/start', { post: true })
      const loginUrl = new URL(result.login_url)
      if (loginUrl.origin !== location.origin || !/^\/(?:index\.php\/)?login\/v2\/flow\//.test(loginUrl.pathname)) {
        throw new Error('invalid_login_url')
      }
      setFlow({ ...result, deadline: Date.now() + result.expires_in * 1000 })
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    if (!flow || polling) return
    setBusy(true)
    try {
      await api<LoginPoll>('/auth/login/cancel', { post: true, csrf: flow.csrf_token })
      setFlow(undefined)
      setError(undefined)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  return <main className="login-page">
    <section className="box login-panel" aria-labelledby="login-heading">
      <Brand />
      <span className="file-icon sheet"><ShieldCheck size={21} aria-hidden="true" /></span>
      <h1 id="login-heading">{flow ? 'Setujui akses' : 'Masuk ke cloud'}</h1>
      {notice && <p role="status">{notice}</p>}
      {error && <p className="feedback-error" role="alert">{error}</p>}
      {flow
        ? <>
          <p>Buka Nextcloud di tab baru, masuk dengan akun Anda, lalu pilih Berikan akses. Kembali ke halaman ini untuk membuka file Anda.</p>
          <div className="option-group">
            <a className="button secondary" href={flow.login_url} rel="noopener noreferrer" target="_blank">Buka Nextcloud <ExternalLink size={17} /></a>
            <button className="button" disabled={busy || polling} onClick={() => void cancel()}>Batalkan</button>
          </div>
          <p role="status">Menunggu persetujuan dari Nextcloud…</p>
        </>
        : <>
          <p>Gunakan akun Nextcloud Anda. Pengisian kata sandi dilakukan di halaman Nextcloud.</p>
          <button className="button secondary" disabled={busy} onClick={() => void start()}>
            {busy ? 'Menyiapkan permintaan…' : 'Masuk dengan Nextcloud'}
          </button>
          {registration.data?.url === '/index.php/apps/registration/' && <div className="option-group">
            <a className="button" href={registration.data.url} target="_blank" rel="noopener noreferrer">
              Daftar akun <ExternalLink size={17} />
            </a>
          </div>}
        </>}
    </section>
  </main>
}
