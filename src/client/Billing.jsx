import { useState } from 'react'
import { api, money, date, ymd } from '../api'
import { Saver, useForm } from '../ui'

function invoiceState(inv) {
  if (inv.status === 'paid') return ['Paid', 'pill--ok']
  if (inv.due_date && new Date(`${inv.due_date}T23:59:59`) < new Date()) return ['Overdue', 'pill--red']
  return ['Due', 'pill--warn']
}

export default function Billing({ data, admin, clientId, reload }) {
  const { client, invoices } = data
  const due = invoices.filter((i) => i.status === 'due')
  const paid = invoices.filter((i) => i.status === 'paid')
  const year = new Date().getFullYear()
  const paidThisYear = paid.filter((i) => new Date(i.paid_at).getFullYear() === year).reduce((s, i) => s + i.amount_pence, 0)

  return (
    <div className="stack">
      <div className="kpis kpis--3">
        <div className="kpi"><span className="kpi__label">To pay</span><span className="kpi__value">{money(due.reduce((s, i) => s + i.amount_pence, 0))}</span><span className="meta">{due.length ? `${due.length} ${due.length === 1 ? 'invoice' : 'invoices'}` : 'All paid up'}</span></div>
        <div className="kpi"><span className="kpi__label">Paid in {year}</span><span className="kpi__value">{money(paidThisYear)}</span><span className="meta">VAT included</span></div>
        <div className="kpi"><span className="kpi__label">Your plan</span><span className="kpi__value kpi__value--sm">{client.plan || '–'}</span><span className="meta">{client.plan_renews ? `Renews ${ymd(client.plan_renews)}` : ' '}</span></div>
      </div>

      <section className="section">
        <h2>To pay</h2>
        {due.length === 0 ? <p className="empty">Nothing to pay right now.</p> : <InvoiceList list={due} admin={admin} reload={reload} />}
        {!admin && due.some((i) => !i.pay_url) && <p className="hint" style={{ marginTop: 14 }}>To pay by bank transfer, use the details on the invoice, or ring 01443 805303.</p>}
        {admin && <NewInvoice clientId={clientId} reload={reload} />}
      </section>

      <section className="section">
        <h2>Paid</h2>
        {paid.length === 0 ? <p className="empty">Paid invoices and receipts will be kept here.</p> : <InvoiceList list={paid} admin={admin} reload={reload} />}
      </section>

      {!admin && client.stripe_customer && <PaymentDetails clientId={clientId} />}

      {admin && <StripeLink client={client} clientId={clientId} reload={reload} />}

      {!admin && client.plan && (
        <section className="section">
          <h2>About your care plan</h2>
          <p className="hint">Your plan covers hosting, the security certificate, backups and updates for your website. The notice period and any minimum term are in your agreement. To change your plan, email us or ring 01443 805303.</p>
        </section>
      )}
    </div>
  )
}

