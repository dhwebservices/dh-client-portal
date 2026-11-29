import { useEffect, useRef, useState } from 'react'
import { api, ago } from '../api'

/**
 * The website editor. What can be edited comes from the client's blueprint
 * (lib/blueprints.js), sent by GET /api/website. Every save goes straight to
 * the live site, and each collection keeps its last 30 versions for undo.
 */

// "Today" for splitting coming up / past matches the site: an event stays up until 6am the next morning.
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(Date.now() - 6 * 3600e3))
const realToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const niceDate = (s) => { if (!s) return ''; const d = new Date(`${s}T12:00:00Z`); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}${d.getUTCFullYear() !== new Date().getFullYear() ? ` ${d.getUTCFullYear()}` : ''}` }
const niceTime = (t) => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}` }

export const photoSrc = (p, site) => (!p ? '' : p.startsWith('/') ? `${(site || '').replace(/\/+$/, '')}${p}` : `/api/site/photo/${p}`)

// Shrink a photo in the browser before upload: long side 1600px (logos 800px).
function shrink(file, max) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height))
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(img.src)
      const png = file.type === 'image/png'
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Couldn’t read that photo.'))), png ? 'image/png' : 'image/jpeg', 0.85)
    }
    img.onerror = () => reject(new Error('Couldn’t read that photo. Try a JPEG or PNG.'))
    img.src = URL.createObjectURL(file)
  })
}

