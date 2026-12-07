import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import './App.css'

type Session = { accessToken: string; username: string }
type Invite = {
  id: string
  direction: 'sent' | 'received'
  otherUsername: string
  timeRange: 'short_term' | 'medium_term' | 'long_term'
  status: 'pending' | 'accepted' | 'expired'
  hasResult: boolean
}
type Item = { spotifyId: string; name: string }
type Comparison = { sharedArtists: Item[]; sharedTracks: Item[] }
const invitesPath = '/spotify/comparison/invites'
const periods = { short_term: 'Short term', medium_term: 'Medium term', long_term: 'Long term' }

class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function api<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`/api${path}`, { ...init, headers })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const message = Array.isArray(data?.message) ? data.message.join(' ') : data?.message
    throw new ApiError(response.status, message || 'The API is unavailable. Try again shortly.')
  }
  if (data === null) throw new Error('The API returned an empty response.')
  return data as T
}

function errorMessage(error: unknown) {
  return error instanceof Error && !(error instanceof TypeError)
    ? error.message : 'Could not reach Resonance. Check the connection and try again.'
}

function Brand() {
  return <div className="brand"><span className="brand-mark" aria-hidden="true"><i/><i/><i/><i/><i/></span>Resonance</div>
}

function SignIn({ onSuccess, notice }: { onSuccess: (session: Session) => void; notice: string }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const data = await api<{ accessToken: string; user: { username: string } }>('/auth/login', {
        method: 'POST', body: JSON.stringify({ email: String(form.get('email')).trim(), password: form.get('password') }),
      })
      onSuccess({ accessToken: data.accessToken, username: data.user.username })
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }
  return <main className="signin">
    <div className="sleeve" aria-hidden="true"><div className="vinyl"><div className="record-label"><span/></div></div></div>
    <section className="login-panel" aria-labelledby="login-title">
      <h1 id="login-title">Sign in</h1>
      <p className="intro">Open your comparison inbox.</p>
      <form onSubmit={submit}>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required />
        {(error || notice) && <p className="notice" role="alert">{error || notice}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </section>
  </main>
}

function Results({ comparison }: { comparison: Comparison }) {
  return <div className="results">
    {([['Shared artists', comparison.sharedArtists], ['Shared tracks', comparison.sharedTracks]] as const).map(([title, items]) =>
      <section key={title}><h3>{title}</h3>{items.length
        ? <ul>{items.map(item => <li key={item.spotifyId}>{item.name}</li>)}</ul>
        : <p>None for this listening period.</p>}</section>
    )}
  </div>
}

function InviteForm({ session, onSent, onExpired }: {
  session: Session
  onSent: () => void
  onExpired: () => void
}) {
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const recipientUsername = String(fields.get('recipientUsername')).trim()
    setConfirmation('')
    setError('')
    if (!/^[a-zA-Z0-9_-]{3,30}$/.test(recipientUsername)) {
      setError('Use a username with 3–30 letters, numbers, underscores, or hyphens.')
      return
    }
    if (recipientUsername.toLowerCase() === session.username.toLowerCase()) {
      setError('Enter another listener’s username.')
      return
    }
    setSending(true)
    try {
      await api(invitesPath, {
        method: 'POST',
        body: JSON.stringify({ recipientUsername, timeRange: fields.get('timeRange') }),
      }, session.accessToken)
      form.reset()
      setConfirmation(`Invite sent to ${recipientUsername}.`)
      onSent()
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onExpired()
      else setError(errorMessage(err))
    } finally {
      setSending(false)
    }
  }

  return <form className="invite-form" aria-label="Send a comparison invite" onSubmit={submit}
    onChange={() => { setConfirmation(''); setError('') }}>
    <fieldset disabled={sending}>
      <div><label htmlFor="recipient">Recipient username</label>
        <input id="recipient" name="recipientUsername" required autoComplete="off" autoCapitalize="none" spellCheck={false} /></div>
      <div><label htmlFor="period">Listening period</label>
        <select id="period" name="timeRange" defaultValue="medium_term">
          {Object.entries(periods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></div>
      <button type="submit" className="primary">{sending ? 'Sending…' : 'Send invite'}</button>
    </fieldset>
    {error && <p className="notice" role="alert">{error}</p>}
    {confirmation && <p className="sent-confirmation" role="status">{confirmation}</p>}
  </form>
}


function Inbox({ session, signOut }: { session: Session; signOut: (notice?: string) => void }) {
  const [invites, setInvites] = useState<Invite[] | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [opened, setOpened] = useState<{ id: string; result: Comparison } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    api<Invite[]>(invitesPath, { signal: controller.signal }, session.accessToken)
      .then(rows => { if (!controller.signal.aborted) setInvites(rows) })
      .catch(err => {
        if (controller.signal.aborted) return
        if (err instanceof ApiError && err.status === 401) signOut('Your session expired. Sign in again.')
        else setError(errorMessage(err))
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [refresh, session, signOut])

  async function open(invite: Invite, accept: boolean) {
    setBusy(invite.id)
    setError('')
    setOpened(null)
    try {
      const result = await api<Comparison>(`${invitesPath}/${invite.id}/${accept ? 'accept' : 'result'}`,
        { method: accept ? 'POST' : 'GET' }, session.accessToken)
      if (accept) setInvites(rows => rows?.map(row => row.id === invite.id ? { ...row, status: 'accepted', hasResult: true } : row) ?? null)
      setOpened({ id: invite.id, result })
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) signOut('Your session expired. Sign in again.')
      else setError(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }
  function reload() {
    setError('')
    setOpened(null)
    setLoading(true)
    setRefresh(n => n + 1)
  }
  return <main className="inbox">
    <div className="inbox-title"><h1>Comparison inbox</h1><button className="secondary" disabled={loading || !!busy} onClick={reload}>Refresh</button></div>
    <InviteForm session={session} onSent={reload} onExpired={() => signOut('Your session expired. Sign in again.')} />
    {error && <p className="notice" role="alert">{error}</p>}
    {loading && <p role="status">Loading invites…</p>}
    {invites?.length === 0 && <div className="empty"><h2>No invites yet</h2><p>Your sent and received comparisons will appear here.</p></div>}
    <ul className="invites">{invites?.map(invite => {
      const canAccept = invite.direction === 'received' && invite.status === 'pending'
      const isOpen = opened?.id === invite.id
      return <li key={invite.id}><div className="row">
        <div><span className="meta">{invite.direction === 'sent' ? 'Sent to' : 'Received from'}</span>
          <h2>{invite.otherUsername}</h2><p>{periods[invite.timeRange]} · {invite.status}</p></div>
        {(canAccept || invite.hasResult) && <button className="secondary" disabled={!!busy || loading}
          onClick={() => isOpen ? setOpened(null) : void open(invite, canAccept)}>
          {busy === invite.id ? 'Loading…' : isOpen ? 'Close result' : canAccept ? 'Accept invite' : 'View result'}
        </button>}
      </div>{isOpen && <Results comparison={opened.result}/>}</li>
    })}</ul>
  </main>
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [notice, setNotice] = useState('')
  const signOut = useCallback((message = '') => { setSession(null); setNotice(message) }, [])
  return <div className="shell">
    <header><Brand/>{session && <div className="account"><span>{session.username}</span>
      <button className="secondary" onClick={() => signOut()}>Sign out</button></div>}</header>
    {session ? <Inbox session={session} signOut={signOut}/> : <SignIn notice={notice} onSuccess={setSession}/>}
  </div>
}
