import { Activity as ActivityIcon, History, RefreshCw, Server } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../../api.js'
import { Panel } from '../../ui.jsx'
import { Notice, Title, fmtWhen } from './common.jsx'

const TONE = { ok: ['ok', 'Working'], warn: ['gold', 'Some failures'], bad: ['bad', 'Failing'], off: ['mute', 'Not set up'], idle: ['info', 'No result yet'] }
const KINDS = [['', 'All'], ['product', 'Products'], ['vocabulary', 'Words'], ['import', 'Imports'], ['config', 'Settings'], ['staff', 'Staff'], ['payment', 'Payments']]
const KIND_NAME = Object.fromEntries(KINDS.filter(([k]) => k))

export function EventList({ events, empty = 'Nothing recorded yet.' }) {
  if (!events.length) return <p className="empty">{empty}</p>
  return <ul className="timeline wide">{events.map((a, i) => <li key={i}><time>{fmtWhen(a.at)}</time>
    <span><span className="chip mute">{KIND_NAME[a.kind] || a.kind}</span> {a.text}</span><b className="by">{a.by || 'System'}</b></li>)}</ul>
}

// Owner only (the server refuses everyone else): is each outside service working, and what happened recently.
export default function Diagnostics({ status }) {
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => { setBusy(true); return api.diagnostics().then((x) => { setD(x); setErr('') }).catch((e) => setErr(e.message)).finally(() => setBusy(false)) }
  useEffect(() => { load() }, [])
  return (
    <>
      <Panel title={<Title Icon={ActivityIcon}>Admin diagnostics</Title>}
        sub="For whoever runs the system. If a service is off or failing, orders still work: the fallback takes over."
        actions={<button type="button" className="small" onClick={load} disabled={busy}><RefreshCw className="icon sm" aria-hidden="true" />{busy ? 'Checking…' : 'Check again'}</button>}>
        <Notice err={err} />
        {!d ? (!err && <p className="sub">Checking services…</p>) : <>
          <p className="sub">Results count from the last server start ({fmtWhen(d.since)}). A service that hasn't been used yet says so; nothing is assumed healthy.</p>
          <div className="svc-grid">{d.services.map((s) => {
            const [tone, label] = TONE[s.status]
            return <div key={s.id} className={'svc s-' + s.status}>
              <div className="svc-head"><b>{s.name}</b><span className={'chip ' + tone}>{label}</span></div>
              <p className="svc-text">{s.status_text}</p>
              <dl>
                <div><dt>Provider</dt><dd>{s.provider}</dd></div>
                <div><dt>Model</dt><dd>{s.model || '—'}</dd></div>
                <div><dt>Set up</dt><dd>{s.configured ? 'Yes (key set)' : 'No key set'}</dd></div>
                <div><dt>Fallback</dt><dd>{s.fallback}</dd></div>
                <div><dt>Since restart</dt><dd>{s.ok} worked · {s.failed} failed</dd></div>
                {s.calls_24h !== null && <div><dt>Last 24 h</dt><dd>{s.calls_24h} successful calls</dd></div>}
                {Object.entries(s.detail).map(([k, v]) => <div key={k}><dt>{k[0].toUpperCase() + k.slice(1)}</dt><dd>{v}</dd></div>)}
              </dl>
            </div>
          })}</div>
          {status?.message && <p className="mute-note">{status.message}</p>}
        </>}
      </Panel>
      {d && <Panel title={<Title Icon={Server}>Server</Title>}>
        <div className="sysstat">
          <div><small>Mode</small><b>{d.server.demo_mode ? 'Demo (sample data, open chat)' : 'Live'}</b></div>
          <div><small>Desk sign-in</small><b>{d.server.login_required ? 'Password required' : 'Open in demo'}</b></div>
          <div><small>Database</small><b>{d.server.database}</b></div>
          <div><small>Paid AI calls today</small><b>{d.ai_budget.used_today}{d.ai_budget.daily_limit ? ` of ${d.ai_budget.daily_limit}` : ''}</b></div>
          <div><small>Requests since restart</small><b>{d.server.requests}</b></div>
          <div><small>Server errors</small><b className={d.server.server_errors ? 'bad' : ''}>{d.server.server_errors}</b></div>
        </div>
      </Panel>}
      {d && <Panel title={<Title Icon={History}>Recent system events</Title>} sub="Settings, staff, product and payment changes, newest first.">
        <EventList events={d.events} />
      </Panel>}
    </>
  )
}

// The full activity log (owner): who changed products, settings, staff and payments. Orders keep their own history.
export function ActivityLog() {
  const [kind, setKind] = useState('')
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => { setRows(null); api.activity(kind || undefined).then(setRows).catch((e) => setErr(e.message)) }, [kind])
  return (
    <Panel title={<Title Icon={History}>Activity</Title>} sub="Who changed what, newest first. Each order's own history is in the order.">
      <div className="filters"><select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind of change">
        {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {rows && <span className="sub">{rows.length} entries{rows.length === 200 ? ' (latest 200)' : ''}</span>}</div>
      <Notice err={err} />
      {!rows ? (!err && <p className="sub">Loading…</p>) : <EventList events={rows} empty={kind ? 'No changes of this kind yet.' : 'No changes recorded yet.'} />}
    </Panel>
  )
}
