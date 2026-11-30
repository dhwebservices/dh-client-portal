// DH client site monitor. The account's 5 free cron triggers are all used,
// so a GitHub Actions schedule (.github/workflows/monitor.yml) calls GET /run
// every 5 minutes instead. A run is skipped if the last one was under 4
// minutes ago, so calling it more often does nothing.
//
// - Loads each client's site and records up/down and response time on the
//   client row (the client's Home shows it).
// - After 2 failures in a row, emails our inbox once; emails again when the
//   site is back.
// - Once a day, looks up the domain's expiry (RDAP) and warns us 30 days out.
//
// Email goes through the website's relay, the same way the client area sends
// it: we write a one-time job to D1 and the relay collects it.

const UA = 'DH-client-monitor/1.0 (+https://www.dhwebsiteservices.co.uk)'
const DAY = 86400000

const token = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('')

async function alert(env, business, what, text) {
  const id = token(24)
  await env.DB.prepare('INSERT INTO mail_jobs (id, template, recipient, data, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id, 'alert', null, JSON.stringify({ who: 'Site monitor', email: '', business, what, text }), Date.now()).run()
  const r = await fetch(env.MAIL_RELAY, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ job: id }) }).catch(() => null)
  if (!r || !r.ok) console.warn('monitor: alert not sent', business, what)
}

async function probe(target) {
  const t0 = Date.now()
  try {
    const r = await fetch(target, { redirect: 'follow', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(10000), cf: { cacheTtl: 0 } })
    const ms = Date.now() - t0
    if (r.status >= 400) return { ok: false, ms, error: `HTTP ${r.status}` }
    const text = await r.text()
    if (text.length < 200) return { ok: false, ms, error: 'Page came back almost empty' }
    return { ok: true, ms }
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, error: /timeout|abort/i.test(String(e)) ? 'No answer within 10 seconds' : String(e).slice(0, 200) }
  }
}

// The registered domain for a site URL, or null for our own preview hosts.
function domainOf(u) {
  let h
  try { h = new URL(u).hostname.toLowerCase().replace(/^www\./, '') } catch { return null }
  if (/\.(pages|workers)\.dev$/.test(h)) return null
  const parts = h.split('.')
  const two = /\.(co|org|ac|gov|ltd|plc|me|net|sch)\.uk$/.test(h)
  return parts.slice(two ? -3 : -2).join('.')
}

async function domainExpiry(domain) {
  const r = await fetch(`https://rdap.org/domain/${domain}`, { headers: { accept: 'application/rdap+json', 'user-agent': UA }, signal: AbortSignal.timeout(10000) }).catch(() => null)
  if (!r || !r.ok) return null
  const j = await r.json().catch(() => null)
  const ev = (j?.events || []).find((e) => /expiration/i.test(e.eventAction || ''))
  return ev?.eventDate ? ev.eventDate.slice(0, 10) : null
}

async function run(env) {
  const { results: clients } = await env.DB.prepare(
    "SELECT c.id, c.business, c.site_url, c.preview_url, m.fails, m.alerted, m.down_since, m.domain_checked_at, m.domain_alerted_at FROM clients c LEFT JOIN monitor m ON m.client_id = c.id WHERE COALESCE(c.site_url, c.preview_url) IS NOT NULL",
  ).all()
  const now = Date.now()
  for (const c of clients) {
    const target = c.site_url || c.preview_url
    const res = await probe(target)
    const fails = res.ok ? 0 : (c.fails || 0) + 1
    const downSince = res.ok ? null : (c.down_since || now)
    let alerted = c.alerted || 0
    if (!res.ok && fails >= 2 && !alerted) {
      await alert(env, c.business, 'website is down', `${target} has failed ${fails} checks in a row (${res.error}). Down since ${new Date(downSince).toISOString().replace('T', ' ').slice(0, 16)} UTC.`)
      alerted = 1
    } else if (res.ok && alerted) {
      const mins = c.down_since ? Math.round((now - c.down_since) / 60000) : null
      await alert(env, c.business, 'website is back up', `${target} is loading again${mins ? ` after about ${mins} minutes` : ''}.`)
      alerted = 0
    }
    await env.DB.batch([
      env.DB.prepare('UPDATE clients SET check_at = ?, check_ok = ?, check_ms = ? WHERE id = ?').bind(now, res.ok ? 1 : 0, res.ms, c.id),
      env.DB.prepare(`INSERT INTO monitor (client_id, fails, down_since, alerted, last_error) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(client_id) DO UPDATE SET fails = excluded.fails, down_since = excluded.down_since, alerted = excluded.alerted, last_error = excluded.last_error`)
        .bind(c.id, fails, downSince, alerted, res.ok ? null : res.error),
    ])

    // Domain expiry, once a day, for live sites on their own domain.
    const domain = c.site_url && domainOf(c.site_url)
    if (domain && (!c.domain_checked_at || c.domain_checked_at < now - DAY)) {
      const expires = await domainExpiry(domain)
      let alertedAt = c.domain_alerted_at
      if (expires) {
        const days = Math.floor((Date.parse(`${expires}T00:00:00Z`) - now) / DAY)
        if (days <= 30 && (!alertedAt || alertedAt < now - 7 * DAY)) {
          await alert(env, c.business, `domain ${domain} expires in ${days} days`, `${domain} expires on ${expires}. Renew it, or tell the client if they hold it themselves.`)
          alertedAt = now
        }
      }
      await env.DB.prepare('UPDATE monitor SET domain = ?, domain_expires = COALESCE(?, domain_expires), domain_checked_at = ?, domain_alerted_at = ? WHERE client_id = ?')
        .bind(domain, expires, now, alertedAt || null, c.id).run()
    }
  }
}

// Claim this run: true if the last one was 4+ minutes ago.
async function claim(env) {
  const now = Date.now()
  const r = await env.DB.prepare('INSERT INTO monitor_runs (id, at) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at WHERE monitor_runs.at < ?')
    .bind(now, now - 4 * 60000).run()
  return r.meta.changes > 0
}

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname
    if (path !== '/run') return new Response('DH client monitor', { status: 404 })
    if (!(await claim(env))) return new Response('skipped: ran under 4 minutes ago\n')
    ctx.waitUntil(run(env))
    return new Response('ok\n')
  },
  async scheduled(event, env, ctx) {
    if (await claim(env)) ctx.waitUntil(run(env))
  },
}
