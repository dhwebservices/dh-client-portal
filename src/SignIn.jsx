import { useEffect, useState } from 'react'
import { api } from './api'
import { useTheme, themeImg } from './theme'

// The client's own sign-in link, e.g. app.dhwebsiteservices.co.uk/rctpride.
const slug = () => (location.pathname.match(/^\/([a-z0-9][a-z0-9-]{1,39})\/?$/) || [])[1] || null
export const setToken = () => new URLSearchParams(location.search).get('set')

function Shell({ business, theme, children }) {
  useTheme(theme)
  if (theme) {
    return (
      <main className="t-signin">
        <div className="t-signin__art">
          <img className="t-signin__bg" src={themeImg(theme, theme.photo)} alt="" />
          <div className="t-signin__copy">
            <img src={themeImg(theme, theme.logo)} alt={business || ''} />
            <h1>{theme.title}</h1>
            <p>{theme.strap}</p>
          </div>
        </div>
        <div className="t-signin__panel">
          <div className="t-signin__box">
            {children}
            <p className="t-signin__help">Stuck? Email <a href="mailto:clients@dhwebsiteservices.co.uk">clients@dhwebsiteservices.co.uk</a> or ring DH Website Services on 01443 805303.</p>
          </div>
        </div>
      </main>
    )
  }
  return (
    <main className="signin">
      <div className="signin__box">
        <a className="brand" href="https://www.dhwebsiteservices.co.uk/">
          <img src="/dh-logo-icon.png" alt="" /> DH Website Services
        </a>
        {children}
        <div className="signin__help">
          Not set up yet, or stuck? Email <a href="mailto:clients@dhwebsiteservices.co.uk">clients@dhwebsiteservices.co.uk</a> or ring 01443 805303.
        </div>
      </div>
    </main>
  )
}

export function SetPassword({ onDone }) {
  const t = setToken()
  const [brand, setBrand] = useState({ business: null, theme: null })
  useEffect(() => { const s = slug(); if (s) api(`brand/${s}`).then(setBrand).catch(() => {}) }, [])
  const [link, setLink] = useState(undefined)
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { api(`auth/link?t=${encodeURIComponent(t)}`).then(setLink).catch((e) => setLink({ error: e.message })) }, [t])

  const submit = async (e) => {
    e.preventDefault()
    if (pw !== pw2) return setError('The two passwords don’t match.')
    setBusy(true); setError('')
    try {
      await api('auth/set', { method: 'POST', body: { token: t, password: pw } })
      history.replaceState(null, '', location.pathname)
      onDone()
    } catch (err) { setError(err.message); setBusy(false) }
  }

  if (link === undefined) return <Shell business={brand.business} theme={brand.theme}><p className="hint">Checking your link…</p></Shell>
  if (link.error) {
    return (
      <Shell business={brand.business} theme={brand.theme}>
        <h1>That link has run out</h1>
        <p className="lead">{link.error}</p>
        <a className="btn" href="/">Go to sign in</a>
      </Shell>
    )
  }
  return (
    <Shell business={brand.business} theme={brand.theme}>
      <form onSubmit={submit}>
        <h1>{link.kind === 'invite' ? 'Choose your password' : 'Choose a new password'}</h1>
        <p className="lead">For <strong>{link.email}</strong>. Use at least 10 characters. A few words strung together is easy to remember and hard to guess.</p>
        <div className="field">
          <label htmlFor="pw">New password</label>
          <input id="pw" type={show ? 'text' : 'password'} autoComplete="new-password" required minLength={10} value={pw} onChange={(e) => setPw(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="pw2">Type it again</label>
          <input id="pw2" type={show ? 'text' : 'password'} autoComplete="new-password" required minLength={10} value={pw2} onChange={(e) => setPw2(e.target.value)} />
        </div>
        <label className="check" style={{ marginBottom: 16 }}><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> <span>Show password</span></label>
        <button className="btn" style={{ width: '100%' }} disabled={busy}>{busy ? 'Saving…' : 'Save and sign in'}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </Shell>
  )
}

export default function SignIn({ onDone }) {
  const [brand, setBrand] = useState({ business: null, theme: null })
  const business = brand.business
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  useEffect(() => { const s = slug(); if (s) api(`brand/${s}`).then(setBrand).catch(() => {}) }, [])

  const login = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      await api('auth/login', { method: 'POST', body: { email, password } })
      onDone()
    } catch (err) { setError(err.message); setBusy(false) }
  }

  const forgot = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const r = await api('auth/forgot', { method: 'POST', body: { email } })
      if (r.dev_link) console.log('dev reset link', r.dev_link)
      setSent(true)
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  if (mode === 'forgot') {
    return (
      <Shell business={business} theme={brand.theme}>
        {sent ? (
          <>
            <h1>Check your email</h1>
            <p className="lead">If <strong>{email}</strong> is set up, we’ve sent it a link to choose a new password. It works for 2 hours. Check your junk folder if it isn’t there in a minute.</p>
            <button className="link" onClick={() => { setMode('login'); setSent(false) }}>Back to sign in</button>
          </>
        ) : (
          <form onSubmit={forgot}>
            <h1>Forgot your password?</h1>
            <p className="lead">Enter your email and we’ll send you a link to choose a new one.</p>
            <div className="field">
              <label htmlFor="email">Email address</label>
              <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <button className="btn" style={{ width: '100%' }} disabled={busy}>{busy ? 'Sending…' : 'Email me a link'}</button>
            {error && <p className="error" role="alert">{error}</p>}
            <p className="hint" style={{ marginTop: 16 }}><button type="button" className="link" onClick={() => { setMode('login'); setError('') }}>Back to sign in</button></p>
          </form>
        )}
      </Shell>
    )
  }

  return (
    <Shell business={business} theme={brand.theme}>
      <form onSubmit={login}>
        <h1>{brand.theme ? 'Sign in' : business ? `Sign in to ${business}` : 'Client area'}</h1>
        {!brand.theme && <p className="lead">{business ? 'Edit your website, see enquiries, ask us for changes and find your invoices.' : 'Edit your website, see enquiries, ask us for changes and find your invoices. Sign in with the email address we set up for you.'}</p>}
        <div className="field">
          <label htmlFor="email">Email address</label>
          <input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <button className="btn" style={{ width: '100%' }} disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="hint" style={{ marginTop: 16 }}><button type="button" className="link" onClick={() => { setMode('forgot'); setError('') }}>Forgot your password?</button></p>
      </form>
    </Shell>
  )
}
