import { useEffect, useMemo, useState } from 'react'
import { rupee } from '../api.js'
import { Panel, Segmented, StatusChip, day } from '../ui.jsx'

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
export default function OrderList({ orders, selected, onSelect, fresh }) {
  const counts = useCounts(orders)
  const [filter, setFilter] = useState('all')
  const [q, setQ] = useState('')
  useEffect(() => { if (filter === 'all' && counts.action) setFilter('action') }, [counts.action > 0])
  const shown = orders.filter(FILTERS.find((x) => x[0] === filter)[2])
    .filter((o) => !q || (o.id + ' ' + o.retailer_name).toLowerCase().includes(q.toLowerCase()))
  useEffect(() => {
    if (!shown.length || shown.some((o) => o.id === selected)) return
    // An order opened from elsewhere (e.g. Today) stays selected: show all orders instead of jumping away.
    if (selected && orders.some((o) => o.id === selected)) setFilter('all')
    else onSelect(shown[0].id)
  }, [shown.map((o) => o.id).join(), selected])

  return (
    <Panel title="Orders">
      <div className="filters">
        <Segmented className="pills" label="Filter orders" value={filter} onChange={setFilter}
          options={FILTERS.map(([k, l]) => [k, l, <span className="cnt"> {counts[k]}</span>])} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search order or retailer" aria-label="Search orders" />
      </div>
      {orders.length === 0 ? <p className="empty">No orders yet. Send a voice order from the chat.</p>
        : shown.length === 0 ? <p className="empty">Nothing here. {filter === 'action' ? 'All caught up.' : ''}</p>
        : <div className="scroll"><table className="t"><thead><tr><th>Order</th><th>Retailer</th><th>Items</th><th>Value</th><th>Delivery</th><th>Status</th></tr></thead>
          <tbody>{shown.map((o) => (
            <tr key={o.id} className={'click' + (selected === o.id ? ' sel' : '') + (fresh.includes(o.id) ? ' fresh' : '')} onClick={() => onSelect(o.id)}>
              <td><b>{o.id}</b> {fresh.includes(o.id) && <span className="chip info">new</span>}</td><td>{o.retailer_name}</td>
              <td>{o.lines.filter((l) => !l.free && !l.removed).length}</td><td className="n">{rupee(o.total)}</td>
              <td><small>{day(o.delivery_date)}</small></td><td><StatusChip status={o.status} /></td></tr>))}
          </tbody></table></div>}
    </Panel>
  )
}
