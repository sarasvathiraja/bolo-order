import { BriefcaseBusiness, ClipboardList, Columns2, Crown, Eye, EyeOff, Layers, Lock, Mic, ShieldCheck, Store, TrendingUp, User } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from './api.js'
import { ROLE_LABEL } from './roles.js'
import ShopIllustration from './ShopIllustration.jsx'
import './desk/ops.css'

const ROLE_ICON = { owner: Crown, manager: ShieldCheck, staff: ClipboardList, sales: BriefcaseBusiness }
const SAYS = [
  ['EN', 'en', '10 packets sugar, 5 litres oil.'],
  ['TA', 'ta', '10 பாக்கெட் சர்க்கரை, 5 லிட்டர் எண்ணெய்.'],
  ['HI', 'hi', '10 पैकेट चीनी, 5 लीटर तेल।'],
]
const BENEFITS = [[Mic, 'Voice orders in local languages'], [Layers, 'Auto order understanding'], [TrendingUp, 'Faster order to billing']]

// The front door. Staff sign in with their own account. In demo mode, anyone can try a staff role or a shop in one click.
// onDone(mode, rid): 'desk' after a staff sign-in, 'chat' (as shop rid) for the retailer app, 'both' for the side-by-side demo view.
export default function Login({ onDone, demo }) {
  const [user, setUser] = useState('')
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [tab, setTab] = useState('staff')
  const [shops, setShops] = useState([])
  const accounts = demo?.demo_accounts || []
  const demoOn = accounts.length > 0 || !!demo
  useEffect(() => { if (demoOn) api.retailers().then(setShops).catch(() => setShops([])) }, [demoOn])
  const signIn = async (u, p, key) => {
    setBusy(key); setErr('')
    try { await api.login(u || 'owner', p); onDone('desk') } catch (x) { setErr(x.message) } finally { setBusy('') }
  }
  const submit = (e) => {
    e.preventDefault()
    if (!user.trim()) { setErr('Enter your username.'); return }
    if (!pw) { setErr('Enter your password.'); return }
    signIn(user.trim(), pw, 'form')
  }
  return (
    <div className="landing">
      <section className="landing-brand">
        <div className="lb-top"><span className="brand-mark big" aria-hidden="true"><Mic className="icon lg" /></span><b className="lb-name">Bolo Order</b></div>
        <h1>Take orders by voice.<br /><span>In your language.</span></h1>
        <p className="lb-langs">English · <span lang="ta">தமிழ்</span> · <span lang="hi">हिन्दी</span></p>
        <div className="lb-scene">
          <ShopIllustration className="lb-art" />
          <ul className="lb-says" aria-label="Example voice orders">
            {SAYS.map(([tag, lang, text]) => (
              <li key={tag}><span className={'lb-tag t-' + lang}>{tag}</span><span className="lb-wave" aria-hidden="true">{[6, 12, 18, 10, 16, 8, 14].map((h, i) => <i key={i} style={{ height: h }} />)}</span>
                <span lang={lang}>{text}</span></li>))}
          </ul>
        </div>
        <ul className="lb-benefits">{BENEFITS.map(([Icon, label]) => <li key={label}><Icon className="icon" aria-hidden="true" />{label}</li>)}</ul>
      </section>

      <section className="landing-card">
        <form className="login-form" onSubmit={submit} aria-labelledby="login-title" noValidate>
          <div><h2 id="login-title" className="login-title">Welcome back</h2><p className="sub">Sign in to your Bolo Order account.</p></div>
          <label>Username
            <span className="field"><User className="icon sm" aria-hidden="true" />
              <input autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} placeholder="Enter username" /></span></label>
          <label>Password
            <span className="field"><Lock className="icon sm" aria-hidden="true" />
              <input type={show ? 'text' : 'password'} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Enter password" />
              <button type="button" className="eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show}>
                {show ? <EyeOff className="icon sm" /> : <Eye className="icon sm" />}</button></span></label>
          {err && <p className="bad" role="alert">{err}</p>}
          <button className="p big" disabled={!!busy}>{busy === 'form' ? 'Signing in…' : 'Sign in'}</button>
          <p className="helper">Forgot password? Ask your owner to reset it.</p>
        </form>

        {demoOn && (
          <div className="try-as">
            <p className="try-title"><span>Try a demo</span></p>
            <div className="demo-tabs" role="tablist" aria-label="Demo accounts">
              <button type="button" role="tab" aria-selected={tab === 'staff'} onClick={() => setTab('staff')}>Staff (distributor)</button>
              <button type="button" role="tab" aria-selected={tab === 'shops'} onClick={() => setTab('shops')}>Retailers (shops)</button>
            </div>
            {tab === 'staff' ? (
              <div className="try-grid" role="tabpanel" aria-label="Staff accounts">
                {accounts.length === 0 && <p className="sub">Sample staff accounts are off on this server.</p>}
                {accounts.map((a) => {
                  const Icon = ROLE_ICON[a.role] || ClipboardList
                  return (
                    <button key={a.username} type="button" className="try" disabled={!!busy} onClick={() => signIn(a.username, demo.demo_password, a.username)}>
                      <Icon className="icon" aria-hidden="true" /><b>{ROLE_LABEL[a.role] || a.role}</b>
                      <span>{busy === a.username ? 'Signing in…' : a.name.split(' (')[0]}</span></button>)
                })}
              </div>
            ) : (
              <div className="try-grid shops" role="tabpanel" aria-label="Shops">
                {shops.length === 0 && <p className="sub">Loading shops…</p>}
                {shops.map((s) => (
                  <button key={s.id} type="button" className="try" onClick={() => onDone('chat', s.id)}>
                    <Store className="icon" aria-hidden="true" /><b>{s.name}</b><span>Order by voice</span></button>))}
              </div>
            )}
            <button type="button" className="link demo-view" onClick={() => onDone('both')}>
              <Columns2 className="icon sm" aria-hidden="true" />View demo: Retailer and Order Desk side by side →</button>
          </div>)}
      </section>
    </div>
  )
}
