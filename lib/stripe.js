// Stripe billing for the client area.
//
// Stripe runs the money: invoices, care-plan subscriptions, reminders and
// receipts. We only mirror what Stripe says into the invoices table and the
// client's plan line, so Billing shows it alongside any invoice added by hand.
//
// Needs STRIPE_KEY (a restricted key: Customers, Invoices, Subscriptions read;
// Customer portal write) and, for live updates, STRIPE_WEBHOOK_SECRET. Without
// them everything here quietly does nothing and Billing works as before.

import { Err, clean } from './core.js'

const API = 'https://api.stripe.com/v1'
const SYNC_EVERY = 10 * 60000

export const stripeOn = (env) => !!env.STRIPE_KEY

async function call(env, method, path, form) {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${env.STRIPE_KEY}`, ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), 'stripe-version': '2024-06-20' },
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(10000),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Err(502, `Stripe said: ${j?.error?.message || r.status}`)
  return j
}

const ymd = (secs) => (secs ? new Date(secs * 1000).toISOString().slice(0, 10) : null)
const STATUS = { paid: 'paid', open: 'due', void: 'void', uncollectible: 'void' }

function describe(inv) {
  if (inv.description) return clean(inv.description, 200)
  const lines = inv.lines?.data || []
  if (lines.length) return clean(lines.map((l) => l.description).filter(Boolean).join(', '), 200) || 'Invoice'
  return inv.billing_reason === 'subscription_cycle' ? 'Care plan' : 'Invoice'
}

// Copy this client's Stripe invoices and care plan into our tables.
// Returns the client row as it now stands.
export async function syncStripe(env, c, { force = false } = {}) {
  if (!stripeOn(env) || !c.stripe_customer) return c
  if (!force && c.stripe_synced_at && c.stripe_synced_at > Date.now() - SYNC_EVERY) return c
  const cus = encodeURIComponent(c.stripe_customer)
  const [invs, subs] = await Promise.all([
    call(env, 'GET', `/invoices?customer=${cus}&limit=50`),
    call(env, 'GET', `/subscriptions?customer=${cus}&status=all&limit=10`),
  ])
  const stmts = []
  for (const inv of invs.data || []) {
    const status = STATUS[inv.status]
    if (!status) continue // drafts stay in Stripe until they're sent
    const paidAt = inv.status_transitions?.paid_at ? inv.status_transitions.paid_at * 1000 : null
    stmts.push(env.DB.prepare(`INSERT INTO invoices (id, client_id, number, description, amount_pence, due_date, pay_url, file_url, status, paid_at, created_at, stripe_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET number = excluded.number, description = excluded.description, amount_pence = excluded.amount_pence,
        due_date = excluded.due_date, pay_url = excluded.pay_url, file_url = excluded.file_url, status = excluded.status, paid_at = excluded.paid_at`)
      .bind(`st_${inv.id}`, c.id, inv.number || null, describe(inv), inv.total ?? inv.amount_due ?? 0,
        ymd(inv.due_date), status === 'due' ? inv.hosted_invoice_url || null : null, inv.invoice_pdf || inv.hosted_invoice_url || null,
        status, paidAt, (inv.created || 0) * 1000, inv.id))
  }
  // The care plan line: the newest live subscription, if there is one.
  const live = (subs.data || []).filter((s) => ['active', 'trialing', 'past_due'].includes(s.status)).sort((a, b) => b.created - a.created)[0]
  let plan = c.plan, renews = c.plan_renews
  if (live) {
    const item = live.items?.data?.[0]
    const price = item?.price
    const amt = price?.unit_amount != null ? `£${(price.unit_amount / 100).toFixed(price.unit_amount % 100 ? 2 : 0)}` : ''
    const per = price?.recurring?.interval === 'year' ? 'a year' : 'a month'
    const name = live.description || item?.price?.nickname || 'Care plan'
    plan = clean(`${name}${amt ? `, ${amt} ${per}` : ''}${live.status === 'past_due' ? ' (payment overdue)' : ''}`, 200)
    renews = ymd(live.current_period_end ?? item?.current_period_end)
    if (live.cancel_at_period_end) plan = clean(`${plan} (ends ${renews})`, 200)
  }
  stmts.push(env.DB.prepare('UPDATE clients SET plan = ?, plan_renews = ?, stripe_synced_at = ? WHERE id = ?').bind(plan, renews, Date.now(), c.id))
  await env.DB.batch(stmts)
  return { ...c, plan, plan_renews: renews, stripe_synced_at: Date.now() }
}

// Stripe's own page for changing the card or Direct Debit and seeing receipts.
export async function portalLink(env, c, back) {
  if (!stripeOn(env)) throw new Err(400, 'Online payments aren’t switched on yet. Ring 01443 805303 and we’ll sort it.')
  if (!c.stripe_customer) throw new Err(400, 'We haven’t set up card payments for your account yet. Ring 01443 805303 and we’ll sort it.')
  const s = await call(env, 'POST', '/billing_portal/sessions', { customer: c.stripe_customer, return_url: back })
  return s.url
}

// Staff: find the Stripe customer for a client by the emails we have for them.
export async function findCustomers(env, emails) {
  if (!stripeOn(env)) throw new Err(400, 'STRIPE_KEY isn’t set on the client area.')
  const out = new Map()
  for (const e of emails.slice(0, 10)) {
    const j = await call(env, 'GET', `/customers?email=${encodeURIComponent(e)}&limit=5`)
    for (const cu of j.data || []) out.set(cu.id, { id: cu.id, name: cu.name || '', email: cu.email || '', created: cu.created * 1000 })
  }
  return [...out.values()]
}

export async function checkCustomer(env, id) {
  if (!/^cus_[A-Za-z0-9]{6,40}$/.test(String(id || ''))) throw new Err(400, 'A Stripe customer ID starts with cus_.')
  const cu = await call(env, 'GET', `/customers/${id}`)
  if (cu.deleted) throw new Err(400, 'That Stripe customer has been deleted.')
  return cu
}

// ---------------- webhook

async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function same(a, b) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}

// Check Stripe's signature header and return the event, or throw.
export async function verifyEvent(env, request) {
  if (!env.STRIPE_WEBHOOK_SECRET) throw new Err(503, 'Webhook not set up.')
  const raw = await request.text()
  const head = request.headers.get('stripe-signature') || ''
  const parts = Object.fromEntries(head.split(',').map((p) => p.split('=')).filter((p) => p.length === 2).map(([k, v]) => [k.trim(), v.trim()]))
  const sigs = head.split(',').filter((p) => p.trim().startsWith('v1=')).map((p) => p.trim().slice(3))
  const t = Number(parts.t)
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - t) > 300) throw new Err(400, 'Bad signature.')
  const want = await hmac(env.STRIPE_WEBHOOK_SECRET, `${t}.${raw}`)
  if (!sigs.some((s) => same(s, want))) throw new Err(400, 'Bad signature.')
  return JSON.parse(raw)
}

// What each event means for the client, in plain words. Null = just resync.
export function eventNote(ev) {
  const o = ev.data?.object || {}
  const amt = (p) => `£${((p || 0) / 100).toFixed(2)}`
  switch (ev.type) {
    case 'invoice.finalized': return o.billing_reason === 'subscription_cycle' ? null : { kind: 'invoice', title: `New invoice: ${describe(o)}`, text: `${amt(o.total)}${o.due_date ? `, due ${ymd(o.due_date)}` : ''}`, us: false }
    case 'invoice.paid': return { kind: 'invoice', title: `Payment received: ${amt(o.amount_paid)}`, text: `Thank you. ${describe(o)}.`, us: true }
    case 'invoice.payment_failed': return { kind: 'invoice', title: `A payment didn’t go through: ${amt(o.amount_due)}`, text: 'Stripe will try again. To change your card or Direct Debit, open Billing and choose “Update payment details”.', us: true }
    case 'invoice.overdue': return { kind: 'invoice', title: `An invoice is overdue: ${amt(o.amount_due)}`, text: describe(o), us: true }
    case 'customer.subscription.deleted': return { kind: 'plan', title: 'Your care plan has ended', text: 'Ring 01443 805303 if this isn’t what you expected.', us: true }
    default: return null
  }
}
