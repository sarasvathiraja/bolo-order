import { Flag, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, rupee } from '../../api.js'
import OutOfStock from '../OutOfStock.jsx'
import ProductPicker from '../ProductPicker.jsx'
import { matchReason } from './explain.js'
import { orderApi } from './orderApi.js'

export const lineName = (l, products) => (l.sku ? products[l.sku]?.name || l.sku : `"${l.phrase}"`)

// Catalogue facts for one product: name, SKU, price, stock and the words shops use for it.
function ProductCard({ sku, products, retailerId, retailerName }) {
  const p = products[sku]
  const [learned, setLearned] = useState(null)
  useEffect(() => { orderApi.learned().then((a) => setLearned(a.filter((x) => x.sku === sku))).catch(() => setLearned([])) }, [sku])
  if (!p) return <p className="mute-note">This product is no longer in the catalogue ({sku}).</p>
  const words = (p.aliases || []).filter(Boolean)
  const mine = (learned || []).filter((x) => x.retailer_id === retailerId).map((x) => x.phrase)
  return (
    <dl className="pcard">
      <div><dt>Product</dt><dd><b>{p.name}</b>{p.active === false && <span className="chip mute">Removed from catalogue</span>}</dd></div>
      <div><dt>SKU</dt><dd><code>{p.sku}</code></dd></div>
      <div><dt>Price</dt><dd className="money">{rupee(p.price)} a pack{p.per_carton > 1 ? ` · ${p.per_carton} in a carton (${rupee(p.price * p.per_carton)})` : ''}</dd></div>
      <div><dt>In stock</dt><dd>{(p.stock ?? 0).toLocaleString('en-IN')} packs on hand</dd></div>
      {(p.brand || p.cat) && <div><dt>Brand</dt><dd>{[p.brand, p.cat].filter(Boolean).join(' · ')}</dd></div>}
      <div className="wide"><dt>Words shops say</dt><dd>{words.length ? words.map((w) => <span key={w} className="chip mute">{w}</span>) : <small>None saved</small>}</dd></div>
      {learned && mine.length > 0 && <div className="wide"><dt>{retailerName} says</dt><dd>{mine.map((w) => <span key={w} className="chip ok">{w}</span>)}</dd></div>}
    </dl>
  )
}

