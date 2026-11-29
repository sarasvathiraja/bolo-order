import { useState } from 'react'
import { api } from './api.js'

// Staff sign-in. Shown when the server asks for it, or when someone chooses to sign in (to act under their own name).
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
        <h2 id="login-title">Order desk sign-in</h2>
        <p className="sub">For distributor staff. Each person signs in with their own account; you stay signed in on this tab for 12 hours.</p>
        <label>Username<input autoFocus autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} placeholder="e.g. vikram" /></label>
        <label>Password<input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {err && <p className="bad" role="alert">{err}</p>}
        <button className="p" disabled={!pw || busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
        {demo?.demo_accounts?.length > 0 && (
          <div className="demo-accts">
            <small>Sample accounts (demo only, password <b>{demo.demo_password}</b>):</small>
            <div>{demo.demo_accounts.map((a) => (
              <button key={a.username} type="button" className="small" onClick={() => { setUser(a.username); setPw(demo.demo_password) }}>
                {a.name}</button>))}
            </div>
          </div>)}
      </form>
    </div>
  )
}
