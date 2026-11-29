import { useState } from 'react'
import { api } from './api.js'

// Shown when the server asks for staff login (only when OPERATOR_PASSWORD is set).
export default function Login({ onDone }) {
  const [pw, setPw] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('')
    try { await api.login(pw); onDone() } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <div className="login-wrap" role="dialog" aria-modal="true" aria-labelledby="login-title">
      <form className="panel login" onSubmit={submit}>
        <h2 id="login-title">Order desk login</h2>
        <p className="sub">For distributor staff. You stay logged in on this tab for 12 hours.</p>
        <label>Password<input type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {err && <p className="bad" role="alert">{err}</p>}
        <button className="p" disabled={!pw || busy}>{busy ? 'Logging in…' : 'Log in'}</button>
      </form>
    </div>
  )
}
