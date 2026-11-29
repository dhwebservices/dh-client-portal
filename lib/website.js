// Website content for clients whose site runs on the DH site kit.
//
// Signed-in routes: the editor (read, save, undo), photo uploads, enquiries.
// Site routes: the client's site fetches its content and hands over form
// entries, using its site key plus a secret (only the hash is stored here).
// After every save we tell the site to drop its cached copy, signed with that
// hash, so changes show within seconds.

import { json, Err, sha, token, clean, body, can, need, clientFor, log } from './core.js'
import { BLUEPRINTS, validate, sectionOf } from './blueprints.js'

const CHUNK = 1024 * 1024
const PHOTO_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }
const PHOTO_KEY = /^[0-9a-f]{32}\.(jpg|png|webp)$/
const KEEP_VERSIONS = 30

export const blueprintFor = (c) => (c.blueprint && BLUEPRINTS[c.blueprint]) || null

async function readContent(env, clientId) {
  const { results } = await env.DB.prepare('SELECT coll, value, updated_at, updated_by FROM site_content WHERE client_id = ?').bind(clientId).all()
  const content = {}, meta = {}
  for (const r of results) { content[r.coll] = JSON.parse(r.value); meta[r.coll] = { updated_at: r.updated_at, updated_by: r.updated_by } }
  return { content, meta }
}

// Tell the site its content changed. Signed with the stored hash so nobody
// else can make the site refetch over and over.
export async function refreshSite(env, c) {
  if (!c.site_origin || !c.site_secret_hash) return false
  const ts = String(Date.now())
  const sig = await sha(`${c.site_secret_hash}:${ts}`)
  const r = await fetch(`${c.site_origin}/dh-kit/refresh`, { method: 'POST', headers: { 'x-dh-ts': ts, 'x-dh-sig': sig }, signal: AbortSignal.timeout(6000) }).catch(() => null)
  return !!r?.ok
}

async function saveColl(ctx, user, c, name, value, action) {
  const { env } = ctx
  const now = Date.now()
  const who = user.admin ? 'DH Website Services' : (user.name || user.email)
  const prev = await env.DB.prepare('SELECT value FROM site_content WHERE client_id = ? AND coll = ?').bind(c.id, name).first()
  await env.DB.batch([
    env.DB.prepare('INSERT INTO site_versions (client_id, coll, value, created_at, created_by) VALUES (?, ?, ?, ?, ?)').bind(c.id, name, prev ? prev.value : null, now, who),
    env.DB.prepare('INSERT INTO site_content (client_id, coll, value, updated_at, updated_by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(client_id, coll) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
      .bind(c.id, name, JSON.stringify(value), now, who),
    env.DB.prepare('DELETE FROM site_versions WHERE client_id = ? AND coll = ? AND id NOT IN (SELECT id FROM site_versions WHERE client_id = ? AND coll = ? ORDER BY id DESC LIMIT ?)').bind(c.id, name, c.id, name, KEEP_VERSIONS),
  ])
  await log(env, user, c.id, action)
  ctx.waitUntil(refreshSite(env, c))
}

async function sitePhoto(env, key) {
  const p = await env.DB.prepare('SELECT * FROM site_photos WHERE key = ?').bind(key).first()
  if (!p) return null
  const { results } = await env.DB.prepare('SELECT data FROM site_photo_chunks WHERE key = ? ORDER BY idx').bind(key).all()
  return { type: p.type, blob: new Blob(results.map((r) => new Uint8Array(r.data)), { type: p.type }) }
}

// The site proves who it is with its public site key and its secret.
async function siteAuth(request, env) {
  const key = request.headers.get('x-site-key') || ''
  const secret = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!/^[a-f0-9]{16}$/.test(key) || secret.length < 32) throw new Err(401, 'Unknown site.')
  const c = await env.DB.prepare('SELECT * FROM clients WHERE site_key = ?').bind(key).first()
  if (!c || !c.site_secret_hash || c.site_secret_hash !== await sha(secret)) throw new Err(401, 'Unknown site.')
  return c
}