// The panel under one item for the action chosen in its ⋯ menu (or its "How it was matched" chip).
export default function LinePanel({ mode, o, l, i, products, run, onClose, act }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [qty, setQty] = useState(String(l.qty ?? ''))
  const [pick, setPick] = useState(l.sku || '')
  const [note, setNote] = useState('')
  const first = useRef(null)
  const box = useRef(null)
  useEffect(() => { box.current?.scrollIntoView?.({ block: 'nearest' }); first.current?.focus({ preventScroll: true }) }, [mode])
  const ready = o.status === 'Ready for billing'
  const name = lineName(l, products)
  const go = async (fn, ok) => {
    setBusy(true); setErr('')
    try { await run(fn, ok); onClose() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const q = Number(qty)
  const qtyOk = Number.isInteger(q) && q >= 1 && q <= 9999
  const titles = { details: 'Product details', how: 'How it was matched', change: 'Change matched product', qty: 'Edit quantity',
    remove: 'Remove item', flag: 'Flag for review', oos: 'Out of stock' }
  const backNote = ready && <p className="mute-note">This order is ready for billing. The change sends it back to Needs review, so it is approved again.</p>

  return (
    <div ref={box} className="lpanel" role="region" aria-label={`${titles[mode]}: ${name}`} onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <div className="lpanel-head"><b>{titles[mode]}</b><small>{name}</small>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose} ref={mode === 'details' || mode === 'how' ? first : undefined}><X className="icon sm" aria-hidden="true" /></button></div>

      {mode === 'details' && <ProductCard sku={l.sku} products={products} retailerId={o.retailer_id} retailerName={o.retailer_name} />}

      {mode === 'how' && <ul className="why">{matchReason(l).map((w) => <li key={w}>{w}</li>)}
        <li className="mute-note">The retailer said: "{l.said || l.phrase}"</li></ul>}

      {mode === 'change' && <>
        <ProductPicker line={l} products={products} value={pick} onChange={setPick} />
        {o.status === 'Needs review' && <p className="mute-note">The shop's words are saved for next time, so this match is remembered.</p>}
        {ready && pick !== l.sku && backNote}
        <div className="btns"><button className="p small" disabled={busy || !pick || (ready && pick === l.sku)}
          onClick={() => go(() => (ready ? orderApi.changeLine(o.id, i, pick) : api.approveLine(o.id, i, pick)), `Now using ${products[pick]?.name}`)}>
          {busy ? 'Saving…' : pick ? `Use ${products[pick]?.name}` : 'Choose a product'}</button>
          <button className="small" onClick={onClose}>Cancel</button></div>
      </>}

      {mode === 'qty' && <form onSubmit={(e) => { e.preventDefault(); if (qtyOk) go(() => orderApi.setQty(o.id, i, q), `Quantity is now ${q} ${l.unit}`) }}>
        <label className="qty-edit">Quantity <input ref={first} type="number" inputMode="numeric" min="1" max="9999" step="1" value={qty}
          onChange={(e) => setQty(e.target.value)} aria-invalid={!qtyOk} /> <span>{l.unit}</span></label>
        {!qtyOk && qty !== '' && <p className="bad">Enter a whole number from 1 to 9999.</p>}
        <p className="mute-note">The total, credit limit and stock are checked again.{ready ? ' If a check fails, the order goes back to Needs review.' : ''}</p>
        <div className="btns"><button className="p small" type="submit" disabled={busy || !qtyOk || q === l.qty}>{busy ? 'Saving…' : 'Save quantity'}</button>
          <button className="small" type="button" onClick={onClose}>Cancel</button></div>
      </form>}

      {mode === 'remove' && <>
        <p>Remove <b>{name}</b> ({l.qty ?? '?'} {l.unit}) from this order? The total is worked out again.</p>
        <div className="btns"><button ref={first} className="ghost-bad small" disabled={busy} onClick={() => go(() => orderApi.removeLine(o.id, i), `${name} removed`)}>
          <Trash2 className="icon sm" aria-hidden="true" />{busy ? 'Removing…' : 'Remove item'}</button>
          <button className="small" onClick={onClose}>Keep it</button></div>
      </>}

      {mode === 'flag' && (l.flagged ? <>
        <p>Flagged{l.flagged.note ? `: "${l.flagged.note}"` : ''}. Clear the flag once it has been checked.</p>
        <div className="btns"><button ref={first} className="small p" disabled={busy} onClick={() => go(() => orderApi.flagLine(o.id, i, false), 'Flag cleared')}>{busy ? 'Saving…' : 'Clear flag'}</button>
          <button className="small" onClick={onClose}>Cancel</button></div>
      </> : <form onSubmit={(e) => { e.preventDefault(); go(() => orderApi.flagLine(o.id, i, true, note.trim()), 'Flagged for review') }}>
        <label className="note-edit">What should someone check? (optional)<input ref={first} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Pack size, price, quantity" /></label>
        {ready && <p className="mute-note">The order goes back to Needs review until someone approves it again.</p>}
        <div className="btns"><button className="small btn-gold" type="submit" disabled={busy}><Flag className="icon sm" aria-hidden="true" />{busy ? 'Saving…' : 'Flag for review'}</button>
          <button className="small" type="button" onClick={onClose}>Cancel</button></div>
      </form>)}

      {mode === 'oos' && <OutOfStock order={o} line={i} act={act} auto />}

      {err && <p className="bad" role="alert">{err}</p>}
    </div>
  )
}
