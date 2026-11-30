import { Info, LogOut, Mic, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from './api.js'
import Chat from './chat/Chat.jsx'
import Desk from './desk/Desk.jsx'
import Login from './Login.jsx'
import { ROLE_LABEL } from './roles.js'
import './desk/shell.css'

const MODE_KEY = 'bolo:mode'
const saved = () => { try { return sessionStorage.getItem(MODE_KEY) } catch { return null } }

// Two letters always: "Asha" -> AS, "Murugan Stores" -> MS
const initials = (n) => {
  const w = n.split(/\s+/).filter(Boolean)
  return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '').slice(0, 2)).toUpperCase()
}

export default function App() {
  const [status, setStatus] = useState(null)
  const [retailers, setRetailers] = useState([])
  const [rid, setRidState] = useState(() => { try { return sessionStorage.getItem('bolo:rid') || 'r1' } catch { return 'r1' } })
  const setRid = (id) => { setRidState(id); try { sessionStorage.setItem('bolo:rid', id) } catch { /* private mode */ } }
  const [tick, setTick] = useState(0)
  // mode: how this person came in (null = the sign-in screen). view: what is on screen right now.
  const [mode, setMode] = useState(saved)
  const [view, setView] = useState(() => saved() || 'chat')
  const [error, setError] = useState('')
  const [me, setMe] = useState(null)  // who is signed in at the order desk

  const refreshStatus = () => api.status().then(setStatus)
  const refreshMe = () => api.me().then(setMe).catch(() => setMe(null))
  const load = () => Promise.all([refreshStatus(), api.retailers().then((rs) => {
    setRetailers(rs)
    // no shop picked yet in this tab: start with the first one listed (Murugan Stores in the demo)
    try { if (!sessionStorage.getItem('bolo:rid') && rs[0]) setRidState(rs[0].id) } catch { if (rs[0]) setRidState(rs[0].id) }
  })])

  useEffect(() => {
    const ask = () => enter(null)
    window.addEventListener('bolo:login', ask)
    // The database can take a few seconds on first start; keep trying instead of stopping.
    let tries = 0, stop = false
    const start = () => load().then(() => setError('')).catch(() => {
      setError('Starting up… connecting to the database.')
      if (!stop && ++tries < 30) setTimeout(start, 2000)
    })
    start()
    refreshMe()
    return () => { stop = true; window.removeEventListener('bolo:login', ask) }
  }, [])

  function enter(m) {
    try { m ? sessionStorage.setItem(MODE_KEY, m) : sessionStorage.removeItem(MODE_KEY) } catch { /* private mode */ }
    setMode(m); if (m) setView(m)
  }
  const loggedIn = (m, shop) => { if (shop) setRid(shop); enter(m); setError(''); load(); refreshMe(); setTick((t) => t + 1) }
  const signOut = () => { try { sessionStorage.removeItem('boloCopilotHistory'); sessionStorage.removeItem('bolo:rid') } catch { /* private mode */ } api.logout(); enter(null); refreshMe(); setTick((t) => t + 1) }
  const shop = retailers.find((r) => r.id === rid)
  // Who is signed in, shown on every screen: initials avatar, name, role.
  const person = mode === 'chat' ? { name: shop?.name || 'Retailer', role: 'Retailer · ordering by voice', tone: 'shop' }
    : mode === 'both' ? { name: 'Demo view', role: 'Retailer and order desk', tone: 'demo' }
    : me && !me.demo ? { name: me.name, role: ROLE_LABEL[me.role] || me.role, tone: me.role }
    : { name: me?.name || 'Demo owner', role: 'Owner (demo)', tone: 'owner' }
  // Staff or sales taking an order for a shop (e.g. on the phone): open that shop's chat next to the desk.
  const orderForShop = (id) => { setRid(id); setView(window.innerWidth < 760 ? 'chat' : 'both') }

  return (
    <div className="app">
      {mode && <header className="top">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true"><Mic className="icon lg" /></span>
          <h1>Bolo Order</h1>
          <span className="info-tip" title="Kirana owners order by voice in Hinglish, Hindi or Tamil. The AI only interprets; the catalogue and rules decide prices, stock and credit. Sample shops and products.">
            <Info className="icon sm" aria-label="About Bolo Order" /></span>
        </div>
        <div className="top-right">
          {mode && (
            <span className="whoami" aria-label="Signed in">
              {mode === 'desk' && view !== 'desk' &&
                <button className="small" onClick={() => setView('desk')}><X className="icon sm" aria-hidden="true" />Close shop chat</button>}
              {person.name && (
                <span className="person">
                  <span className={'avatar av-' + person.tone} aria-hidden="true">{initials(person.name)}</span>
                  <span className="person-text"><b>{person.name}</b><small>{person.role}</small></span>
                </span>)}
              <button className="small signout" onClick={signOut}><LogOut className="icon sm" aria-hidden="true" />Sign out</button>
            </span>)}
        </div>
      </header>}
      {error && <p className="keynote">{error}</p>}
      {!mode ? <Login onDone={loggedIn} demo={me} /> : <main className={'wrap view-' + view}>
        {retailers.length > 0 && view !== 'desk' &&
          <Chat retailers={retailers} rid={rid} setRid={setRid} status={status} fixed={mode === 'chat'} onChange={() => setTick((t) => t + 1)} />}
        {view !== 'chat' && status && <Desk status={status} tick={tick} refreshStatus={refreshStatus} retailers={retailers} me={me} onOrderForShop={orderForShop} />}
      </main>}
    </div>
  )
}
