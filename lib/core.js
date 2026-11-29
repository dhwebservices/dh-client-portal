// Shared helpers for the client area API: responses, sessions, who is signed
// in, what they may do, email, and the activity log.

export const DAY = 86400000
export const HOUR = 3600000

export const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } })
export class Err extends Error { constructor(status, msg) { super(msg); this.status = status } }

export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
export const sha = async (v) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)))
export const token = (n = 32) => hex(crypto.getRandomValues(new Uint8Array(n)))
export const cookie = (req, name) => (req.headers.get('cookie') || '').split(';').map((c) => c.trim().split('=')).find(([k]) => k === name)?.[1]
export const COOKIE = 'dhc_session'
export const setCookie = (v, maxAge) => `${COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`
export const isEmail = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)
export const clean = (s, max = 2000) => String(s ?? '').trim().slice(0, max)
export const url = (s) => { const v = clean(s, 500); if (!v) return null; if (!/^https:\/\//i.test(v)) throw new Err(400, 'Links must start with https://'); return v }
export const ymdOf = (ms) => new Date(ms).toISOString().slice(0, 10)
export const monthOf = (ms) => new Date(ms).toISOString().slice(0, 7)

export async function body(req) { try { return await req.json() } catch { return {} } }
export const owners = (env) => String(env.OWNERS || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean)
export const nameFrom = (email) => email.split('@')[0].replace(/^./, (c) => c.toUpperCase())
export const staffRow = (env, email) => env.DB.prepare('SELECT * FROM staff WHERE email = ?').bind(email).first()
export const isStaff = async (env, email) => owners(env).includes(email) || !!(await staffRow(env, email))

// ---------------- roles inside a client
// admin: everything for their business, including Billing and People.
// editor: every website section, Enquiries, Requests, Files; no Billing or People.
// limited: only the website sections we tick for them, plus Requests and Files.
// viewer: read only (stats, invoices, enquiries).
export const ROLES = {
  admin: 'Admin: everything, including billing and people',
  editor: 'Editor: website, enquiries and requests',
  limited: 'Limited: only the website sections ticked',
  viewer: 'Viewer: can look, can’t change anything',
}
const RIGHTS = {
  admin: ['billing', 'people', 'enquiries', 'enquiries:edit', 'requests', 'files', 'approvals', 'site:*'],
  editor: ['enquiries', 'enquiries:edit', 'requests', 'files', 'approvals', 'site:*'],
  limited: ['requests', 'files'],
  viewer: ['billing', 'enquiries'],
}

export function can(user, perm) {
  if (user.admin) return true
  const rights = RIGHTS[user.role] || []
  if (perm.startsWith('site:')) {
    if (rights.includes('site:*')) return true
    return user.role === 'limited' && (user.sections || []).includes(perm.slice(5))
  }
  return rights.includes(perm)
}

export function need(user, perm) {
  if (!can(user, perm)) throw new Err(403, 'You don’t have access to that. Ask whoever runs your account to change your access.')
}

export const parseSections = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 30) : [] } catch { return [] } }

export async function whoAmI(req, env) {
  const t = cookie(req, COOKIE)
  if (!t) return null
  const s = await env.DB.prepare('SELECT email FROM sessions WHERE token_hash = ? AND expires_at > ?').bind(await sha(t), Date.now()).first()
  if (!s) return null
  if (owners(env).includes(s.email)) return { email: s.email, admin: true, owner: true, name: nameFrom(s.email) }
  const st = await staffRow(env, s.email)
  if (st) {
    await env.DB.prepare('UPDATE staff SET last_seen = ? WHERE email = ?').bind(Date.now(), st.email).run()
    return { email: st.email, admin: true, owner: false, name: st.name || nameFrom(st.email) }
  }
  const p = await env.DB.prepare("SELECT * FROM people WHERE email = ? AND COALESCE(status, 'active') = 'active'").bind(s.email).first()
  if (!p) return null
  await env.DB.prepare('UPDATE people SET last_seen = ? WHERE email = ?').bind(Date.now(), p.email).run()
  return { email: p.email, admin: false, name: p.name, client_id: p.client_id, notify: p.notify !== 0, role: p.role || 'admin', sections: parseSections(p.sections) }
}

// Where links in emails point: the preview build that sent them, or the live app.
export function appOrigin(request, env) {
  const o = new URL(request.url)
  if (/\.dh-client-portal\.pages\.dev$/.test(o.hostname) || o.hostname === 'localhost') return o.origin
  return env.APP_URL || 'https://app.dhwebsiteservices.co.uk'
}

// Queue a one-time job and ask the main site to send it (see MAIL_RELAY).
export async function mail(env, request, template, to, data) {
  const id = token(24)
  await env.DB.prepare('INSERT INTO mail_jobs (id, template, recipient, data, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, template, to, JSON.stringify(data), Date.now()).run()
  if (env.DEV_ECHO === '1') return true
  const origin = new URL(request.url).origin
  const app = /\.dh-client-portal\.pages\.dev$/.test(new URL(request.url).hostname) ? origin : undefined
  const r = await fetch(env.MAIL_RELAY, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ job: id, app }) })
  return r.ok
}

export const clientFor = async (env, user, requested) => {
  const id = user.admin ? requested : user.client_id
  if (!id) throw new Err(400, 'Pick a client.')
  const c = await env.DB.prepare('SELECT * FROM clients WHERE id = ?').bind(id).first()
  if (!c) throw new Err(404, 'No such client.')
  return c
}

export const log = (env, user, clientId, action) => env.DB.prepare('INSERT INTO activity (client_id, actor, staff, action, created_at) VALUES (?, ?, ?, ?, ?)')
  .bind(clientId || null, user.admin ? `${user.name || user.email} (DH)` : (user.name || user.email), user.admin ? 1 : 0, action.slice(0, 300), Date.now()).run()

// Email everyone at the client who wants updates. Runs after the response.
export function notifyClient(ctx, c, kind, title, text = '') {
  ctx.waitUntil((async () => {
    const { results } = await ctx.env.DB.prepare("SELECT email, name FROM people WHERE client_id = ? AND notify != 0 AND COALESCE(status, 'active') = 'active'").bind(c.id).all()
    for (const p of results) await mail(ctx.env, ctx.request, 'notify', p.email, { kind, business: c.business, name: p.name || '', title: clean(title, 140), text: clean(text, 600) }).catch(() => {})
  })())
}
// Tell our own inbox something happened on the client side.
export function alertUs(ctx, user, c, what, text = '') {
  ctx.waitUntil(mail(ctx.env, ctx.request, 'alert', null, { who: user.name || user.email, email: user.email, business: c.business, what: clean(what, 140), text: clean(text, 2000) }).catch(() => {}))
}
