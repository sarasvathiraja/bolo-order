import { Lock } from 'lucide-react'
import { useState } from 'react'
import { api } from './api.js'
import { ROLE_LABEL } from './roles.js'
import './desk/ops.css'

// Staff sign-in: shown when the server asks, or when someone signs in to act under their own name.
export default function Login({ onDone, onCancel, demo }) {
  const [user, setUser] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await api.login(user || 'owner', pw); onDone() } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <div className="login-wrap" role="dialog" aria-modal="true" aria-labelledby="login-title">
      <form className="panel login" onSubmit={submit}>
        <div className="login-head"><span className="lock"><Lock className="icon" aria-hidden="true" /></span>
          <div><h2 id="login-title">Sign in</h2><p className="sub">Your own account, 12 hours on this tab.</p></div></div>
        <label>Username<input autoFocus autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} placeholder="vikram" /></label>
        <label>Password<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {err && <p className="bad" role="alert">{err}</p>}
        <button className="p" disabled={!pw || busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
        {demo?.demo_accounts?.length > 0 && (
          <div className="demo-accts">
            <small>Sample accounts · password <b>{demo.demo_password}</b></small>
            <div>{demo.demo_accounts.map((a) => (
              <button key={a.username} type="button" className={'small role-btn r-' + a.role} onClick={() => { setUser(a.username); setPw(demo.demo_password) }}>
                {a.name.split(' (')[0]}<span>{ROLE_LABEL[a.role] || a.role}</span></button>))}
            </div>
          </div>)}
      </form>
    </div>
  )
}
