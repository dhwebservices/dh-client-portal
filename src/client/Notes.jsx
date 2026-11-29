import { useEffect, useState } from 'react'
import { api, date, ago } from '../api'
import { Saver, useForm } from '../ui'
import People from './People'

/** Staff only: who can sign in for this client, private notes, and history. */
export default function Notes({ me, data, clientId, reload }) {
  const [activity, setActivity] = useState(null)
  useEffect(() => { api(`admin/activity?client=${clientId}`).then((r) => setActivity(r.activity)).catch(() => setActivity([])) }, [clientId, data])
  return (
    <div className="stack">
      <People clientId={clientId} me={me} staff />
      <Platform client={data.client} reload={reload} />
      <section className="section staff-only">
        <h2>Private notes</h2>
        <p className="hint" style={{ marginBottom: 12 }}>Only staff can see these. Good for contacts, preferences and anything to remember. Don’t store passwords here.</p>
        {data.notes.length > 0 && (
          <ul className="list" style={{ marginBottom: 12 }}>
            {data.notes.map((n) => (
              <li key={n.id}>
                <p className="pre">{n.body}</p>
                <p className="meta" style={{ marginTop: 4 }}>{n.author} · {date(n.created_at)} · <button className="link" onClick={async () => { await api(`admin/notes/${n.id}`, { method: 'DELETE' }); reload() }}>Delete</button></p>
              </li>
            ))}
          </ul>
        )}
        <NewNote clientId={clientId} reload={reload} />
      </section>
      <section className="section staff-only">
        <h2>History</h2>
        {activity === null ? <p className="hint">Loading…</p> : activity.length === 0 ? <p className="empty">Nothing yet.</p> : (
          <ul className="log">{activity.map((a) => <li key={a.id}><span><b>{a.actor}</b> {a.action.charAt(0).toLowerCase() + a.action.slice(1)}</span><span className="meta nowrap">{ago(a.created_at)}</span></li>)}</ul>
        )}
      </section>
    </div>
  )
}

function NewNote({ clientId, reload }) {
  const [form, set, setForm] = useForm({ body: '' })
  return (
    <Saver label="Add note" quiet reset={() => setForm({ body: '' })} onSave={async () => { await api('admin/notes', { method: 'POST', body: { client: clientId, ...form } }); reload() }}>
      <div className="field"><textarea aria-label="New note" value={form.body} onChange={set('body')} /></div>
    </Saver>
  )
}

// Staff only: how this client's website connects to the platform.
function Platform({ client, reload }) {
  const [form, set] = useForm({ slug: client.slug || '', blueprint: client.blueprint || '', site_origin: client.site_origin || '' })
  const [secret, setSecret] = useState(null)
  const [msg, setMsg] = useState('')
  return (
    <section className="section staff-only">
      <h2>Website platform</h2>
      <p className="hint" style={{ marginBottom: 12 }}>The sign-in link, which editor they get, and where their site lives. The site kit on their site needs the site key and secret below.</p>
      <Saver onSave={async () => { await api(`admin/clients/${client.id}`, { method: 'PATCH', body: form }); reload() }}>
        <div className="row">
          <div className="field"><label htmlFor="sl">Sign-in link</label><input id="sl" placeholder="rctpride" value={form.slug} onChange={set('slug')} /><span className="meta">app.dhwebsiteservices.co.uk/{form.slug || '…'}</span></div>
          <div className="field"><label htmlFor="bp">Editor</label><select id="bp" value={form.blueprint} onChange={set('blueprint')}><option value="">None</option><option value="rctpride">RCT Pride</option></select></div>
        </div>
        <div className="field"><label htmlFor="so">Site address (where the site kit runs)</label><input id="so" placeholder="https://rctpride-preview.pages.dev" value={form.site_origin} onChange={set('site_origin')} /></div>
      </Saver>
      <p className="meta" style={{ marginTop: 12 }}>Site key: <code>{client.site_key || 'none'}</code> · secret {client.site_secret_hash ? 'set' : 'not set'} · <button className="link" onClick={async () => { const r = await api(`admin/clients/${client.id}/site-secret`, { method: 'POST' }); setSecret(r); reload() }}>Make a new secret</button> · <button className="link" onClick={async () => { const r = await api(`admin/clients/${client.id}/refresh`, { method: 'POST' }); setMsg(r.ok ? 'The site answered and refreshed.' : 'The site didn’t answer.') }}>Test the connection</button></p>
      {secret && <p className="status" style={{ marginTop: 10 }}><span>Put this on the site as the DH_SITE_SECRET secret now. It isn’t shown again: <code style={{ overflowWrap: 'anywhere' }}>{secret.secret}</code></span></p>}
      {msg && <p className="done">{msg}</p>}
    </section>
  )
}
