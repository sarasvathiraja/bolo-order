import { useState } from 'react'

// Searchable product choice: suggested products first, then everything matching the search.
export default function ProductPicker({ line, products, value, onChange }) {
  const [q, setQ] = useState('')
  const suggested = [...new Set([...(line.candidates || []), ...(line.suggest || [])])].filter((s) => products[s])
  const rest = Object.values(products).filter((p) => p.active !== false && !suggested.includes(p.sku) && (!q || (p.name + ' ' + p.sku).toLowerCase().includes(q.toLowerCase())))
  return (
    <div className="picker">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product" aria-label="Search product" />
      <select value={value || ''} onChange={(e) => onChange(e.target.value)} aria-label="Product">
        <option value="">Choose product</option>
        {suggested.length > 0 && <optgroup label="Suggested">{suggested.map((s) => <option key={s} value={s}>{products[s].name}</option>)}</optgroup>}
        <optgroup label={q ? 'Matches' : 'All products'}>{rest.slice(0, 60).map((p) => <option key={p.sku} value={p.sku}>{p.name}</option>)}</optgroup>
      </select>
    </div>
  )
}
