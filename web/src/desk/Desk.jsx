import { BarChart3, ReceiptText, Settings, Sparkles, Sun } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { Panel } from '../ui.jsx'
import { tabsOf } from '../roles.js'
import Agents from './Agents.jsx'
import Home from './Home.jsx'
import Insights from './Insights.jsx'
import OrderList, { useCounts } from './OrderList.jsx'
import Review from './Review.jsx'
import Setup from './Setup.jsx'
import './shell.css'

const NAV = {
  today: { label: 'Today', Icon: Sun }, orders: { label: 'Orders', Icon: ReceiptText }, agents: { label: 'Agents', Icon: Sparkles },
  insights: { label: 'Insights', Icon: BarChart3 }, setup: { label: 'Setup', Icon: Settings },
}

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
  const allowed = tabsOf(me)
  useEffect(() => { if (!allowed.includes(tab)) setTab(allowed[0]) }, [allowed.join()])
  const openOrder = (id) => { select(id); setTab('orders') }

  return (
    <section className="desk with-rail" aria-label="Distributor order desk">
      <nav className="rail" aria-label="Desk sections">
        {allowed.map((k) => {
          const { label, Icon } = NAV[k]
          return (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}>
              <Icon className="icon lg" aria-hidden="true" />{label}
              {k === 'orders' && counts.action > 0 && <span className="badge" aria-label={`${counts.action} need action`}>{counts.action}</span>}
            </button>)
        })}
      </nav>
      <div className="desk-main">
      <p className="desk-title"><b>{status?.distributor?.name}</b> order desk</p>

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
      </div>
    </section>
  )
}
