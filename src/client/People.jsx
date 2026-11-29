import { useEffect, useState } from 'react'
import { api, ago } from '../api'

/**
 * Who can sign in for this business and what they can do. Client admins
 * manage their own people here; staff see the same thing under Access & notes.
 * Nobody is emailed unless "Email them an invite" is ticked or a link is sent.
 */
export default function People({ clientId, me, staff }) {
  const [d, setD] = useState(null)
  const [sections, setSections] = useState([])
  const [error, setError] = useState('')
  const [edit, setEdit] = useState(null)
  const [adding, setAdding] = useState(false)
  const [note, setNote] = useState('')
  const q = clientId ? `client=${clientId}` : ''
  const load = () => api(`people?${q}`).then(setD).catch((e) => setError(e.message))
  useEffect(() => {
    load()
    api(`website?${q}`).then((w) => setSections(w.sections.map((s) => [s.key, s.title]))).catch(() => setSections([]))
  }, [clientId])
  if (error) return <p className="error">{error}</p>
  if (!d) return <p className="hint">Loading…</p>

  const act = async (fn, done) => { setNote(''); try { const r = await fn(); setNote(typeof done === 'function' ? done(r) : done); setEdit(null); load() } catch (e) { setNote(e.message) } }

  return (
    <section className={`section${staff ? ' staff-only' : ''}`}>
      <div className="section__top">
        <h2>Who can sign in</h2>
        {!adding && <button className="btn btn--small" onClick={() => { setAdding(true); setNote('') }}>Add someone</button>}
      </div>
      {d.people.length === 0 ? <p className="empty">Nobody yet.</p> : (
        <ul className="list">
          {d.people.map((p) => (
            <li key={p.email}>
              <div className="row-between">
                <span style={{ overflowWrap: 'anywhere' }}>
                  <strong>{p.name || p.email}</strong>{p.name ? <span className="meta"> · {p.email}</span> : null}
                  <br /><span className="meta">{d.roles[p.role]?.split(':')[0] || p.role}{p.role === 'limited' && p.sections.length ? ` (${p.sections.map((k) => sections.find(([s]) => s === k)?.[1] || k).join(', ')})` : ''}
                    {' · '}{p.status === 'blocked' ? 'Blocked' : p.last_seen ? `last in ${ago(p.last_seen)}` : p.has_password ? 'password set, not signed in yet' : 'not invited yet'}</span>
                </span>
                {p.email !== me.email && <button className="link" onClick={() => setEdit(edit === p.email ? null : p.email)}>{edit === p.email ? 'Close' : 'Change'}</button>}
              </div>
              {edit === p.email && (
                <div className="edit">
                  <Access roles={d.roles} sections={sections} start={p} onSave={(v) => act(() => api('people', { method: 'PATCH', body: { client: clientId, email: p.email, ...v } }), 'Saved.')} />
                  <p className="meta" style={{ marginTop: 10, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                    {p.status !== 'blocked' && <button className="link" onClick={() => act(() => api('people/link', { method: 'POST', body: { client: clientId, email: p.email } }), (r) => (r.ok ? (r.kind === 'invite' ? 'Invite sent.' : 'Password reset link sent.') : 'The email didn’t send. Try again.'))}>{p.has_password ? 'Send a password reset link' : 'Send an invite'}</button>}
                    <button className="link" onClick={() => act(() => api('people', { method: 'PATCH', body: { client: clientId, email: p.email, role: p.role, sections: p.sections, status: p.status === 'blocked' ? 'active' : 'blocked' } }), p.status === 'blocked' ? 'Unblocked.' : 'Blocked. They’ve been signed out.')}>{p.status === 'blocked' ? 'Unblock' : 'Block'}</button>
                    <Remove onYes={() => act(() => api(`people?${q}&email=${encodeURIComponent(p.email)}`, { method: 'DELETE' }), 'Removed.')} />
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <div className="edit">
          <h3 style={{ fontSize: 17, marginBottom: 10 }}>Add someone</h3>
          <Access roles={d.roles} sections={sections} start={{ role: 'editor', sections: [] }} isNew onCancel={() => setAdding(false)}
            onSave={(v) => act(async () => { const r = await api('people', { method: 'POST', body: { client: clientId, ...v } }); setAdding(false); return r }, (r) => (v.invite ? (r.invited ? 'Added, and their invite has gone.' : 'Added, but the invite didn’t send. Use “Send an invite”.') : 'Added. They can’t sign in until you send them an invite.'))} />
        </div>
      )}
      {note && <p className="done" role="status">{note}</p>}
    </section>
  )
}

function Remove({ onYes }) {
  const [sure, setSure] = useState(false)
  return sure
    ? <span>Remove them? <button className="link" onClick={onYes}>Yes</button> · <button className="link link--quiet" onClick={() => setSure(false)}>No</button></span>
    : <button className="link link--quiet" onClick={() => setSure(true)}>Remove</button>
}

function Access({ roles, sections, start, isNew, onSave, onCancel }) {
  const [f, setF] = useState({ name: start.name || '', email: start.email || '', role: start.role || 'editor', sections: start.sections || [], invite: false })
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const toggle = (k) => set('sections', f.sections.includes(k) ? f.sections.filter((x) => x !== k) : [...f.sections, k])
  return (
    <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave(f); setBusy(false) }}>
      {isNew && (
        <div className="row">
          <div className="field"><label htmlFor="pn">Name</label><input id="pn" value={f.name} onChange={(e) => set('name', e.target.value)} /></div>
          <div className="field"><label htmlFor="pe">Email</label><input id="pe" type="email" required value={f.email} onChange={(e) => set('email', e.target.value)} /></div>
        </div>
      )}
      <fieldset className="field">
        <legend className="legend">What they can do</legend>
        {Object.entries(roles).map(([k, text]) => (
          <label key={k} className="check"><input type="radio" name={`role-${start.email || 'new'}`} checked={f.role === k} onChange={() => set('role', k)} /> <span>{text}</span></label>
        ))}
      </fieldset>
      {f.role === 'limited' && (
        <fieldset className="field">
          <legend className="legend">Which parts of the website</legend>
          {sections.length === 0 ? <p className="hint">This business has no website editor yet.</p> : sections.map(([k, t]) => (
            <label key={k} className="check"><input type="checkbox" checked={f.sections.includes(k)} onChange={() => toggle(k)} /> <span>{t}</span></label>
          ))}
        </fieldset>
      )}
      {isNew && <label className="check" style={{ marginBottom: 12 }}><input type="checkbox" checked={f.invite} onChange={(e) => set('invite', e.target.checked)} /> <span>Email them an invite now, so they can choose a password</span></label>}
      <button className="btn btn--small" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Add' : 'Save'}</button>
      {onCancel && <button type="button" className="link link--quiet" style={{ marginLeft: 14 }} onClick={onCancel}>Cancel</button>}
    </form>
  )
}
