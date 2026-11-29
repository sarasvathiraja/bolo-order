import { useState } from 'react'
import { api } from '../api.js'

// Mark a line out of stock and ask the retailer (by voice message) to accept a substitute.
export default function OutOfStock({ order, line, act }) {
  const [options, setOptions] = useState(null)
  const [pick, setPick] = useState('')
  if (!options) {
    return <button className="small" onClick={async () => {
      const s = await api.substitutes(order.id, line); setOptions(s); setPick(s[0]?.sku || '')
    }}>Mark out of stock</button>
  }
  if (!options.length) return <small>No substitute in stock</small>
  return (
    <div className="oos">
      <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Substitute">
        {options.map((p) => <option key={p.sku} value={p.sku}>{p.name} (₹{p.price})</option>)}
      </select>
      <button className="small p" onClick={() => act(() => api.substitute(order.id, line, pick))}>Ask retailer</button>
    </div>
  )
}