// ---------------- routes the client's own website calls
export async function siteRoutes(ctx, path, method) {
  const { request, env } = ctx

  const photo = path.match(/^site\/photo\/([0-9a-f]{32}\.(?:jpg|png|webp))$/)
  if (photo && method === 'GET') {
    const p = await sitePhoto(env, photo[1])
    if (!p) return new Response('Not found', { status: 404 })
    return new Response(p.blob, { headers: { 'content-type': p.type, 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } })
  }

  if (path === 'site/content' && method === 'GET') {
    const c = await siteAuth(request, env)
    const { content, meta } = await readContent(env, c.id)
    const version = Math.max(0, ...Object.values(meta).map((m) => m.updated_at))
    return json({ content, version })
  }

  if (path === 'site/enquiry' && method === 'POST') {
    const c = await siteAuth(request, env)
    const bp = blueprintFor(c)
    const b = await body(request)
    const form = clean(b.form, 40)
    if (!bp?.forms?.[form]) throw new Err(400, 'Unknown form.')
    const fields = {}
    for (const [k, v] of Object.entries(b.fields || {}).slice(0, 40)) {
      const key = clean(k, 60), val = clean(v, 5000)
      if (key && val) fields[key] = val
    }
    if (!Object.keys(fields).length) throw new Err(400, 'Empty form.')
    const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fields.email || '') ? fields.email.toLowerCase() : null
    const name = clean(fields.name || fields.business || fields.organisation || '', 120) || null
    const id = crypto.randomUUID()
    const at = Number.isFinite(Date.parse(b.at)) ? Date.parse(b.at) : Date.now()
    await env.DB.prepare("INSERT INTO enquiries (id, client_id, form, fields, email, name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'new', ?)")
      .bind(id, c.id, form, JSON.stringify(fields), email, name, at).run()
    return json({ ok: true, id })
  }

  return null
}

