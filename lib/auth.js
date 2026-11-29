// Sign-in with email and password, set-password links (invites and resets),
// and who can sign in for each client.
//
// Passwords are PBKDF2-SHA256 with a random salt (100,000 rounds, the most
// Workers allow). Links are single-use: an invite lasts 7 days, a reset 2 hours.
// Lockouts: 8 wrong passwords for one email in an hour locks that email for
// the hour and tells us; 30 failures from one connection in an hour blocks it.

import { BLUEPRINTS } from './blueprints.js'
import { DAY, HOUR, json, Err, hex, sha, token, setCookie, isEmail, clean, body, isStaff, owners, ROLES, need, parseSections, mail, appOrigin, clientFor, log } from './core.js'

const ITER = 100000
const enc = (s) => new TextEncoder().encode(s)
const fromHex = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)))

async function pbkdf2(password, saltHex, iterations = ITER) {
  const key = await crypto.subtle.importKey('raw', enc(password), 'PBKDF2', false, ['deriveBits'])
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations }, key, 256))
}
function same(a, b) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

export function passwordProblem(pw, email) {
  if (pw.length < 10) return 'Use at least 10 characters.'
  if (pw.length > 200) return 'That password is too long.'
  if (pw.toLowerCase() === email) return 'Don’t use your email address as your password.'
  if (/^(.)\1+$/.test(pw) || /^(0123456789|1234567890|password\d*|qwertyuiop)$/i.test(pw)) return 'That password is too easy to guess.'
  return null
}

async function setPassword(env, email, pw) {
  const salt = token(16)
  const hash = await pbkdf2(pw, salt)
  await env.DB.prepare('INSERT INTO passwords (email, hash, salt, iterations, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email) DO UPDATE SET hash = excluded.hash, salt = excluded.salt, iterations = excluded.iterations, updated_at = excluded.updated_at')
    .bind(email, hash, salt, ITER, Date.now()).run()
}

// A known, active account: staff, or a client person who isn't blocked.
async function canSignIn(env, email) {
  if (await isStaff(env, email)) return true
  return !!(await env.DB.prepare("SELECT 1 FROM people WHERE email = ? AND COALESCE(status, 'active') = 'active'").bind(email).first())
}

async function failures(env, k) {
  const r = await env.DB.prepare('SELECT n, since FROM login_fails WHERE k = ?').bind(k).first()
  return r && r.since > Date.now() - HOUR ? r.n : 0
}
async function fail(env, k) {
  const now = Date.now()
  await env.DB.prepare('INSERT INTO login_fails (k, n, since) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN since < ? THEN 1 ELSE n + 1 END, since = CASE WHEN since < ? THEN ? ELSE since END')
    .bind(k, now, now - HOUR, now - HOUR, now).run()
  return failures(env, k)
}

async function startSession(env, email) {
  const t = token()
  const now = Date.now()
  await env.DB.prepare('INSERT INTO sessions (token_hash, email, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha(t), email, now, now + 30 * DAY).run()
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now).run()
  return setCookie(t, 30 * 86400)
}

// Make a single-use link and email it. kind: invite (7 days) or reset (2 hours).
export async function sendLink(env, request, email, kind, extra = {}, slug = null) {
  const t = token()
  const life = kind === 'invite' ? 7 * DAY : 2 * HOUR
  await env.DB.prepare('DELETE FROM pw_tokens WHERE email = ? AND kind = ?').bind(email, kind).run()
  await env.DB.prepare('INSERT INTO pw_tokens (token_hash, email, kind, expires_at, created_at) VALUES (?, ?, ?, ?, ?)').bind(await sha(t), email, kind, Date.now() + life, Date.now()).run()
  const link = `${appOrigin(request, env)}/${slug ? `${slug}` : ''}?set=${t}`
  const ok = await mail(env, request, kind, email, { link, ...extra })
  return env.DEV_ECHO === '1' ? { ok, link } : { ok }
}

