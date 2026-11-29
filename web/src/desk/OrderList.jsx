import { CheckCircle2, MessageCircle, Search, ShieldAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { rupee } from '../api.js'
import { permsOf } from '../roles.js'
import { Panel, Segmented, StatusChip, day } from '../ui.jsx'
import StateTip from './order/StateTip.jsx'
import { useMe } from './order/useMe.js'
import './ops.css'

const openLines = (o) => o.lines.filter((l) => !l.ok && !l.approved && !l.removed).length

// What an order is waiting for, in one chip: the next person who has to act.
export function OrderState({ o }) {
  if (o.status === 'Needs review' && o.over_credit) return <span className="chip bad"><ShieldAlert className="icon sm" aria-hidden="true" />Manager approval</span>
  if (o.status === 'Needs review' && openLines(o)) return <span className="chip gold"><Search className="icon sm" aria-hidden="true" />Product match</span>
  if (o.status === 'Waiting for retailer' || o.pending_sub) return <span className="chip info"><MessageCircle className="icon sm" aria-hidden="true" />Retailer reply</span>
  if (o.status === 'Ready for billing') return <span className="chip ok"><CheckCircle2 className="icon sm" aria-hidden="true" />Ready</span>
  return <StatusChip status={o.status} />
}

export const FILTERS = [
  ['action', 'Needs action', (o) => ['Needs review', 'Waiting for retailer'].includes(o.status)],
  ['ready', 'Ready', (o) => o.status === 'Ready for billing'],
  ['billed', 'Billed', (o) => o.status === 'Exported to billing'],
  ['closed', 'Closed', (o) => ['Rejected', 'Cancelled by retailer'].includes(o.status)],
  ['all', 'All', () => true],
]

export function useCounts(orders) {
  return useMemo(() => Object.fromEntries(FILTERS.map(([k, , f]) => [k, orders.filter(f).length])), [orders])
}

// The order queue: filter tabs, search, and the table. "Needs action" opens first when there is something to do.
const isToday = (o) => o.created_at && new Date(o.created_at).toDateString() === new Date().toDateString()

// Filter, "today" and search live in the address bar (via onFilter), so back/forward and links keep them.
export default function OrderList({ orders, selected, onSelect, fresh, filter: asked, when, q: q0 = '', onFilter, onOpenShop, products = {} }) {
  const base = when === 'today' ? orders.filter(isToday) : orders
  const counts = useCounts(base)
  const filter = FILTERS.some((x) => x[0] === asked) ? asked : counts.action ? 'action' : 'all'
  // Picking a group keeps the open order if it is in that group; otherwise the first order of the group opens.
  const setFilter = (k) => {
    const cur = orders.find((o) => o.id === selected)
    onFilter?.(k, cur && !FILTERS.find((x) => x[0] === k)[2](cur) ? { id: '' } : {})
  }
  const [q, setQ] = useState(q0)
  const perms = permsOf(useMe())
  const search = (v) => { setQ(v); onFilter?.(filter, { q: v }) }  // kept in the address bar, like the filter
  const match = (o) => {
    if (!q) return true
    const words = o.lines.map((l) => (products[l.sku]?.name || '') + ' ' + (l.phrase || '')).join(' ')
    return (o.id + ' ' + o.retailer_name + ' ' + words).toLowerCase().includes(q.toLowerCase())
  }
  const shown = base.filter(FILTERS.find((x) => x[0] === filter)[2]).filter(match)
  useEffect(() => {
    if (!shown.length || shown.some((o) => o.id === selected)) return
    // An order opened from elsewhere (e.g. Today) stays selected: show all orders instead of jumping away.
    // (Only when the group hides it; a search that hides it opens the first match instead.)
    const cur = orders.find((o) => o.id === selected)
    if (cur && !q && filter !== 'all' && !FILTERS.find((x) => x[0] === filter)[2](cur)) onFilter?.('all')
    else onSelect(shown[0].id, true)
  }, [shown.map((o) => o.id).join(), selected])

  return (
    <Panel title="Orders" actions={when === 'today' ? <span className="chip info">Today only <button type="button" className="chip-x" aria-label="Show all days"
      onClick={() => onFilter?.(filter, { when: '' })}>×</button></span> : null}>
      <div className="filters">
        <Segmented className="pills" label="Filter orders" value={filter} onChange={setFilter}
          options={FILTERS.map(([k, l]) => [k, l, <span className="cnt"> {counts[k]}</span>])} />
        <label className="searchbox"><Search className="icon sm" aria-hidden="true" />
          <input value={q} onChange={(e) => search(e.target.value)} placeholder="Search order, shop or product" aria-label="Search orders" /></label>
      </div>
      {orders.length === 0 ? <p className="empty">No orders yet.</p>
        : shown.length === 0 ? <p className="empty">{q ? `No orders match "${q}".` : filter === 'action' ? 'Nothing needs action. All caught up.' : when === 'today' ? 'No orders today in this group.' : 'No orders in this group.'}</p>
        : <div className="scroll"><table className="t olist"><thead><tr><th>Order</th><th>Shop</th><th>Items</th><th className="n">Value</th><th>Delivery</th><th>Next</th></tr></thead>
          <tbody>{shown.map((o) => (
            <tr key={o.id} className={'click' + (selected === o.id ? ' sel' : '') + (fresh.includes(o.id) ? ' fresh' : '')} onClick={() => onSelect(o.id)}
              tabIndex={0} aria-current={selected === o.id ? "true" : undefined} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(o.id) } }}>
              <td><b>{o.id}</b> {fresh.includes(o.id) && <span className="chip info">new</span>}</td><td><a className="shop-link" href={'#/shop/' + o.retailer_id} onClick={(e) => e.stopPropagation()}>{o.retailer_name}</a></td>
              <td>{o.lines.filter((l) => !l.free && !l.removed).length}</td><td className="n money">{rupee(o.total)}</td>
              <td><small>{day(o.delivery_date)}</small></td><td><StateTip o={o} perms={perms}><OrderState o={o} /></StateTip></td></tr>))}
          </tbody></table></div>}
    </Panel>
  )
}
