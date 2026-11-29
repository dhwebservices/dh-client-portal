import { useEffect, useState } from 'react'
import { api } from '../api'
import { Tabs, useHashTab } from '../ui'
import Home from './Home'
import Website from './Website'
import Requests from './Requests'
import Files from './Files'
import Project from './Project'
import Billing from './Billing'
import Help from './Help'
import Settings from './Settings'
import Notes from './Notes'
import Editor from './Editor'
import Enquiries from './Enquiries'
import People from './People'
import { useTheme, themeImg } from '../theme'

/**
 * Everything for one client. Clients see it for their own business; staff
 * see the same tabs with edit controls (admin), plus private notes.
 */
export default function ClientApp({ me, clientId, admin = false, onBack }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = () => api(`overview${clientId ? `?client=${clientId}` : ''}`).then(setData).catch((e) => setError(e.message))
  useEffect(() => { setData(null); load() }, [clientId])

  const [section, setSection] = useState(readSection)
  useEffect(() => { const on = () => setSection(readSection()); addEventListener('hashchange', on); return () => removeEventListener('hashchange', on) }, [])
  useTheme(data?.theme)

  const keys = ['home', 'edit', 'enquiries', 'website', 'requests', 'files', 'project', 'billing', 'people', ...(admin ? ['notes'] : ['help', 'settings'])]
  const [tab, go] = useHashTab(admin ? `c/${clientId}/` : '', keys, 'home')

  if (error) return <p className="error">{error}</p>
  if (!data) return <p className="hint">Loading…</p>

  const { client, requests, invoices, approvals, perms } = data
  const openReq = requests.filter((r) => r.status !== 'done').length
  const due = invoices.filter((i) => i.status === 'due').length
  const pending = approvals.filter((a) => a.status === 'pending').length
  const tabs = [
    ['home', 'Home'],
    ...(perms.website ? [['edit', 'Edit website']] : []),
    ...(perms.enquiries && data.has_forms ? [['enquiries', 'Enquiries', data.new_enquiries || null]] : []),
    ['website', perms.website ? 'Visits' : 'Website'],
    ['requests', 'Requests', openReq || null],
    ['files', 'Files'],
    ...(client.stage !== 'live' || approvals.length ? [['project', 'Project', pending || null]] : []),
    ...(perms.billing ? [['billing', 'Billing', due || null]] : []),
    ...(perms.people && !admin ? [['people', 'People']] : []),
    ...(admin ? [['notes', 'Access & notes']] : [['help', 'Help'], ['settings', 'Settings']]),
  ]
  const props = { me, data, admin, clientId: client.id, reload: load, go }
  const pages = (
    <>
      {tab === 'home' && <Home {...props} />}
      {tab === 'edit' && perms.website && <Editor clientId={admin ? client.id : null} admin={admin} section={data.theme ? section : undefined} bare={!!data.theme} />}
      {tab === 'enquiries' && perms.enquiries && <Enquiries {...props} clientId={admin ? client.id : null} />}
      {tab === 'website' && <Website {...props} />}
      {tab === 'people' && perms.people && !admin && <People me={me} />}
      {tab === 'requests' && <Requests {...props} />}
      {tab === 'files' && <Files {...props} />}
      {tab === 'project' && <Project {...props} />}
      {tab === 'billing' && perms.billing && <Billing {...props} />}
      {tab === 'help' && <Help {...props} />}
      {tab === 'settings' && <Settings {...props} />}
      {tab === 'notes' && <Notes {...props} />}
    </>
  )

  if (data.theme) {
    const prefix = admin ? `c/${client.id}/` : ''
    const sec = data.sections.find((x) => x.key === section) || data.sections[0]
    const nav = tabs.flatMap(([k, text, badge]) => (k === 'edit'
      ? data.sections.map((x) => ({ key: `edit/${x.key}`, text: x.title, on: tab === 'edit' && sec?.key === x.key, go: () => { location.hash = `${prefix}edit/${x.key}`; scrollTo(0, 0) } }))
      : [{ key: k, text: k === 'website' ? 'Website visits' : text, badge, on: tab === k, go: () => go(k) }]))
    const title = tab === 'edit' ? sec?.title : nav.find((n) => n.on)?.text
    return (
      <Shell theme={data.theme} business={client.business} me={me} admin={admin} onBack={onBack} nav={nav}>
        <div className="t-head">
          <div>
            <h1>{tab === 'home' ? client.business : title}</h1>
            {admin && <p className="meta">Staff view. {client.business} see this, without the staff-only parts.</p>}
          </div>
          {tab === 'edit' && sec && data.theme.site && <a className="btn btn--quiet btn--small" href={`${data.theme.site}${sec.view || ''}`} target="_blank" rel="noreferrer">View the page</a>}
        </div>
        {pages}
      </Shell>
    )
  }

  return (
    <>
      {onBack && <button className="link back" onClick={onBack}>All clients</button>}
      <div className="page__head">
        <h1>{client.business}</h1>
        {admin && <p>Staff view. Clients see these same tabs, without the edit controls and notes.</p>}
      </div>
      <Tabs tabs={tabs} tab={tab} go={go} label={client.business} />
      {pages}
    </>
  )
}

const readSection = () => (location.hash.match(/edit\/([a-z]+)/) || [])[1] || null

// A client's own brand: their logo and colours, a side menu like their old admin.
function Shell({ theme, business, me, admin, onBack, nav, children }) {
  const [open, setOpen] = useState(false)
  useEffect(() => { const shut = () => setOpen(false); addEventListener('hashchange', shut); return () => removeEventListener('hashchange', shut) }, [])
  const signOut = async () => { await api('auth/signout', { method: 'POST' }).catch(() => {}); location.href = '/' }
  return (
    <div className="t-shell">
      <div className="t-top">
        <span className="t-top__brand"><img src={themeImg(theme, theme.logo)} alt="" />{business}</span>
        <button className="t-top__menu" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Menu'}</button>
      </div>
      <aside className={`t-side${open ? ' is-open' : ''}`}>
        <div className="t-side__brand"><img src={themeImg(theme, theme.logo)} alt={business} /><span>{theme.title}</span></div>
        <nav className="t-side__nav" aria-label={business}>
          {nav.map((n) => (
            <button key={n.key} aria-current={n.on ? 'page' : undefined} onClick={() => { n.go(); setOpen(false) }}>
              {n.text}{n.badge ? <span className="t-badge">{n.badge}</span> : null}
            </button>
          ))}
        </nav>
        <div className="t-side__foot">
          {theme.site && <a href={theme.site} target="_blank" rel="noreferrer">View the website</a>}
          <span>{me.email}</span>
          {admin ? <button onClick={onBack}>All clients</button> : <button onClick={signOut}>Sign out</button>}
          <span className="t-side__by">Run by DH Website Services · 01443 805303</span>
        </div>
      </aside>
      <main className="t-main">{children}</main>
    </div>
  )
}