function InvoiceList({ list, admin, reload }) {
  const mark = async (id, status) => { await api(`admin/invoices/${id}`, { method: 'PATCH', body: { status } }); reload() }
  return (
    <ul className="list">
      {list.map((inv) => {
        const [label, cls] = invoiceState(inv)
        return (
          <li key={inv.id} className="inv">
            <div style={{ minWidth: 0 }}>
              <p style={{ fontWeight: 600 }}>{inv.description}</p>
              <p className="meta">{inv.number ? `${inv.number} · ` : ''}{inv.status === 'paid' ? `Paid ${date(inv.paid_at)}` : inv.due_date ? `Due ${ymd(inv.due_date)}` : `Sent ${date(inv.created_at)}`}</p>
            </div>
            <div className="inv__amt">{money(inv.amount_pence)}</div>
            <div className="inv__act">
              <span className={`pill ${cls}`}>{label}</span>
              {inv.status === 'due' && inv.pay_url && <a className="btn btn--small" href={inv.pay_url} target="_blank" rel="noreferrer">Pay by card</a>}
              {inv.file_url && <a className="link" href={inv.file_url} target="_blank" rel="noreferrer">{inv.status === 'paid' ? 'Receipt / invoice' : 'View invoice'}</a>}
              {admin && inv.stripe_id && <span className="meta">From Stripe</span>}
              {admin && !inv.stripe_id && inv.status === 'due' && <button className="link" onClick={() => mark(inv.id, 'paid')}>Mark paid</button>}
              {admin && !inv.stripe_id && inv.status === 'paid' && <button className="link" onClick={() => mark(inv.id, 'due')}>Mark unpaid</button>}
              {admin && !inv.stripe_id && <button className="link" style={{ color: 'var(--mid)' }} onClick={() => mark(inv.id, 'void')}>Remove</button>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function NewInvoice({ clientId, reload }) {
  const blank = { number: '', description: '', amount: '', due_date: '', pay_url: '', file_url: '' }
  const [form, set, setForm] = useForm(blank)
  const [open, setOpen] = useState(false)
  if (!open) return <button className="link" style={{ marginTop: 14 }} onClick={() => setOpen(true)}>Add invoice</button>
  return (
    <div className="edit">
      <Saver label="Add invoice" reset={() => setForm(blank)} onSave={async () => { await api('admin/invoices', { method: 'POST', body: { client: clientId, ...form } }); reload() }}>
        <div className="field"><label>What it’s for</label><input value={form.description} onChange={set('description')} placeholder="Website build: 50% deposit" /></div>
        <div className="row">
          <div className="field"><label>Amount to pay, inc. VAT (£)</label><input inputMode="decimal" value={form.amount} onChange={set('amount')} /></div>
          <div className="field"><label>Due date</label><input type="date" value={form.due_date} onChange={set('due_date')} /></div>
          <div className="field"><label>Invoice number</label><input value={form.number} onChange={set('number')} /></div>
        </div>
        <div className="row">
          <div className="field"><label>Pay-by-card link (optional)</label><input value={form.pay_url} onChange={set('pay_url')} placeholder="https://buy.stripe.com/…" /></div>
          <div className="field"><label>Invoice PDF link (optional)</label><input value={form.file_url} onChange={set('file_url')} placeholder="https://" /></div>
        </div>
        <p className="hint" style={{ marginBottom: 12 }}>The client gets an email about it.</p>
      </Saver>
      <button className="link" onClick={() => setOpen(false)}>Close</button>
    </div>
  )
}

function PaymentDetails({ clientId }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const open = async () => {
    setBusy(true); setErr('')
    try {
      const r = await api('billing/portal', { method: 'POST', body: { client: clientId } })
      window.location.href = r.url
    } catch (e) { setErr(e.message); setBusy(false) }
  }
  return (
    <section className="section">
      <h2>Payment details</h2>
      <p className="hint" style={{ marginBottom: 12 }}>Change your card or Direct Debit, or download past receipts. This opens Stripe, who handle our payments, so your card details never pass through us.</p>
      <button className="btn" onClick={open} disabled={busy}>{busy ? 'Opening…' : 'Update payment details'}</button>
      {err && <p className="error" style={{ marginTop: 10 }}>{err}</p>}
    </section>
  )
}

function StripeLink({ client, clientId, reload }) {
  const [found, setFound] = useState(null)
  const [id, setId] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn() } catch (e) { setErr(e.message) } setBusy(false) }
  const find = () => run(async () => setFound(await api(`admin/stripe/find?client=${clientId}`)))
  const link = (customer) => run(async () => { await api('admin/stripe/link', { method: 'POST', body: { client: clientId, customer } }); setFound(null); setId(''); reload() })
  const sync = () => run(async () => { await api('admin/stripe/sync', { method: 'POST', body: { client: clientId } }); reload() })
  return (
    <section className="section">
      <h2>Stripe</h2>
      {client.stripe_customer ? (
        <>
          <p className="hint" style={{ marginBottom: 12 }}>Linked to <b>{client.stripe_customer}</b>. Invoices and the care plan come from Stripe and update by themselves when a payment lands.{client.stripe_synced_at ? ` Last checked ${new Date(client.stripe_synced_at).toLocaleString('en-GB')}.` : ''}</p>
          <div className="actions">
            <button className="btn btn--small" onClick={sync} disabled={busy}>Check Stripe now</button>
            <a className="link" href={`https://dashboard.stripe.com/customers/${client.stripe_customer}`} target="_blank" rel="noreferrer">Open in Stripe</a>
            <button className="link" style={{ color: 'var(--mid)' }} onClick={() => link(null)} disabled={busy}>Unlink</button>
          </div>
        </>
      ) : (
        <>
          <p className="hint" style={{ marginBottom: 12 }}>Not linked. Once linked, this client’s Stripe invoices and care plan show here, and they can update their own payment details.</p>
          <div className="actions">
            <button className="btn btn--small" onClick={find} disabled={busy}>Find them in Stripe</button>
          </div>
          {found && !found.on && <p className="meta" style={{ marginTop: 10 }}>Stripe isn’t connected to the client area yet (STRIPE_KEY isn’t set).</p>}
          {found && found.on && (found.customers.length === 0
            ? <p className="meta" style={{ marginTop: 10 }}>No Stripe customer with {found.emails.join(', ') || 'their email'}. They appear once they pay through an order link, or paste the ID below.</p>
            : <ul className="list" style={{ marginTop: 10 }}>{found.customers.map((cu) => (
                <li key={cu.id} className="inv"><div><p style={{ fontWeight: 600 }}>{cu.name || cu.email}</p><p className="meta">{cu.email} · {cu.id}</p></div><button className="btn btn--small" onClick={() => link(cu.id)} disabled={busy}>Link</button></li>
              ))}</ul>)}
          <div className="row" style={{ marginTop: 12 }}>
            <div className="field"><label>Or paste a Stripe customer ID</label><input value={id} onChange={(e) => setId(e.target.value.trim())} placeholder="cus_…" /></div>
          </div>
          {id && <button className="btn btn--small" onClick={() => link(id)} disabled={busy}>Link {id}</button>}
        </>
      )}
      {err && <p className="error" style={{ marginTop: 10 }}>{err}</p>}
    </section>
  )
}
