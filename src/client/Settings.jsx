import { api } from '../api'
import { Saver, useForm } from '../ui'

export default function Settings({ me }) {
  const [form, set] = useForm({ name: me.name || '', notify: me.notify !== false })
  return (
    <div className="stack">
      <section className="section">
        <h2>Your settings</h2>
        <p className="meta" style={{ marginBottom: 14 }}>Signed in as {me.email}</p>
        <Saver onSave={() => api('me/settings', { method: 'PATCH', body: form })}>
          <div className="field"><label htmlFor="nm">Your name</label><input id="nm" value={form.name} onChange={set('name')} /></div>
          <label className="check">
            <input type="checkbox" checked={form.notify} onChange={set('notify')} />
            <span>Email me when there’s something new: updates, replies, invoices, and designs to approve</span>
          </label>
        </Saver>
      </section>
      <Password />
    </div>
  )
}

export function Password() {
  const [form, set, setForm] = useForm({ current: '', password: '', again: '' })
  return (
    <section className="section">
      <h2>Change your password</h2>
      <Saver label="Change password" reset={() => setForm({ current: '', password: '', again: '' })} onSave={async () => {
        if (form.password !== form.again) throw new Error('The two new passwords don’t match.')
        await api('me/password', { method: 'POST', body: { current: form.current, password: form.password } })
      }}>
        <div className="field"><label htmlFor="pw0">Current password</label><input id="pw0" type="password" autoComplete="current-password" value={form.current} onChange={set('current')} /></div>
        <div className="row">
          <div className="field"><label htmlFor="pw1">New password</label><input id="pw1" type="password" autoComplete="new-password" minLength={10} value={form.password} onChange={set('password')} /></div>
          <div className="field"><label htmlFor="pw2">New password again</label><input id="pw2" type="password" autoComplete="new-password" minLength={10} value={form.again} onChange={set('again')} /></div>
        </div>
        <p className="hint" style={{ marginBottom: 12 }}>At least 10 characters. Changing it signs you out everywhere else.</p>
      </Saver>
    </section>
  )
}
