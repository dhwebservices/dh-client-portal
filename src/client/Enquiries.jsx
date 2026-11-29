import { useEffect, useState } from 'react'
import { api, date, ago } from '../api'

// Every form filled in on the client's website, newest first.
const STATUS = { new: ['New', 'pill--red'], replied: ['Replied', 'pill--warn'], done: ['Done', 'pill--ok'] }
const label = (k) => k.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase())

function csv(rows, forms) {
  const keys = [...new Set(rows.flatMap((r) => Object.keys(r.fields)))]
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const head = ['Received', 'Form', 'Status', 'Note', ...keys.map(label)]
  const body = rows.map((r) => [new Date(r.created_at).toISOString().slice(0, 16).replace('T', ' '), forms[r.form] || r.form, STATUS[r.status]?.[0] || r.status, r.note || '', ...keys.map((k) => r.fields[k] || '')])
  return [head, ...body].map((r) => r.map(cell).join(',')).join('\r\n')
}

export default function Enquiries({ data, clientId, reload }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState('all')
  const [status, setStatus] = useState('open')
  const [open, setOpen] = useState(null)
  const load = () => api(`enquiries${clientId ? `?client=${clientId}` : ''}`).then(setD).catch((e) => setError(e.message))
  useEffect(() => { load() }, [clientId])
  if (error) return <p className="error">{error}</p>
  if (!d) return <p className="hint">Loading…</p>

  const canEdit = data.perms.enquiries && data.role !== 'viewer'
  const canDelete = data.role === 'staff' || data.role === 'admin'
  const list = d.enquiries.filter((e) => (form === 'all' || e.form === form) && (status === 'all' || (status === 'open' ? e.status !== 'done' : e.status === status)))
  const counts = Object.fromEntries(Object.keys(d.forms).map((k) => [k, d.enquiries.filter((e) => e.form === k && e.status === 'new').length]))
  const download = () => {
    const blob = new Blob([`﻿${csv(list, d.forms)}`], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `enquiries-${form}-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  const patch = async (e, body) => { await api(`enquiries/${e.id}`, { method: 'PATCH', body }); await load(); reload?.() }

  return (
    <div className="stack">
      <section className="section">
        <div className="section__top">
          <h2>Form entries</h2>
          {list.length > 0 && <button className="btn btn--quiet btn--small" onClick={download}>Download these ({list.length})</button>}
        </div>
        <p className="hint" style={{ marginBottom: 14 }}>Everything sent through the forms on your website. Each one is emailed to you as well, so replying to that email is the quickest way to answer.</p>
        <div className="chips" style={{ marginBottom: 10 }}>
          <button className={`chip${form === 'all' ? ' is-on' : ''}`} onClick={() => setForm('all')}>All forms</button>
          {Object.entries(d.forms).map(([k, t]) => <button key={k} className={`chip${form === k ? ' is-on' : ''}`} onClick={() => setForm(k)}>{t}{counts[k] ? ` (${counts[k]} new)` : ''}</button>)}
        </div>
        <div className="seg" role="group" aria-label="Show" style={{ marginBottom: 14 }}>
          {[['open', 'Still to do'], ['done', 'Done'], ['all', 'All']].map(([k, t]) => <button key={k} className={status === k ? 'is-on' : ''} onClick={() => setStatus(k)}>{t}</button>)}
        </div>
        {list.length === 0 ? <p className="empty">{d.enquiries.length ? 'Nothing here with those filters.' : 'No enquiries yet. They’ll appear here as soon as someone fills in a form on your website.'}</p> : (
          <ul className="list">
            {list.map((e) => {
              const [st, cls] = STATUS[e.status] || STATUS.new
              return (
                <li key={e.id}>
                  <button className="req" onClick={() => setOpen(open === e.id ? null : e.id)} aria-expanded={open === e.id}>
                    <span className="req__main">
                      <b>{e.name || e.email || 'No name given'}</b>
                      <span className="meta">{d.forms[e.form] || e.form} · {date(e.created_at)} · {ago(e.created_at)}</span>
                    </span>
                    <span className={`pill ${cls}`}>{st}</span>
                  </button>
                  {open === e.id && <Detail e={e} canEdit={canEdit} canDelete={canDelete} patch={patch} onDelete={async () => { await api(`enquiries/${e.id}`, { method: 'DELETE' }); setOpen(null); load() }} />}
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

function Detail({ e, canEdit, canDelete, patch, onDelete }) {
  const [note, setNote] = useState(e.note || '')
  const [sure, setSure] = useState(false)
  const [msg, setMsg] = useState('')
  return (
    <div className="enq">
      <dl className="enq__fields">
        {Object.entries(e.fields).map(([k, v]) => <div key={k}><dt>{label(k)}</dt><dd className="pre">{k === 'email' ? <a href={`mailto:${v}`}>{v}</a> : v}</dd></div>)}
      </dl>
      {canEdit && (
        <div className="enq__acts">
          <div className="seg" role="group" aria-label="Status">
            {Object.entries(STATUS).map(([k, [t]]) => <button key={k} className={e.status === k ? 'is-on' : ''} onClick={() => patch(e, { status: k })}>{t}</button>)}
          </div>
          {e.email && <a className="btn btn--small" href={`mailto:${e.email}?subject=${encodeURIComponent('Re: your message')}`} onClick={() => e.status === 'new' && patch(e, { status: 'replied' })}>Reply by email</a>}
          <form className="enq__note" onSubmit={async (ev) => { ev.preventDefault(); await patch(e, { note }); setMsg('Note saved.') }}>
            <label htmlFor={`n-${e.id}`}>Note (only your team sees this)</label>
            <textarea id={`n-${e.id}`} value={note} onChange={(ev) => setNote(ev.target.value)} style={{ minHeight: 70 }} />
            <button className="btn btn--quiet btn--small">Save note</button> {msg && <span className="done">{msg}</span>}
          </form>
          {canDelete && (sure
            ? <p className="meta">Delete this for good? <button className="link" onClick={onDelete}>Yes, delete</button> · <button className="link link--quiet" onClick={() => setSure(false)}>Keep it</button></p>
            : <button className="link link--quiet" onClick={() => setSure(true)}>Delete</button>)}
        </div>
      )}
    </div>
  )
}
