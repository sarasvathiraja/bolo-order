import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { permsOf } from '../roles.js'
import { href, navigate } from '../route.js'
import { Panel, Segmented } from '../ui.jsx'
import { CreditBar, RecordPayment, WhatsAppLink, when } from './money-ui.jsx'

const VIEWS = [['dues', 'Dues'], ['payments', 'Payments'], ['risk', 'Credit risk']]
const RANGES = [['24', 'Last 24 h'], ['168', 'Last 7 days'], ['', 'All']]
const band = (p) => ((p ?? 0) >= 80 ? ['bad', '80%+ used'] : (p ?? 0) >= 50 ? ['warn', 'Watch'] : ['ok', 'Healthy'])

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
  const perms = permsOf(me)
  useEffect(() => {
    setErr('')
    if (view === 'payments') api.payments(hours || undefined).then(setPays).catch((e) => setErr(e.message))
    else {
      api.shops().then(setShops).catch((e) => setErr(e.message))
      if (view === 'dues') api.collectionsDue().then((d) => setDrafts(Object.fromEntries(d.map((x) => [x.id, x.link])))).catch(() => {})
    }
  }, [view, hours, tick, n])
  const done = (m) => { setNote(m); setN((x) => x + 1) }
  const v = VIEWS.some(([k]) => k === view) ? view : 'dues'

  let body = null
  if (err) body = <p className="bad" role="alert">{err}</p>
  else if (v === 'payments') {
    body = !pays ? <p className="sub">Loading payments…</p> : <>
      <div className="filters"><Segmented className="pills" label="Time range" value={hours} options={RANGES}
        onChange={(k) => navigate('money/payments', { hours: k }, { replace: true })} />
        <span className="sub">{pays.length} payments · <b className="money">{rupee(pays.reduce((a, p) => a + p.amount, 0))}</b></span></div>
      {pays.length === 0 ? <p className="empty"><CheckCircle2 className="icon" aria-hidden="true" />No payments recorded in this period.</p>
        : <div className="scroll"><table className="t"><thead><tr><th>Shop</th><th className="n">Amount</th><th>When</th><th>Recorded by</th></tr></thead>
          <tbody>{pays.map((p, i) => <tr key={i}><td><ShopCell s={{ id: p.retailer_id, name: p.shop }} /></td><td className="n money">{rupee(p.amount)}</td>
            <td><small>{when(p.at)}</small></td><td><small>{p.by || '—'}</small></td></tr>)}</tbody></table></div>}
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
      <p className="sub">Credit used = dues + unbilled orders, as a share of the shop's limit. Riskiest first.</p>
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
