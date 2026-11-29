import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { permsOf } from '../roles.js'
import { href, navigate } from '../route.js'
import { Panel, Segmented } from '../ui.jsx'
import { CreditBar, Receipt, RecordPayment, WhatsAppLink, day, when } from './money-ui.jsx'

const VIEWS = [['dues', 'Dues'], ['payments', 'Payments'], ['risk', 'Credit risk']]
const RANGES = [['24', 'Last 24 h'], ['168', 'Last 7 days'], ['', 'All']]
const band = (p) => ((p ?? 0) >= 100 ? ['bad', 'Over limit'] : (p ?? 0) >= 80 ? ['bad', 'Near limit'] : (p ?? 0) >= 50 ? ['warn', 'Watch'] : ['ok', 'Healthy'])

function ShopCell({ s }) {
  return <a className="shop-link" href={href('shop/' + s.id)}><b>{s.name}</b></a>
}

// Money for the whole distributor: who owes what, what came in, and which shops are closest to their limit.
export default function Money({ view, params, tick, me }) {
  const [shops, setShops] = useState(null)
  const [pays, setPays] = useState(null)
  const [drafts, setDrafts] = useState({})
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [n, setN] = useState(0)
  const hours = params.hours ?? ''
  const { shop = '', from = '', to = '', status = '', id: receipt = '' } = params
  const perms = permsOf(me)
  useEffect(() => {
    setErr('')
    if (view === 'payments') {
      api.paymentList({ hours: hours || undefined, shop, from, to, status }).then(setPays).catch((e) => setErr(e.message))
      if (!shops) api.shops().then(setShops).catch(() => {})
    } else {
      api.shops().then(setShops).catch((e) => setErr(e.message))
      if (view === 'dues') api.collectionsDue().then((d) => setDrafts(Object.fromEntries(d.map((x) => [x.id, x.link])))).catch(() => {})
    }
  }, [view, hours, shop, from, to, status, tick, n])
  const filt = (k, val) => navigate('money/payments', { ...params, id: undefined, [k]: val || undefined }, { replace: true })
  const done = (m) => { setNote(m); setN((x) => x + 1) }
  const v = VIEWS.some(([k]) => k === view) ? view : 'dues'

  let body = null
  if (err) body = <p className="bad" role="alert">{err}</p>
  else if (v === 'payments') {
    const statuses = [...new Set((pays || []).map((p) => p.status))]
    const filtered = shop || from || to || status
    body = !pays ? <p className="sub">Loading payments…</p> : <>
      <div className="filters">
        <Segmented className="pills" label="Time range" value={hours} options={RANGES} onChange={(k) => filt('hours', k)} />
        <select value={shop} onChange={(e) => filt('shop', e.target.value)} aria-label="Shop">
          <option value="">All shops</option>{(shops || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <label className="date-f">Paid from <input type="date" value={from} max={to || undefined} onChange={(e) => filt('from', e.target.value)} /></label>
        <label className="date-f">to <input type="date" value={to} min={from || undefined} onChange={(e) => filt('to', e.target.value)} /></label>
        {(statuses.length > 1 || status) && <select value={status} onChange={(e) => filt('status', e.target.value)} aria-label="Status">
          <option value="">Any status</option>{statuses.map((x) => <option key={x}>{x}</option>)}</select>}
        {filtered && <button type="button" className="small ghost" onClick={() => navigate('money/payments', { hours: hours || undefined }, { replace: true })}>Clear filters</button>}
      </div>
      <p className="sub">{pays.length} payment{pays.length === 1 ? '' : 's'} · <b className="money">{rupee(pays.reduce((a, p) => a + p.amount, 0))}</b>.
        All are <b>recorded manually</b> by staff; none is checked with a bank. Range is by recording time; the dates filter by the day paid.</p>
      {receipt && <Receipt pid={receipt} onClose={() => filt('id', '')} />}
      {pays.length === 0 ? <p className="empty"><CheckCircle2 className="icon" aria-hidden="true" />{filtered ? 'No payments match these filters.' : 'No payments recorded in this period.'}</p>
        : <div className="scroll"><table className="t"><thead><tr><th>Payment</th><th>Shop</th><th className="n">Amount</th><th>Paid by</th><th>Paid on</th><th>Recorded</th><th>Recorded by</th><th>Status</th></tr></thead>
          <tbody>{pays.map((p, i) => <tr key={p.id || i} className={p.id ? 'click' + (p.id === receipt ? ' sel' : '') : ''} tabIndex={p.id ? 0 : undefined}
            onClick={() => p.id && filt('id', p.id)} onKeyDown={(e) => { if (e.key === 'Enter' && p.id) filt('id', p.id) }}>
            <td>{p.id ? <a href={href('money/payments', { ...params, id: p.id })} onClick={(e) => e.stopPropagation()}><b>{p.id}</b></a> : <small>older entry</small>}</td>
            <td><span onClick={(e) => e.stopPropagation()}><ShopCell s={{ id: p.retailer_id, name: p.shop }} /></span></td><td className="n money">{rupee(p.amount)}</td>
            <td>{p.mode_name}{p.reference && <><br /><small>{p.reference}</small></>}</td><td><small>{day(p.paid_on)}</small></td>
            <td><small>{when(p.at)}</small></td><td><small>{p.by || '—'}</small></td><td><span className="chip mute">{p.status}</span></td></tr>)}</tbody></table></div>}
    </>
  } else if (!shops) body = <p className="sub">Loading shops…</p>
  else if (v === 'dues') {
    const due = shops.filter((s) => s.outstanding > 0).sort((a, b) => b.outstanding - a.outstanding)
    body = due.length === 0 ? <p className="empty"><CheckCircle2 className="icon" aria-hidden="true" />No dues right now.</p> : <>
      <p className="sub">{due.length} shops owe <b className="money">{rupee(due.reduce((a, s) => a + s.outstanding, 0))}</b>, highest first.</p>
      <div className="scroll"><table className="t"><thead><tr><th>Shop</th><th className="n">Dues</th><th className="n">Overdue</th><th>Credit used</th><th /></tr></thead>
        <tbody>{due.map((s) => <tr key={s.id}><td><ShopCell s={s} />{s.area && <><br /><small>{s.area}</small></>}</td>
          <td className="n money">{rupee(s.outstanding)}</td><td className={'n money' + (s.overdue ? ' bad' : '')}>{s.overdue ? rupee(s.overdue) : '—'}</td>
          <td><CreditBar pct={s.credit_used_pct} /></td>
          <td className="row-acts">{perms.payments && <RecordPayment rid={s.id} shop={s.name} hint={s.outstanding} onDone={done} />}
            <WhatsAppLink link={drafts[s.id]} rid={s.id} kind="collections" label="Remind" /></td></tr>)}</tbody></table></div>
    </>
  } else {
    body = <>
      <p className="sub">Dues plus unbilled orders, as a share of the limit. Riskiest first.</p>
      <div className="scroll"><table className="t"><thead><tr><th>Shop</th><th>Credit used</th><th>Status</th><th className="n">Limit</th><th className="n">Dues</th><th className="n">Unbilled</th></tr></thead>
        <tbody>{shops.map((s) => { const [tone, label] = band(s.credit_used_pct); return (
          <tr key={s.id}><td><ShopCell s={s} /></td><td><CreditBar pct={s.credit_used_pct} /></td><td><span className={'chip ' + (tone === 'warn' ? 'gold' : tone)}>{label}</span></td>
            <td className="n money">{rupee(s.limit)}</td><td className="n money">{rupee(s.outstanding)}</td><td className="n money">{rupee(s.open)}</td></tr>) })}</tbody></table></div>
    </>
  }
  return (
    <Panel title="Money" actions={<a className="button small" href={href('today')}><ArrowLeft className="icon sm" aria-hidden="true" />Today</a>}>
      <Segmented className="pills money-tabs" label="Money view" value={v} options={VIEWS} onChange={(k) => navigate('money/' + k)} />
      {note && <p className="good" role="status">{note}</p>}
      {body}
    </Panel>
  )
}