async function uploadPhoto(file, clientId, logo) {
  const blob = await shrink(file, logo ? 800 : 1600)
  const res = await fetch(`/api/website/photo${clientId ? `?client=${clientId}` : ''}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': blob.type, 'x-dhc': '1' }, body: blob })
  const d = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(d.error || 'The photo didn’t upload. Try again.')
  return d.photo
}

export default function Editor({ clientId, admin, section: controlled, bare }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  const [sec, setSec] = useState(() => (location.hash.match(/edit\/([a-z]+)/) || [])[1] || null)
  const load = () => api(`website${clientId ? `?client=${clientId}` : ''}`).then(setD).catch((e) => setError(e.message))
  useEffect(() => { load() }, [clientId])

  if (error) return <p className="error">{error}</p>
  if (!d) return <p className="hint">Loading…</p>
  if (!d.sections.length) return <p className="empty">You don’t have access to any part of the website. Ask whoever runs your account.</p>
  const section = d.sections.find((s) => s.key === (controlled !== undefined ? controlled : sec)) || d.sections[0]
  const pick = (k) => { setSec(k); history.replaceState(null, '', `#${admin ? `c/${clientId}/` : ''}edit/${k}`) }

  if (bare) {
    return (
      <div className="stack">
        <p className="hint">{section.intro} Changes go live as soon as you save.</p>
        {section.collections.map((name) => {
          const c = d.collections[name]
          const props = { key: name, name, c, value: d.content[name], meta: d.meta[name], undo: d.undo[name] || 0, site: d.site, clientId, reload: load }
          return c.list ? <ListEditor {...props} /> : <RecordEditor {...props} />
        })}
      </div>
    )
  }

  return (
    <div className="stack">
      <div className="chips" role="tablist" aria-label="Parts of the website">
        {d.sections.map((s) => <button key={s.key} role="tab" aria-selected={s.key === section.key} className={`chip${s.key === section.key ? ' is-on' : ''}`} onClick={() => pick(s.key)}>{s.title}</button>)}
      </div>
      <div className="row-between" style={{ alignItems: 'flex-start' }}>
        <p className="hint" style={{ maxWidth: 560 }}>{section.intro} Changes go live as soon as you save.</p>
        {d.site && section.view && <a className="btn btn--quiet btn--small" href={`${d.site.replace(/\/+$/, '')}${section.view}`} target="_blank" rel="noreferrer">View the page</a>}
      </div>
      {section.collections.map((name) => {
        const c = d.collections[name]
        const props = { key: name, name, c, value: d.content[name], meta: d.meta[name], undo: d.undo[name] || 0, site: d.site, clientId, reload: load }
        return c.list ? <ListEditor {...props} /> : <RecordEditor {...props} />
      })}
    </div>
  )
}

function useSaver(name, clientId, reload) {
  const [msg, setMsg] = useState(['', ''])
  const [busy, setBusy] = useState(false)
  const timer = useRef(null)
  const flash = (kind, text) => { setMsg([kind, text]); clearTimeout(timer.current); if (kind === 'done') timer.current = setTimeout(() => setMsg(['', '']), 5000) }
  const save = async (value, done = 'Saved. It’s on the website now.') => {
    setBusy(true); flash('', '')
    try { await api(`website/${name}`, { method: 'PUT', body: { client: clientId, value } }); await reload(); flash('done', done); return true } catch (e) { flash('error', e.message); return false } finally { setBusy(false) }
  }
  const undo = async () => {
    setBusy(true)
    try { await api(`website/${name}/undo`, { method: 'POST', body: { client: clientId } }); await reload(); flash('done', 'Undone. The website is back to how it was.') } catch (e) { flash('error', e.message) } finally { setBusy(false) }
  }
  return { msg, busy, save, undo }
}

function Head({ c, meta, undo, busy, onUndo }) {
  return (
    <div className="section__top">
      <div>
        <h2>{c.title}</h2>
        {meta && <p className="meta">Last changed {ago(meta.updated_at)}{meta.updated_by ? ` by ${meta.updated_by}` : ''}</p>}
      </div>
      {undo > 0 && <button className="link" disabled={busy} onClick={onUndo}>Undo last change</button>}
    </div>
  )
}

function Msg({ msg }) {
  return msg[1] ? <p className={msg[0]} role="status">{msg[1]}</p> : null
}

function RecordEditor({ name, c, value, meta, undo, site, clientId, reload }) {
  const start = { ...(c.defaults || {}), ...(value || {}) }
  const [form, setForm] = useState(start)
  useEffect(() => { setForm({ ...(c.defaults || {}), ...(value || {}) }) }, [value])
  const { msg, busy, save, undo: doUndo } = useSaver(name, clientId, reload)
  return (
    <section className="section">
      <Head c={c} meta={meta} undo={undo} busy={busy} onUndo={doUndo} />
      {c.intro && <p className="hint" style={{ marginBottom: 14 }}>{c.intro}</p>}
      <form onSubmit={(e) => { e.preventDefault(); save(form) }}>
        <Fields fields={c.fields} form={form} setForm={setForm} site={site} clientId={clientId} />
        <button className="btn btn--small" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        <Msg msg={msg} />
      </form>
    </section>
  )
}

function Summary({ c, item, site }) {
  const s = c.summary || { title: c.fields[0][0] }
  const fmt = (k) => {
    const f = c.fields.find((x) => x[0] === k)
    const v = item[k]
    if (!v) return ''
    if (f?.[2] === 'date') return niceDate(v)
    if (f?.[2] === 'time') return niceTime(v)
    return String(v)
  }
  const meta = (s.meta || []).map(fmt).filter(Boolean).join(' · ')
  const pickTag = s.tagPick && c.fields.find((x) => x[0] === s.tagPick)?.[3]?.options?.find(([v]) => v === item[s.tagPick])?.[1]
  const tag = s.tag && item[s.tag[0]] ? s.tag[1] : s.tagField ? item[s.tagField] : pickTag
  const ph = s.photo && item[s.photo]
  const when = s.date && item[s.date] ? new Date(`${item[s.date]}T12:00:00Z`) : null
  const wd = when && `${DAYS[when.getUTCDay()]} ${when.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}${when.getUTCFullYear() !== new Date().getFullYear() ? ` ${when.getUTCFullYear()}` : ''}`
  return (
    <span className="item__sum">
      {when && <span className="item__when"><b>{when.getUTCDate()}</b><span>{wd}</span></span>}
      {ph && <img className="item__thumb" src={photoSrc(ph, site)} alt="" loading="lazy" />}
      <span className="item__text"><b>{item[s.title] || 'Untitled'}</b>{meta && <span className="meta clip2">{meta}</span>}</span>
      {tag && <span className="pill">{tag}</span>}
    </span>
  )
}

function ListEditor({ name, c, value, meta, undo, site, clientId, reload }) {
  const items = value || []
  const [open, setOpen] = useState(null) // item id, or 'new'
  const [past, setPast] = useState(false)
  const [confirm, setConfirm] = useState(null)
  const { msg, busy, save, undo: doUndo } = useSaver(name, clientId, reload)
  const t = today()
  const shown = c.split === 'date' ? items.filter((i) => (past ? i.date < t : i.date >= t)) : items
  const blank = Object.fromEntries(Object.entries(c.blank || {}).map(([k, v]) => [k, v === 'today' ? realToday() : v]))

  const put = async (next, done) => { if (await save(next, done)) { setOpen(null); setConfirm(null) } }
  const saveItem = (item) => put(open === 'new' ? [...items, item] : items.map((i) => (i.id === item.id ? item : i)))
  const remove = (id) => put(items.filter((i) => i.id !== id), 'Removed. It’s off the website now.')
  const move = (id, by) => {
    const i = items.findIndex((x) => x.id === id), j = i + by
    if (j < 0 || j >= items.length) return
    const next = [...items];[next[i], next[j]] = [next[j], next[i]]
    save(next, 'Order saved.')
  }

  return (
    <section className="section">
      <Head c={c} meta={meta} undo={undo} busy={busy} onUndo={doUndo} />
      {c.intro && <p className="hint" style={{ marginBottom: 14 }}>{c.intro}</p>}
      {c.split === 'date' && (
        <div className="seg" role="group" aria-label="Show" style={{ marginBottom: 12 }}>
          <button className={!past ? 'is-on' : ''} onClick={() => setPast(false)}>Coming up</button>
          <button className={past ? 'is-on' : ''} onClick={() => setPast(true)}>Past</button>
        </div>
      )}
      {shown.length === 0 && open !== 'new' ? <p className="empty">{past ? 'Nothing in the past.' : 'Nothing here yet.'}</p> : (
        <ul className="items">
          {shown.map((item) => (
            <li key={item.id} className={open === item.id ? 'is-open' : ''}>
              {open === item.id ? (
                <ItemForm c={c} start={item} site={site} clientId={clientId} busy={busy} onSave={saveItem} onCancel={() => setOpen(null)} />
              ) : (
                <div className="item">
                  <button className="item__open" onClick={() => setOpen(item.id)} aria-label={`Edit ${item[c.summary?.title || c.fields[0][0]] || 'item'}`}><Summary c={c} item={item} site={site} /></button>
                  <span className="item__acts">
                    {c.sortable && <><button className="link link--quiet" disabled={busy} onClick={() => move(item.id, -1)}>Up</button><button className="link link--quiet" disabled={busy} onClick={() => move(item.id, 1)}>Down</button></>}
                    {confirm === item.id
                      ? <><button className="link" disabled={busy} onClick={() => remove(item.id)}>Yes, remove</button><button className="link link--quiet" onClick={() => setConfirm(null)}>Keep</button></>
                      : <button className="link link--quiet" onClick={() => setConfirm(item.id)}>Remove</button>}
                  </span>
                </div>
              )}
            </li>
          ))}
          {open === 'new' && <li className="is-open"><ItemForm c={c} start={blank} site={site} clientId={clientId} busy={busy} onSave={saveItem} onCancel={() => setOpen(null)} isNew /></li>}
        </ul>
      )}
      {open !== 'new' && items.length < c.max && <button className="btn btn--small" style={{ marginTop: 14 }} onClick={() => { setOpen('new'); setPast(false) }}>{c.addLabel || 'Add'}</button>}
      <Msg msg={msg} />
    </section>
  )
}

function ItemForm({ c, start, site, clientId, busy, onSave, onCancel, isNew }) {
  const [form, setForm] = useState(start)
  return (
    <form className="itemform" onSubmit={(e) => { e.preventDefault(); onSave(form) }}>
      <Fields fields={c.fields} form={form} setForm={setForm} site={site} clientId={clientId} />
      <div className="itemform__btns">
        <button className="btn btn--small" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Add to the website' : 'Save'}</button>
        <button type="button" className="link link--quiet" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

function Fields({ fields, form, setForm, site, clientId }) {
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  return (
    <div className="fields">
      {fields.map(([k, label, type, o = {}]) => {
        const id = `f-${k}`
        const v = form[k] ?? ''
        const wide = o.wide || type === 'long' || type === 'photo' || type === 'logo'
        if (type === 'bool') return <label key={k} className="check fields__wide"><input type="checkbox" checked={form[k] === true} onChange={(e) => set(k, e.target.checked)} /> <span>{label}</span></label>
        return (
          <div key={k} className={`field${wide ? ' fields__wide' : ''}`}>
            <label htmlFor={id}>{label}</label>
            {o.hint && <p className="hint" style={{ margin: '-2px 0 6px' }}>{o.hint}</p>}
            {type === 'long' ? <textarea id={id} maxLength={o.max} value={v} onChange={(e) => set(k, e.target.value)} />
              : type === 'pick' ? (
                <select id={id} value={v} onChange={(e) => set(k, e.target.value)}>
                  {!o.required && <option value="">Choose…</option>}
                  {o.required && !v && <option value="">Choose…</option>}
                  {o.options.map(([val, text]) => <option key={val} value={val}>{text}</option>)}
                </select>
              ) : type === 'photo' || type === 'logo' ? <PhotoField id={id} value={v} logo={type === 'logo'} site={site} clientId={clientId} onChange={(p) => set(k, p)} />
              : <input id={id} type={type === 'url' ? 'url' : type === 'date' ? 'date' : type === 'time' ? 'time' : 'text'} maxLength={o.max} placeholder={o.placeholder} required={o.required} value={v} onChange={(e) => set(k, e.target.value)} />}
            {o.max && type === 'long' && <span className="meta">{String(v).length} / {o.max}</span>}
          </div>
        )
      })}
    </div>
  )
}

function PhotoField({ id, value, logo, site, clientId, onChange }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef(null)
  const take = async (file) => {
    if (!file) return
    setBusy(true); setError('')
    try { onChange(await uploadPhoto(file, clientId, logo)) } catch (e) { setError(e.message) }
    setBusy(false)
  }
  return (
    <div className="photo">
      {value ? <img className={`photo__img${logo ? ' photo__img--logo' : ''}`} src={photoSrc(value, site)} alt="" /> : <span className="photo__none">No {logo ? 'logo' : 'photo'}</span>}
      <span className="photo__btns">
        <input id={id} ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { take(e.target.files[0]); e.target.value = '' }} />
        <button type="button" className="btn btn--quiet btn--small" disabled={busy} onClick={() => input.current.click()}>{busy ? 'Uploading…' : value ? 'Change' : `Add a ${logo ? 'logo' : 'photo'}`}</button>
        {value && <button type="button" className="link link--quiet" onClick={() => onChange('')}>Remove</button>}
      </span>
      {error && <p className="error">{error}</p>}
    </div>
  )
}