// ---------------- signed-out routes
export async function authRoutes(ctx, path, method) {
  const { request, env } = ctx
  const ip = request.headers.get('cf-connecting-ip') || 'local'

  if (path === 'auth/login' && method === 'POST') {
    const b = await body(request)
    const email = clean(b.email, 200).toLowerCase()
    const pw = String(b.password || '')
    if (!isEmail(email) || !pw) throw new Err(400, 'Enter your email and password.')
    if (await failures(env, `ip:${ip}`) >= 30) throw new Err(429, 'Too many tries from here. Try again in an hour.')
    if (await failures(env, `em:${email}`) >= 8) throw new Err(429, 'This account is locked for an hour after too many wrong passwords. Use “Forgot your password?” or ring 01443 805303.')
    const row = await env.DB.prepare('SELECT * FROM passwords WHERE email = ?').bind(email).first()
    const ok = row && await canSignIn(env, email) && same(await pbkdf2(pw, row.salt, row.iterations), row.hash)
    if (!ok) {
      await fail(env, `ip:${ip}`)
      const n = await fail(env, `em:${email}`)
      if (n === 8 && await canSignIn(env, email)) ctx.waitUntil(mail(env, request, 'alert', null, { who: email, email, business: 'Client area sign-in', what: 'was locked for an hour after 8 wrong passwords', text: `From ${ip}` }).catch(() => {}))
      throw new Err(400, 'That email and password don’t match. Check them, or use “Forgot your password?”.')
    }
    await env.DB.prepare('DELETE FROM login_fails WHERE k = ?').bind(`em:${email}`).run()
    return json({ ok: true }, 200, { 'set-cookie': await startSession(env, email) })
  }

  if (path === 'auth/forgot' && method === 'POST') {
    const email = clean((await body(request)).email, 200).toLowerCase()
    if (!isEmail(email)) throw new Err(400, 'Enter your email address.')
    // Same answer either way, so the form can't be used to test addresses.
    if (await failures(env, `fg:${ip}`) >= 10) return json({ ok: true })
    await fail(env, `fg:${ip}`)
    if (!await canSignIn(env, email)) return json({ ok: true })
    const recent = await env.DB.prepare("SELECT created_at FROM pw_tokens WHERE email = ? AND kind = 'reset'").bind(email).first()
    if (recent && recent.created_at > Date.now() - 60000) return json({ ok: true })
    const own = await env.DB.prepare('SELECT c.slug FROM people p JOIN clients c ON c.id = p.client_id WHERE p.email = ?').bind(email).first()
    const r = await sendLink(env, request, email, 'reset', {}, own?.slug || null)
    return json({ ok: true, ...(r.link ? { dev_link: r.link } : {}) })
  }

  // What a set-password link is for, so the page can greet them.
  if (path === 'auth/link' && method === 'GET') {
    const t = new URL(request.url).searchParams.get('t') || ''
    const row = /^[a-f0-9]{64}$/.test(t) && await env.DB.prepare('SELECT email, kind FROM pw_tokens WHERE token_hash = ? AND expires_at > ?').bind(await sha(t), Date.now()).first()
    if (!row) throw new Err(404, 'That link has run out or has already been used. Ask for a new one with “Forgot your password?”.')
    return json({ email: row.email, kind: row.kind })
  }

  if (path === 'auth/set' && method === 'POST') {
    const b = await body(request)
    const t = String(b.token || '')
    const pw = String(b.password || '')
    const row = /^[a-f0-9]{64}$/.test(t) && await env.DB.prepare('SELECT * FROM pw_tokens WHERE token_hash = ? AND expires_at > ?').bind(await sha(t), Date.now()).first()
    if (!row) throw new Err(400, 'That link has run out or has already been used. Ask for a new one with “Forgot your password?”.')
    const problem = passwordProblem(pw, row.email)
    if (problem) throw new Err(400, problem)
    if (!await canSignIn(env, row.email)) throw new Err(400, 'This account isn’t active any more. Ring 01443 805303.')
    await setPassword(env, row.email, pw)
    // Every other session and link for this email stops working.
    await env.DB.batch([
      env.DB.prepare('DELETE FROM pw_tokens WHERE email = ?').bind(row.email),
      env.DB.prepare('DELETE FROM sessions WHERE email = ?').bind(row.email),
      env.DB.prepare('DELETE FROM login_fails WHERE k = ?').bind(`em:${row.email}`),
    ])
    return json({ ok: true }, 200, { 'set-cookie': await startSession(env, row.email) })
  }

  // A client's branded sign-in page (app.dhwebsiteservices.co.uk/<slug>).
  const brand = path.match(/^brand\/([a-z0-9-]{2,40})$/)
  if (brand && method === 'GET') {
    const c = await env.DB.prepare('SELECT business, blueprint, site_origin, site_url, preview_url FROM clients WHERE slug = ?').bind(brand[1]).first()
    const theme = c && BLUEPRINTS[c.blueprint]?.theme
    return json({ business: c?.business || null, theme: theme ? { ...theme, site: (c.site_url || c.site_origin || c.preview_url || '').replace(/\/+$/, '') } : null })
  }

  return null
}

