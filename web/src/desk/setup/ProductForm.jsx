import { useState } from 'react'
import { api } from '../../api.js'
import { Field, Notice } from './common.jsx'

export const EMPTY = { sku: '', name: '', category: '', brand: '', per_carton: '1', pack_rank: '1', price: '', stock: '', aliases: '', description: '' }

export const toForm = (p) => ({ sku: p.sku, name: p.name, category: p.cat || '', brand: p.brand || '', per_carton: String(p.per_carton ?? 1),
  pack_rank: String(p.rank ?? 1), price: String(p.price), stock: String(p.stock),
  aliases: (p.aliases || []).filter((a) => a !== p.brand).join(' | '), description: p.description || '' })

const int = (v) => /^\d+$/.test(String(v).trim())

function check(f, isNew, products) {
  const e = {}
  const sku = f.sku.trim().toUpperCase()
  if (!sku) e.sku = 'SKU is required, e.g. LB125.'
  else if (!/^[A-Z0-9_-]{1,30}$/.test(sku)) e.sku = 'Letters, numbers, - or _ only (up to 30).'
  else if (isNew && products[sku]) e.sku = `Already used by ${products[sku].name}${products[sku].active === false ? ' (removed: restore it instead)' : ''}.`
  if (!f.name.trim()) e.name = 'Name is required.'
  if (f.price === '' || isNaN(Number(f.price)) || Number(f.price) < 0) e.price = 'A number, 0 or more.'
  if (!int(f.stock)) e.stock = 'A whole number, 0 or more.'
  if (!int(f.per_carton) || Number(f.per_carton) < 1 || Number(f.per_carton) > 10000) e.per_carton = 'A whole number from 1 to 10,000.'
  if (!int(f.pack_rank) || Number(f.pack_rank) < 1 || Number(f.pack_rank) > 99) e.pack_rank = 'A whole number from 1 to 99.'
  const words = f.aliases.split('|').map((w) => w.trim()).filter(Boolean)
  if (words.some((w) => w.length > 60)) e.aliases = 'Each word or phrase: up to 60 characters.'
  else if (words.length > 20) e.aliases = 'Up to 20 words per product.'
  return e
}

// Add or edit one product. The SKU is fixed once a product exists. Pack size goes in the name (it's what shops say).
export default function ProductForm({ start, isNew, products, onSaved, onCancel }) {
  const [f, setF] = useState(start)
  const [errs, setErrs] = useState({})
  const [touched, setTouched] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => { const n = { ...f, [k]: e.target.value }; setF(n); if (touched) setErrs(check(n, isNew, products)) }
  const save = async (e) => {
    e.preventDefault(); setErr(''); setTouched(true)
    const found = check(f, isNew, products)
    setErrs(found)
    if (Object.keys(found).length) return
    setBusy(true)
    const sku = f.sku.trim().toUpperCase()
    const body = { name: f.name.trim(), price: Number(f.price), stock: Number(f.stock), aliases: f.aliases, category: f.category.trim(),
      brand: f.brand.trim(), per_carton: Number(f.per_carton), pack_rank: Number(f.pack_rank), description: f.description.trim() }
    try {
      const r = await (isNew ? api.addProduct(sku, body) : api.editProduct(sku, body))
      const asked = r?.rechecked || []  // open orders now short of this product: the shops were asked at once
      onSaved(isNew ? `Added ${body.name}. Shops can order it now.`
        : `Saved ${body.name}.` + (asked.length ? ` Not enough stock for ${asked.join(', ')}: the shop was asked about a substitute.` : ''))
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const input = (k, extra = {}) => (a) => <input {...a} value={f[k]} onChange={set(k)} {...extra} />
  return (
    <form className="pform2" onSubmit={save} noValidate aria-label={isNew ? 'Add product' : `Edit ${start.name}`}>
      <h3 className="full">{isNew ? 'Add a product' : `Edit ${start.name}`}</h3>
      <Field label="SKU" error={errs.sku} hint={isNew ? 'Your product code. It cannot change later.' : 'Fixed for an existing product.'}>
        {input('sku', { disabled: !isNew, placeholder: 'LB125', maxLength: 30, autoFocus: isNew })}</Field>
      <Field label="Name, with pack size" className="wide" error={errs.name} hint="As on your price list, e.g. Lifebuoy 125 g">
        {input('name', { placeholder: 'Lifebuoy 125 g', maxLength: 80, autoFocus: !isNew })}</Field>
      <Field label="Category" hint="Substitutes come from the same category">{input('category', { placeholder: 'soap', maxLength: 30 })}</Field>
      <Field label="Brand" hint="Blank: the first word of the name">{input('brand', { placeholder: 'lifebuoy', maxLength: 40 })}</Field>
      <Field label="Units per carton" error={errs.per_carton} hint="For orders in cartons or peti">{input('per_carton', { inputMode: 'numeric' })}</Field>
      <Field label="Pack size order" error={errs.pack_rank} hint="1 = smallest pack of this brand">{input('pack_rank', { inputMode: 'numeric' })}</Field>
      <Field label="Price per unit (₹)" error={errs.price}>{input('price', { inputMode: 'decimal', placeholder: '30' })}</Field>
      <Field label="Stock (units)" error={errs.stock}>{input('stock', { inputMode: 'numeric', placeholder: '4000' })}</Field>
      <Field label="Words shops say" className="full" error={errs.aliases} hint="Separate with |, e.g. laal sabun | lal sabun. The brand always matches.">
        {input('aliases', { placeholder: 'laal sabun | lal sabun', maxLength: 600 })}</Field>
      <Field label="Description (optional)" className="full" hint="For your team; not shown to shops">
        {(a) => <textarea {...a} value={f.description} onChange={set('description')} maxLength={300} rows={2} />}</Field>
      <div className="full"><Notice err={err} /></div>
      <div className="btns full"><button className="p" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Add product' : 'Save changes'}</button>
        <button type="button" onClick={onCancel} disabled={busy}>Cancel</button></div>
    </form>
  )
}
