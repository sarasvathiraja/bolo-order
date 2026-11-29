import { ArrowLeft, Bell, MapPin, Phone, ShoppingCart, User } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { permsOf } from '../roles.js'
import { Panel, Segmented, StatusChip } from '../ui.jsx'
import { CreditBar, RecordPayment, WhatsAppLink, when } from './money-ui.jsx'

const LANG = { hinglish: 'Hinglish', hi: 'Hindi', ta: 'Tamil' }
const KIND = { collections: 'Payment reminder', reorder: 'Reorder reminder', order_update: 'Order update' }
const TABS = [['orders', 'Orders'], ['payments', 'Payments'], ['reminders', 'WhatsApp reminders']]

// One shop: who they are, where their credit stands, and everything that happened with them.
export default function Shop({ rid, tick, me, onOpenOrder, onOrderForShop }) {
  const [s, setS] = useState(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState('')
  const [tab, setTab] = useState('orders')
  const [link, setLink] = useState(null)
  const [n, setN] = useState(0)
  const perms = permsOf(me)
  useEffect(() => {
    setErr('')
    api.shop(rid).then(setS).catch((e) => setErr(e.message))
    api.collectionsDue().then((d) => setLink(d.find((x) => x.id === rid)?.link || null)).catch(() => {})
  }, [rid, tick, n])
  const back = () => (window.history.length > 1 ? window.history.back() : (window.location.hash = '#/today'))
  const head = <button type="button" className="small" onClick={back}><ArrowLeft className="icon sm" aria-hidden="true" />Back</button>
  if (err) return <Panel title="Shop" actions={head}><p className="bad" role="alert">{err}</p></Panel>
  if (!s) return <Panel title="Shop" actions={head}><p className="sub">Loading shop…</p></Panel>
  const done = (m) => { setNote(m); setN((x) => x + 1) }
  const list = { orders: s.orders, payments: s.payments, reminders: s.reminders }[tab]
  return (
    <div className="shop-page">
      <Panel title={s.name} actions={head}>
        <p className="shop-meta">
          {s.owner_name && <span><User className="icon sm" aria-hidden="true" />{s.owner_name}</span>}
          {s.area && <span><MapPin className="icon sm" aria-hidden="true" />{s.area}</span>}
          <span><Phone className="icon sm" aria-hidden="true" />{s.phone || 'No phone saved (WhatsApp opens to pick the chat)'}</span>
          <span>Speaks {LANG[s.lang] || s.lang}</span>
          {s.salesperson && <span>Sales: {s.salesperson[0].toUpperCase() + s.salesperson.slice(1)}</span>}
        </p>
        <div className="shop-money">
          <div><small>Credit limit</small><b className="money">{rupee(s.limit)}</b></div>
          <div><small>Credit used</small><CreditBar pct={s.credit_used_pct} /></div>
          <div><small>Outstanding</small><b className="money">{rupee(s.outstanding)}</b></div>
          <div><small>Overdue</small><b className={'money' + (s.overdue ? ' bad' : '')}>{s.overdue ? rupee(s.overdue) : 'None'}</b></div>
          <div><small>Unbilled orders</small><b className="money">{rupee(s.open)}</b></div>
          <div><small>Still available</small><b className="money">{rupee(s.available)}</b></div>
        </div>
        <div className="btns">
          {perms.payments && <RecordPayment rid={s.id} shop={s.name} hint={s.outstanding} onDone={done} />}
          {s.outstanding > 0 && <WhatsAppLink link={link} rid={s.id} kind="collections" label="Payment reminder" />}
          {onOrderForShop && <button type="button" className="small" onClick={() => onOrderForShop(s.id)}><ShoppingCart className="icon sm" aria-hidden="true" />Take order</button>}
        </div>
        {note && <p className="good" role="status">{note}</p>}
      </Panel>
      <Panel>
        <Segmented className="pills" label="Shop history" value={tab} onChange={setTab}
          options={TABS.map(([k, l]) => [k, l, <span className="cnt"> {({ orders: s.orders, payments: s.payments, reminders: s.reminders })[k].length}</span>])} />
        {list.length === 0 ? <p className="empty">{{ orders: 'No orders through Bolo Order yet.', payments: 'No payments recorded yet.',
          reminders: 'No WhatsApp reminders sent from the desk yet.' }[tab]}</p>
          : tab === 'orders' ? <div className="scroll"><table className="t"><thead><tr><th>Order</th><th>When</th><th>Items</th><th className="n">Value</th><th>Status</th></tr></thead>
            <tbody>{s.orders.map((o) => <tr key={o.id} className="click" tabIndex={0} onClick={() => onOpenOrder(o.id)}
              onKeyDown={(e) => { if (e.key === 'Enter') onOpenOrder(o.id) }}><td><b>{o.id}</b></td><td><small>{when(o.at)}</small></td>
              <td>{o.items}</td><td className="n money">{rupee(o.total)}</td><td><StatusChip status={o.status} /></td></tr>)}</tbody></table></div>
          : tab === 'payments' ? <div className="scroll"><table className="t"><thead><tr><th>When</th><th className="n">Amount</th><th>Recorded by</th></tr></thead>
            <tbody>{s.payments.map((p, i) => <tr key={i}><td><small>{when(p.at)}</small></td><td className="n money">{rupee(p.amount)}</td><td><small>{p.by || '—'}</small></td></tr>)}</tbody></table></div>
          : <ul className="timeline">{s.reminders.map((r, i) => <li key={i}><time>{when(r.at)}</time><span><Bell className="icon sm" aria-hidden="true" /> {KIND[r.kind] || r.kind}</span><b className="by">{r.by}</b></li>)}</ul>}
      </Panel>
    </div>
  )
}
