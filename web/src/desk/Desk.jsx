import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { Panel, Segmented } from '../ui.jsx'
import { tabsOf } from '../roles.js'
import Agents from './Agents.jsx'
import Home from './Home.jsx'
import Insights from './Insights.jsx'
import OrderList, { useCounts } from './OrderList.jsx'
import Review from './Review.jsx'
import Setup from './Setup.jsx'

function beep() {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain()
    o.frequency.value = 880; g.gain.value = 0.05; o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + 0.15)
  } catch { /* sound is optional */ }
}

export default function Desk({ status, tick, refreshStatus, retailers, me, onOrderForShop }) {
  const [data, setData] = useState({ orders: [], metrics: null, aliases: [], calls: [] })
  const [products, setProducts] = useState({})
  const [sel, setSel] = useState(null)
  const [tab, setTab] = useState('today')
  const [fresh, setFresh] = useState([])
  const known = useRef(null)

  const refresh = async () => {
    const [orders, metrics, aliases, calls] = await Promise.all([api.orders(), api.metrics(), api.aliases(), api.handoffs()])
    if (known.current) {  // highlight and announce orders that just arrived
      const added = orders.filter((x) => !known.current.has(x.id)).map((x) => x.id)
      if (added.length) { setFresh((f) => [...f, ...added]); beep() }
    }
    known.current = new Set(orders.map((x) => x.id))
    setData({ orders, metrics, aliases, calls })
  }
  const reloadProducts = () => api.products().then((p) => setProducts(Object.fromEntries(p.map((x) => [x.sku, x]))))

  useEffect(() => { reloadProducts().catch(() => {}) }, [tick])
  useEffect(() => { refresh().catch(() => {}) }, [tick])
  useEffect(() => { const t = setInterval(() => refresh().catch(() => {}), 4000); return () => clearInterval(t) }, [])

  const counts = useCounts(data.orders)
  useEffect(() => { document.title = (counts.action ? `(${counts.action}) ` : '') + 'Bolo Order' }, [counts.action])
  const order = data.orders.find((o) => o.id === sel)
  const calls = data.calls.filter((c) => c.status === 'open')
  const select = (id) => { setSel(id); setFresh((f) => f.filter((x) => x !== id)) }
  const LABELS = { today: ['Today'], orders: ['Orders', counts.action ? <span className="badge">{counts.action}</span> : null],
    agents: ['Agents'], insights: ['Insights'], setup: ['Setup'] }
  const allowed = tabsOf(me)
  const tabs = allowed.map((k) => [k, ...LABELS[k]])
  useEffect(() => { if (!allowed.includes(tab)) setTab(allowed[0]) }, [allowed.join()])
  const openOrder = (id) => { select(id); setTab('orders') }

  return (
    <section className="desk" aria-label="Distributor order desk">
      <div className="deskhead">
        <div><h2>{status?.distributor?.name} · order desk</h2><p className="sub">Orders arrive here the moment a retailer says "haan".</p></div>
        <Segmented className="tabs" options={tabs} value={tab} onChange={setTab} label="Desk sections" />
      </div>

      {tab === 'today' && <Home tick={tick} onOpenOrder={openOrder} onOrderForShop={onOrderForShop} />}
      {tab === 'agents' && <Agents tick={tick} />}
      {tab === 'insights' && <Insights metrics={data.metrics} aliases={data.aliases} products={products} retailers={retailers} />}
      {tab === 'setup' && <Setup status={status} refreshStatus={refreshStatus} products={products} reloadProducts={reloadProducts} me={me} />}
      {tab === 'orders' && <>
        {calls.length > 0 && (
          <Panel className="callbacks" title="Call back requested" sub="The retailer asked to talk to a person. Call them, then mark it done.">
            <ul className="al">{calls.map((c) => (
              <li key={c.id}><b>{c.retailer_name}</b>: "{c.text}" <small>{new Date(c.at).toLocaleTimeString()}</small>{' '}
                <button className="small" onClick={async () => { await api.resolveHandoff(c.id); refresh() }}>Mark called</button></li>))}
            </ul>
          </Panel>)}
        <OrderList orders={data.orders} selected={order?.id} onSelect={select} fresh={fresh} />
        {order && <Review o={order} products={products} refresh={refresh} key={order.id} me={me} />}
      </>}
    </section>
  )
}