// ---------------- signed-in routes: change my password, and people
export async function peopleRoutes(ctx, user, path, method, q) {
  const { request, env } = ctx

  if (path === 'me/password' && method === 'POST') {
    const b = await body(request)
    const row = await env.DB.prepare('SELECT * FROM passwords WHERE email = ?').bind(user.email).first()
    if (!row || !same(await pbkdf2(String(b.current || ''), row.salt, row.iterations), row.hash)) throw new Err(400, 'Your current password isn’t right.')
    const problem = passwordProblem(String(b.password || ''), user.email)
    if (problem) throw new Err(400, problem)
    await setPassword(env, user.email, String(b.password))
    await env.DB.prepare('DELETE FROM sessions WHERE email = ?').bind(user.email).run()
    return json({ ok: true }, 200, { 'set-cookie': await startSession(env, user.email) })
  }

  if (path === 'people' && method === 'GET') {
    const c = await clientFor(env, user, q.get('client'))
    need(user, 'people')
    const { results } = await env.DB.prepare(`SELECT p.email, p.name, p.role, p.sections, COALESCE(p.status, 'active') AS status, p.last_seen, p.notify, p.created_at,
        (SELECT 1 FROM passwords w WHERE w.email = p.email) AS has_password
      FROM people p WHERE p.client_id = ? ORDER BY p.created_at`).bind(c.id).all()
    return json({ roles: ROLES, people: results.map((p) => ({ ...p, sections: parseSections(p.sections) })) })
  }

  if (path === 'people' && (method === 'POST' || method === 'PATCH')) {
    const b = await body(request)
    const c = await clientFor(env, user, b.client)
    need(user, 'people')
    const email = clean(b.email, 200).toLowerCase()
    if (!isEmail(email)) throw new Err(400, 'Enter their email address.')
    if (email === user.email && !user.admin) throw new Err(400, 'You can’t change your own access. Ask another admin, or ring 01443 805303.')
    const role = ROLES[b.role] ? b.role : 'editor'
    const sections = role === 'limited' ? JSON.stringify((Array.isArray(b.sections) ? b.sections : []).map(String).slice(0, 30)) : null
    const existing = await env.DB.prepare('SELECT * FROM people WHERE email = ?').bind(email).first()
    if (method === 'POST') {
      if (await isStaff(env, email) || owners(env).includes(email)) throw new Err(400, 'That is a DH staff address.')
      if (existing && existing.client_id !== c.id) throw new Err(409, 'That email is already set up for another business.')
      if (existing) throw new Err(409, 'They’re already on the list.')
      await env.DB.prepare("INSERT INTO people (email, client_id, name, role, sections, status, created_at) VALUES (?, ?, ?, ?, ?, 'active', ?)")
        .bind(email, c.id, clean(b.name, 100) || null, role, sections, Date.now()).run()
      await log(env, user, c.id, `Gave ${email} access (${role})`)
      let invited = false
      if (b.invite) invited = (await sendLink(env, request, email, 'invite', { name: clean(b.name, 100), business: c.business }, c.slug)).ok
      return json({ ok: true, invited })
    }
    if (!existing || existing.client_id !== c.id) throw new Err(404, 'They’re not on the list.')
    const status = ['active', 'blocked'].includes(b.status) ? b.status : (existing.status || 'active')
    await env.DB.prepare('UPDATE people SET name = ?, role = ?, sections = ?, status = ? WHERE email = ?')
      .bind(b.name !== undefined ? clean(b.name, 100) || null : existing.name, role, sections, status, email).run()
    if (status === 'blocked') await env.DB.prepare('DELETE FROM sessions WHERE email = ?').bind(email).run()
    await log(env, user, c.id, status === 'blocked' && existing.status !== 'blocked' ? `Blocked ${email}` : `Changed ${email}'s access (${role})`)
    return json({ ok: true })
  }

  if (path === 'people' && method === 'DELETE') {
    const c = await clientFor(env, user, q.get('client'))
    need(user, 'people')
    const email = clean(q.get('email'), 200).toLowerCase()
    if (email === user.email && !user.admin) throw new Err(400, 'You can’t remove yourself.')
    const p = await env.DB.prepare('SELECT client_id FROM people WHERE email = ?').bind(email).first()
    if (!p || p.client_id !== c.id) throw new Err(404, 'They’re not on the list.')
    await env.DB.batch([
      env.DB.prepare('DELETE FROM people WHERE email = ?').bind(email),
      env.DB.prepare('DELETE FROM sessions WHERE email = ?').bind(email),
      env.DB.prepare('DELETE FROM passwords WHERE email = ?').bind(email),
      env.DB.prepare('DELETE FROM pw_tokens WHERE email = ?').bind(email),
    ])
    await log(env, user, c.id, `Removed ${email}'s access`)
    return json({ ok: true })
  }

  // Send someone an invite (no password yet) or a reset link.
  if (path === 'people/link' && method === 'POST') {
    const b = await body(request)
    const c = await clientFor(env, user, b.client)
    need(user, 'people')
    const email = clean(b.email, 200).toLowerCase()
    const p = await env.DB.prepare("SELECT * FROM people WHERE email = ? AND COALESCE(status, 'active') = 'active'").bind(email).first()
    if (!p || p.client_id !== c.id) throw new Err(404, 'They’re not on the list, or they’re blocked.')
    const has = await env.DB.prepare('SELECT 1 FROM passwords WHERE email = ?').bind(email).first()
    const kind = has ? 'reset' : 'invite'
    const r = await sendLink(env, request, email, kind, { name: p.name || '', business: c.business }, c.slug)
    await log(env, user, c.id, `Sent ${email} ${kind === 'invite' ? 'an invite' : 'a password reset link'}`)
    return json({ ok: r.ok, kind, ...(r.link ? { dev_link: r.link } : {}) })
  }

  return null
}

