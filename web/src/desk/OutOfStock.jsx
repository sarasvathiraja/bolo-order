import { useEffect, useState } from 'react'
import { api } from '../api.js'

const diffLabel = (d) => (d == null ? '' : Math.abs(d) < 0.5 ? ', same price'
  : `, ₹${Math.round(Math.abs(d)).toLocaleString('en-IN')} ${d > 0 ? 'more' : 'less'}`)

// Mark a line out of stock and ask the retailer (by voice message) to accept a substitute.
export default function OutOfStock({ order, line, act, auto = false }) {
  const [options, setOptions] = useState(null)
  const [pick, setPick] = useState('')
  const [state, setState] = useState('idle')  // idle | loading | error | sending
  const [err, setErr] = useState('')
  const load = async () => {
    setState('loading'); setErr('')
    try { const s = await api.substitutes(order.id, line); setOptions(s); setPick(s[0]?.sku || ''); setState('idle') } catch (e) { setErr(e.message); setState('error') }
  }
  useEffect(() => { if (auto) load() }, [])
  if (!options) {
    return <>
      {!auto && <button className="small" disabled={state === 'loading'} onClick={load}>Mark out of stock</button>}
      {state === 'loading' && <small role="status">Finding substitutes in stock…</small>}
      {err && <p className="bad" role="alert">{err} <button className="small" onClick={load}>Try again</button></p>}
    </>
  }
  if (!options.length) return <p className="mute-note">No substitute in stock in the same category. Call the retailer or remove the item.</p>
  return (
    <div className="oos">
      <p className="mute-note">Marks this product's stock as 0 and asks the retailer by voice message to accept a substitute.</p>
      <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Substitute">
        {options.map((p) => <option key={p.sku} value={p.sku}>{p.name} (₹{p.price}{diffLabel(p.price_diff)})</option>)}
      </select>
      <button className="small p" disabled={!pick || state === 'sending'}
        onClick={async () => { setState('sending'); try { await act(() => api.substitute(order.id, line, pick)) } finally { setState('idle') } }}>
        {state === 'sending' ? 'Asking…' : 'Ask retailer'}</button>
    </div>
  )
}
