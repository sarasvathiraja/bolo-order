import { BriefcaseBusiness, ClipboardList, Columns2, Crown, Lock, Mic, ShieldCheck, Store } from 'lucide-react'
import { useState } from 'react'
import { api } from './api.js'
import { ROLE_LABEL } from './roles.js'
import './desk/ops.css'

const ROLE_ICON = { owner: Crown, manager: ShieldCheck, staff: ClipboardList, sales: BriefcaseBusiness }

// The front door. Staff sign in with their own account; in demo mode anyone can try each role in one click.
// onDone(mode): 'desk' after a staff sign-in, 'chat' for the retailer app, 'both' for the side-by-side demo view.
export default function Login({ onDone, demo }) {
  const [user, setUser] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const signIn = async (u, p, key) => {
    setBusy(key); setErr('')
    try { await api.login(u || 'owner', p); onDone('desk') } catch (x) { setErr(x.message) } finally { setBusy('') }
  }
  const submit = (e) => { e.preventDefault(); signIn(user, pw, 'form') }
  const accounts = demo?.demo_accounts || []
  return (
    <div className="landing">
      <section className="landing-brand">
        <span className="brand-mark big" aria-hidden="true"><Mic className="icon lg" /></span>
        <h1>Bolo Order</h1>
        <p>Kirana shops order by voice in Hinglish, Hindi or Tamil. Your team sees what needs a decision.</p>
      </section>
      <section className="landing-card">
        <form className="login-form" onSubmit={submit} aria-labelledby="login-title">
          <div className="login-head"><span className="lock"><Lock className="icon" aria-hidden="true" /></span>
            <div><h2 id="login-title">Sign in</h2><p className="sub">Order desk and sales team</p></div></div>
          <label>Username<input autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} placeholder="vikram" /></label>
          <label>Password<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
          {err && <p className="bad" role="alert">{err}</p>}
          <button className="p" disabled={!pw || !!busy}>{busy === 'form' ? 'Signing in…' : 'Sign in'}</button>
        </form>
        {(accounts.length > 0 || demo) && (
          <div className="try-as">
            <p className="try-title">Try as</p>
            <div className="try-grid">
              <button type="button" className="try" onClick={() => onDone('chat')}>
                <Store className="icon" aria-hidden="true" /><b>Retailer</b><span>Order by voice</span></button>
              {accounts.map((a) => {
                const Icon = ROLE_ICON[a.role] || ClipboardList
                return (
                  <button key={a.username} type="button" className="try" disabled={!!busy}
                    onClick={() => signIn(a.username, demo.demo_password, a.username)}>
                    <Icon className="icon" aria-hidden="true" /><b>{ROLE_LABEL[a.role] || a.role}</b>
                    <span>{busy === a.username ? 'Signing in…' : a.name.split(' (')[0]}</span></button>)
              })}
            </div>
            <button type="button" className="link demo-view" onClick={() => onDone('both')}>
              <Columns2 className="icon sm" aria-hidden="true" />Demo view: retailer and order desk side by side</button>
          </div>)}
      </section>
    </div>
  )
}
