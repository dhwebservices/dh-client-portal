import { useEffect, useState } from 'react'
import { api } from '../api'
import { Tabs, useHashTab } from '../ui'
import Home from './Home'
import Website from './Website'
import Requests from './Requests'
import Files from './Files'
import Project from './Project'
import Billing from './Billing'
import Help from './Help'
import Settings from './Settings'
import Notes from './Notes'
import Editor from './Editor'
import Enquiries from './Enquiries'
import People from './People'

/**
 * Everything for one client. Clients see it for their own business; staff
 * see the same tabs with edit controls (admin), plus private notes.
 */
export default function ClientApp({ me, clientId, admin = false, onBack }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = () => api(`overview${clientId ? `?client=${clientId}` : ''}`).then(setData).catch((e) => setError(e.message))
  useEffect(() => { setData(null); load() }, [clientId])

  const keys = ['home', 'edit', 'enquiries', 'website', 'requests', 'files', 'project', 'billing', 'people', ...(admin ? ['notes'] : ['help', 'settings'])]
  const [tab, go] = useHashTab(admin ? `c/${clientId}/` : '', keys, 'home')

  if (error) return <p className="error">{error}</p>
  if (!data) return <p className="hint">Loading…</p>

  const { client, requests, invoices, approvals, perms } = data
  const openReq = requests.filter((r) => r.status !== 'done').length
  const due = invoices.filter((i) => i.status === 'due').length
  const pending = approvals.filter((a) => a.status === 'pending').length
  const tabs = [
    ['home', 'Home'],
    ...(perms.website ? [['edit', 'Edit website']] : []),
    ...(perms.enquiries && data.has_forms ? [['enquiries', 'Enquiries', data.new_enquiries || null]] : []),
    ['website', perms.website ? 'Visits' : 'Website'],
    ['requests', 'Requests', openReq || null],
    ['files', 'Files'],
    ...(client.stage !== 'live' || approvals.length ? [['project', 'Project', pending || null]] : []),
    ...(perms.billing ? [['billing', 'Billing', due || null]] : []),
    ...(perms.people && !admin ? [['people', 'People']] : []),
    ...(admin ? [['notes', 'Access & notes']] : [['help', 'Help'], ['settings', 'Settings']]),
  ]
  const props = { me, data, admin, clientId: client.id, reload: load, go }

  return (
    <>
      {onBack && <button className="link back" onClick={onBack}>← All clients</button>}
      <div className="page__head">
        <h1>{client.business}</h1>
        {admin && <p>Staff view. Clients see these same tabs, without the edit controls and notes.</p>}
      </div>
      <Tabs tabs={tabs} tab={tab} go={go} label={client.business} />
      {tab === 'home' && <Home {...props} />}
      {tab === 'edit' && perms.website && <Editor clientId={admin ? client.id : null} admin={admin} />}
      {tab === 'enquiries' && perms.enquiries && <Enquiries {...props} clientId={admin ? client.id : null} />}
      {tab === 'website' && <Website {...props} />}
      {tab === 'people' && perms.people && !admin && <People me={me} />}
      {tab === 'requests' && <Requests {...props} />}
      {tab === 'files' && <Files {...props} />}
      {tab === 'project' && <Project {...props} />}
      {tab === 'billing' && perms.billing && <Billing {...props} />}
      {tab === 'help' && <Help {...props} />}
      {tab === 'settings' && <Settings {...props} />}
      {tab === 'notes' && <Notes {...props} />}
    </>
  )
}
