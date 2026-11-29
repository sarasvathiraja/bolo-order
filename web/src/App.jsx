import { useEffect, useState } from 'react'
import { api } from './api.js'
import Chat from './chat/Chat.jsx'
import Desk from './desk/Desk.jsx'
import Login from './Login.jsx'
import { ROLE_LABEL } from './roles.js'
import { Segmented } from './ui.jsx'

const VIEWS = [['both', 'Both'], ['chat', 'Retailer'], ['desk', 'Distributor']]

export default function App() {
  const [status, setStatus] = useState(null)
  const [retailers, setRetailers] = useState([])
  const [rid, setRid] = useState('r1')
  const [tick, setTick] = useState(0)
  const [needLogin, setNeedLogin] = useState(false)
  // Phones open on the retailer chat; wide screens show both sides.
  const [view, setView] = useState(() => (window.innerWidth < 760 ? 'chat' : 'both'))
  const [error, setError] = useState('')
  const [me, setMe] = useState(null)  // who is signed in at the order desk

  const refreshStatus = () => api.status().then(setStatus)
  const refreshMe = () => api.me().then(setMe).catch(() => setMe(null))
  const load = () => Promise.all([refreshStatus(), api.retailers().then(setRetailers)])

  useEffect(() => {
    const ask = () => setNeedLogin(true)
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

  const loggedIn = () => { setNeedLogin(false); setError(''); load(); refreshMe(); setTick((t) => t + 1) }
  const signOut = () => { api.logout(); refreshMe(); setTick((t) => t + 1) }
  // Staff or sales taking an order for a shop (e.g. on the phone): open that shop's chat next to the desk.
  const orderForShop = (id) => { setRid(id); setView(window.innerWidth < 760 ? 'chat' : 'both') }

  return (
    <div className="app">
      <header className="top">
        <div><h1>Bolo Order</h1><p className="tag">Kirana owners speak an order in Hindi or Tamil; the distributor gets a checked, confirmed order. Sample retailers, products and prices.</p></div>
        <div className="top-right">
          {me && view !== 'chat' && (
            <span className="whoami" aria-label="Signed in">
              <span className={'chip ' + (me.demo ? 'mute' : 'info')}>{me.demo ? me.name : `${me.name} · ${ROLE_LABEL[me.role] || me.role}`}</span>
              {me.demo ? <button className="small" onClick={() => setNeedLogin(true)}>Sign in as staff</button>
                : <button className="small" onClick={signOut}>Sign out</button>}
            </span>)}
          <Segmented options={VIEWS} value={view} onChange={setView} label="View" />
        </div>
      </header>
      {error && !needLogin && <p className="keynote">{error}</p>}
      {needLogin && <Login onDone={loggedIn} demo={me} onCancel={me ? () => setNeedLogin(false) : null} />}
      <main className={'wrap view-' + view}>
        {retailers.length > 0 && view !== 'desk' &&
          <Chat retailers={retailers} rid={rid} setRid={setRid} status={status} onChange={() => setTick((t) => t + 1)} />}
        {view !== 'chat' && status && <Desk status={status} tick={tick} refreshStatus={refreshStatus} retailers={retailers} me={me} onOrderForShop={orderForShop} />}
      </main>
      <footer className="foot">The AI only interprets; the catalogue and rules decide. With no AI key, the rules engine runs the same flow.</footer>
    </div>
  )
}
