import { BarChart3, ReceiptText, Settings, Sparkles, Sun } from 'lucide-react'
import { navigate, useRoute } from '../route.js'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { Panel } from '../ui.jsx'
import { permsOf, tabsOf } from '../roles.js'
import Agents from './Agents.jsx'
import AskBolo from './AskBolo.jsx'
import Home from './Home.jsx'
import Insights from './Insights.jsx'
import Money from './Money.jsx'
import OrderList, { useCounts } from './OrderList.jsx'
import Review from './Review.jsx'
import Setup from './Setup.jsx'
import Shop from './Shop.jsx'
import './shell.css'

const NAV = {
  today: { label: 'Today', Icon: Sun }, orders: { label: 'Orders', Icon: ReceiptText }, agents: { label: 'AI Team', Icon: Sparkles },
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
  const route = useRoute()
  // The address bar decides the screen: #/today, #/orders?show=action&id=BO-1001, #/money/dues, #/shop/r2 …
  const page = route.parts[0] || 'today'
  const tab = NAV[page] ? page : ['money', 'shop'].includes(page) ? page : 'today'
  const sel = tab === 'orders' ? route.params.id || null : null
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
  const TITLES = { money: { dues: 'Dues', payments: 'Payments', risk: 'Credit risk' }[route.parts[1]] || 'Money', shop: 'Shop' }
  const pageTitle = sel || NAV[tab]?.label || TITLES[tab]
  useEffect(() => { document.title = (counts.action ? `(${counts.action}) ` : '') + pageTitle + ' · Bolo Order' }, [counts.action, pageTitle])
  const order = data.orders.find((o) => o.id === sel)
  const calls = data.calls.filter((c) => c.status === 'open')
  const go = (path, params) => navigate(path, params)
  const select = (id, auto = false) => { navigate('orders', { ...route.params, id }, { replace: auto }); setFresh((f) => f.filter((x) => x !== id)) }
  const allowed = tabsOf(me)
  useEffect(() => { if (NAV[tab] && !allowed.includes(tab)) navigate(allowed[0], {}, { replace: true }) }, [allowed.join(), tab])
  const openOrder = (id) => { setFresh((f) => f.filter((x) => x !== id)); navigate('orders', { show: 'all', id }) }
  const openShop = (rid) => navigate('shop/' + rid)
  const railActive = NAV[tab] ? tab : 'today'  // money and shop pages are opened from Today

  return (
    <section className="desk with-rail" aria-label="Distributor order desk">
      <nav className="rail" aria-label="Desk sections">
        {allowed.map((k) => {
          const { label, Icon } = NAV[k]
          return (
            <a key={k} href={'#/' + k} className="rail-link" aria-current={railActive === k ? 'page' : undefined}>
              <Icon className="icon lg" aria-hidden="true" />{label}
              {k === 'orders' && counts.action > 0 && <span className="badge" aria-label={`${counts.action} need action`}>{counts.action}</span>}
            </a>)
        })}
      </nav>
      <div className="desk-main">
      <p className="desk-title"><b>{status?.distributor?.name}</b> order desk</p>

      {tab === 'today' && <Home tick={tick} onOpenOrder={openOrder} onOrderForShop={onOrderForShop} onOpenShop={openShop} go={go} me={me} />}
      {tab === 'money' && <Money view={route.parts[1] || 'dues'} params={route.params} tick={tick} me={me} onOpenShop={openShop} go={go} />}
      {tab === 'shop' && <Shop rid={route.parts[1]} tick={tick} me={me} onOpenOrder={openOrder} onOrderForShop={onOrderForShop} go={go} />}
      {tab === 'agents' && <Agents tick={tick} onOrderForShop={onOrderForShop} />}
      {tab === 'insights' && <Insights metrics={data.metrics} aliases={data.aliases} products={products} retailers={retailers} />}
      {tab === 'setup' && <Setup tab={route.params.tab} status={status} refreshStatus={refreshStatus} products={products} reloadProducts={reloadProducts} me={me} />}
      {tab === 'orders' && <>
        {calls.length > 0 && (
          <Panel className="callbacks" title="Call back requested" sub="These shops asked for a person. Call, then mark done.">
            <ul className="al">{calls.map((c) => (
              <li key={c.id}><b>{c.retailer_name}</b>: "{c.text}" <small>{new Date(c.at).toLocaleTimeString()}</small>{' '}
                {permsOf(me).call && <button className="small" onClick={async () => {
                  try { await api.resolveHandoff(c.id); refresh() } catch (x) { window.alert(x.message) } }}>Mark called</button>}</li>))}
            </ul>
          </Panel>)}
        <div className="orders-split">
          <div className="os-list"><OrderList orders={data.orders} selected={order?.id} onSelect={select} fresh={fresh} products={products}
          filter={route.params.show} when={route.params.when} q={route.params.q || ''} onOpenShop={openShop}
          onFilter={(show, extra = {}) => navigate('orders', { ...route.params, show, ...extra }, { replace: true })} /></div>
          <div className="os-detail">{order ? <Review o={order} products={products} refresh={refresh} key={order.id} me={me} onOpenShop={openShop} /> : <div className="panel os-empty"><p className="sub">Pick an order on the left to see it here.</p></div>}</div>
        </div>
      </>}
      </div>
      <AskBolo />
    </section>
  )
}