// ---------------- signed-in routes
export async function websiteRoutes(ctx, user, path, method, q) {
  const { request, env } = ctx

  if (path === 'website' && method === 'GET') {
    const c = await clientFor(env, user, q.get('client'))
    const bp = blueprintFor(c)
    if (!bp) throw new Err(404, 'There’s no website editor for this business yet.')
    const sections = bp.sections.filter((s) => can(user, `site:${s.key}`))
    const colls = sections.flatMap((s) => s.collections)
    const { content, meta } = await readContent(env, c.id)
    const { results } = await env.DB.prepare('SELECT coll, COUNT(*) AS n FROM site_versions WHERE client_id = ? GROUP BY coll').bind(c.id).all()
    const undo = Object.fromEntries(results.filter((r) => colls.includes(r.coll)).map((r) => [r.coll, r.n]))
    return json({
      site: c.site_url || c.preview_url || c.site_origin || null,
      sections,
      collections: Object.fromEntries(colls.map((k) => [k, bp.collections[k]])),
      content: Object.fromEntries(colls.map((k) => [k, content[k] ?? null])),
      meta: Object.fromEntries(colls.filter((k) => meta[k]).map((k) => [k, meta[k]])),
      undo,
    })
  }

  const save = path.match(/^website\/([a-z_]{2,30})$/)
  if (save && method === 'PUT') {
    const b = await body(request)
    const c = await clientFor(env, user, b.client)
    const bp = blueprintFor(c)
    const name = save[1]
    if (!bp?.collections[name]) throw new Err(404, 'Unknown section.')
    need(user, `site:${sectionOf(bp, name)}`)
    const r = validate(bp, name, b.value)
    if (r.error) throw new Err(400, r.error)
    await saveColl(ctx, user, c, name, r.value, `Updated ${bp.collections[name].title} on the website`)
    return json({ ok: true, value: r.value })
  }

  const undo = path.match(/^website\/([a-z_]{2,30})\/undo$/)
  if (undo && method === 'POST') {
    const b = await body(request)
    const c = await clientFor(env, user, b.client)
    const bp = blueprintFor(c)
    const name = undo[1]
    if (!bp?.collections[name]) throw new Err(404, 'Unknown section.')
    need(user, `site:${sectionOf(bp, name)}`)
    const v = await env.DB.prepare('SELECT * FROM site_versions WHERE client_id = ? AND coll = ? ORDER BY id DESC LIMIT 1').bind(c.id, name).first()
    if (!v) throw new Err(400, 'There’s nothing to undo.')
    const who = user.admin ? 'DH Website Services' : (user.name || user.email)
    await env.DB.batch([
      v.value == null
        ? env.DB.prepare('DELETE FROM site_content WHERE client_id = ? AND coll = ?').bind(c.id, name)
        : env.DB.prepare('INSERT INTO site_content (client_id, coll, value, updated_at, updated_by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(client_id, coll) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by').bind(c.id, name, v.value, Date.now(), who),
      env.DB.prepare('DELETE FROM site_versions WHERE id = ?').bind(v.id),
    ])
    await log(env, user, c.id, `Undid the last change to ${bp.collections[name].title}`)
    ctx.waitUntil(refreshSite(env, c))
    return json({ ok: true, value: v.value == null ? null : JSON.parse(v.value) })
  }

  if (path === 'website/photo' && method === 'POST') {
    const c = await clientFor(env, user, q.get('client'))
    const bp = blueprintFor(c)
    if (!bp || !bp.sections.some((s) => can(user, `site:${s.key}`))) throw new Err(403, 'You don’t have access to that.')
    const type = String(request.headers.get('content-type') || '').split(';')[0].trim()
    if (!PHOTO_TYPES[type]) throw new Err(415, 'Use a JPEG, PNG or WebP photo.')
    const buf = await request.arrayBuffer()
    if (!buf.byteLength) throw new Err(400, 'The photo was empty.')
    if (buf.byteLength > 5 * CHUNK) throw new Err(413, 'That photo is too big. Try a smaller one.')
    const key = `${token(16)}.${PHOTO_TYPES[type]}`
    const chunks = Math.ceil(buf.byteLength / CHUNK)
    const stmts = [env.DB.prepare('INSERT INTO site_photos (key, client_id, type, size, chunks, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(key, c.id, type, buf.byteLength, chunks, Date.now(), user.email)]
    for (let i = 0; i < chunks; i++) stmts.push(env.DB.prepare('INSERT INTO site_photo_chunks (key, idx, data) VALUES (?, ?, ?)').bind(key, i, buf.slice(i * CHUNK, (i + 1) * CHUNK)))
    await env.DB.batch(stmts)
    return json({ photo: key }, 201)
  }

  // ---------------- enquiries from the website's forms
  if (path === 'enquiries' && method === 'GET') {
    const c = await clientFor(env, user, q.get('client'))
    need(user, 'enquiries')
    const { results } = await env.DB.prepare('SELECT * FROM enquiries WHERE client_id = ? ORDER BY created_at DESC LIMIT 1000').bind(c.id).all()
    return json({ forms: blueprintFor(c)?.forms || {}, enquiries: results.map((e) => ({ ...e, fields: JSON.parse(e.fields) })) })
  }

  const enq = path.match(/^enquiries\/([\w-]{36})$/)
  if (enq && (method === 'PATCH' || method === 'DELETE')) {
    const e = await env.DB.prepare('SELECT * FROM enquiries WHERE id = ?').bind(enq[1]).first()
    if (!e) throw new Err(404, 'Not found.')
    const c = await clientFor(env, user, e.client_id)
    if (c.id !== e.client_id) throw new Err(404, 'Not found.')
    if (method === 'DELETE') {
      if (!user.admin && user.role !== 'admin') throw new Err(403, 'Only an admin can delete enquiries.')
      await env.DB.prepare('DELETE FROM enquiries WHERE id = ?').bind(e.id).run()
      await log(env, user, c.id, `Deleted a ${e.form} enquiry`)
      return json({ ok: true })
    }
    need(user, 'enquiries:edit')
    const b = await body(request)
    const status = ['new', 'replied', 'done'].includes(b.status) ? b.status : e.status
    const note = b.note !== undefined ? clean(b.note, 2000) || null : e.note
    await env.DB.prepare('UPDATE enquiries SET status = ?, note = ?, updated_at = ? WHERE id = ?').bind(status, note, Date.now(), e.id).run()
    return json({ ok: true })
  }

  // ---------------- staff: connect a site to the kit
  const secret = path.match(/^admin\/clients\/([\w-]+)\/site-secret$/)
  if (secret && method === 'POST') {
    if (!user.admin) throw new Err(403, 'Not allowed.')
    const c = await clientFor(env, user, secret[1])
    const s = token(32)
    const key = c.site_key || token(8)
    await env.DB.prepare('UPDATE clients SET site_secret_hash = ?, site_key = ? WHERE id = ?').bind(await sha(s), key, c.id).run()
    await log(env, user, c.id, 'Made a new site kit secret')
    return json({ ok: true, site_key: key, secret: s })
  }

  const ping = path.match(/^admin\/clients\/([\w-]+)\/refresh$/)
  if (ping && method === 'POST') {
    if (!user.admin) throw new Err(403, 'Not allowed.')
    const c = await clientFor(env, user, ping[1])
    return json({ ok: await refreshSite(env, c) })
  }

  return null
}

