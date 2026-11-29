import { ArrowDownUp, BookOpen, Package, Pencil, Plus, Trash2, Undo2, Upload, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api, rupee } from '../../api.js'
import { navigate } from '../../route.js'
import { Panel, Segmented } from '../../ui.jsx'
import { ConfirmDialog, Notice, Title } from './common.jsx'
import ImportFlow from './ImportFlow.jsx'
import ProductForm, { EMPTY, toForm } from './ProductForm.jsx'
import { AiNote, WordsEditor, WordsTable } from './Words.jsx'

const VIEWS = [['list', 'Product list'], ['words', 'Words shops say'], ['import', 'Import file']]
const SORTS = [['name', 'Name A–Z'], ['price-asc', 'Price: low to high'], ['price-desc', 'Price: high to low'],
  ['stock-asc', 'Stock: low to high'], ['stock-desc', 'Stock: high to low']]
const PAGE = 25

function sorter(key) {
  const [f, dir] = key.split('-')
  if (f === 'name') return (a, b) => a.name.localeCompare(b.name)
  return (a, b) => (dir === 'desc' ? b[f] - a[f] : a[f] - b[f]) || a.name.localeCompare(b.name)
}

// Remove with the facts first: how many orders mention it, and whether any open order still needs it.
function RemoveDialog({ p, onDone, onCancel }) {
  const [u, setU] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { api.productUsage(p.sku).then(setU).catch((e) => setErr(e.message)) }, [p.sku])
  const go = async () => {
    setBusy(true); setErr('')
    try { await api.removeProduct(p.sku); onDone(`Removed ${p.name}. Past orders keep it; restore it any time from Removed products.`) }
    catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <ConfirmDialog title={`Remove ${p.name}?`} danger confirmLabel="Remove from ordering" busy={busy} error={err} onConfirm={go} onCancel={onCancel}
      confirmDisabled={!u || u.open_orders > 0}>
      {!u && !err && <p className="sub">Checking orders…</p>}
      {u && <>
        <p>Shops won't be able to order it. {u.orders === 0 ? 'No order has used it yet.'
          : `${u.orders} past order${u.orders > 1 ? 's' : ''} mention it and keep it in their history.`}</p>
        {u.open_orders > 0 ? <p className="notice n-bad">{u.open_orders} open order{u.open_orders > 1 ? 's' : ''} (not billed yet) still include it.
          Bill, reject or change {u.open_orders > 1 ? 'them' : 'it'} first, then remove the product.</p>
          : <p className="sub">You can restore it later from Removed products.</p>}
      </>}
    </ConfirmDialog>
  )
}

export default function Products({ products, reloadProducts, view: v0 }) {
  const view = VIEWS.some(([k]) => k === v0) ? v0 : 'list'
  const [vocab, setVocab] = useState([])
  const [q, setQ] = useState('')
  const [sort, setSort] = useState('name')
  const [n, setN] = useState(PAGE)
  const [removed, setRemoved] = useState(false)
  const [form, setForm] = useState(null)   // { start, isNew }
  const [words, setWords] = useState(null) // sku whose words are open
  const [confirm, setConfirm] = useState(null)
  const [ok, setOk] = useState('')
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)
  const loadVocab = () => api.vocabulary().then(setVocab).catch((e) => setErr(e.message))
  useEffect(() => { Promise.all([reloadProducts(), loadVocab()]).catch((e) => setErr(e.message)).finally(() => setLoading(false)) }, [])
  const refresh = () => Promise.all([reloadProducts(), loadVocab()])
  const flash = (m) => { setErr(''); setOk(m) }

  const all = Object.values(products)
  const active = all.filter((p) => p.active !== false)
  const gone = all.filter((p) => p.active === false)
  const learnedBy = useMemo(() => Object.fromEntries(vocab.map((x) => [x.sku, x.learned.map((l) => l.phrase)])), [vocab])
  const list = (removed ? gone : active)
    .filter((p) => !q || [p.sku, p.name, p.cat, ...(p.aliases || []), ...(learnedBy[p.sku] || [])].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
    .sort(sorter(sort))
  const setView = (k) => { setOk(''); setErr(''); if (k === 'words') loadVocab(); navigate('setup', { tab: 'products', view: k === 'list' ? undefined : k }, { replace: true }) }
  const openWords = (sku) => { setForm(null); setWords(sku); if (view !== 'list') setView('list'); const p = products[sku]; if (p) setQ(p.sku) }
  const restore = async (p) => {
    setErr(''); setOk('')
    try { await api.restoreProduct(p.sku); await refresh(); flash(`${p.name} is back. Shops can order it again.`) } catch (x) { setErr(x.message) }
  }
  const entry = words && vocab.find((x) => x.sku === words)

  return (
    <Panel title={<Title Icon={Package}>Products</Title>}
      sub={<>What shops can order, at what price, and the <b>words shops say</b> for each product. Changes reach new orders straight away.</>}>
      <Segmented className="pills" label="Products view" value={view} onChange={setView}
        options={VIEWS.map(([k, l]) => [k, <>{k === 'words' ? <BookOpen className="icon sm" aria-hidden="true" /> : k === 'import' ? <Upload className="icon sm" aria-hidden="true" /> : null}{l}</>])} />
      <Notice ok={ok} err={err} onClose={() => { setOk(''); setErr('') }} />

      {view === 'import' && <ImportFlow onImported={refresh} />}
      {view === 'words' && <WordsTable vocab={vocab} onEdit={openWords} />}
      {view === 'list' && <>
        <div className="filters">
          <button type="button" className="p" onClick={() => { setOk(''); setWords(null); setForm({ start: EMPTY, isNew: true }) }}>
            <Plus className="icon sm" aria-hidden="true" />Add product</button>
          <input className="grow" value={q} onChange={(e) => { setQ(e.target.value); setN(PAGE) }} placeholder="Search SKU, name or a word shops say" aria-label="Search products" />
          <label className="sortby"><ArrowDownUp className="icon sm" aria-hidden="true" /><span className="sr">Sort by</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort products">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        </div>
        <p className="sub">{removed ? `${gone.length} removed products` : `${active.length} products`}
          {gone.length > 0 && <> · <button type="button" className="link" onClick={() => { setRemoved(!removed); setN(PAGE) }}>
            {removed ? 'Show active products' : `Removed products (${gone.length})`}</button></>}</p>
        {form && <ProductForm key={form.start.sku || 'new'} {...form} products={products}
          onSaved={async (m) => { setForm(null); await refresh(); flash(m) }} onCancel={() => setForm(null)} />}
        {entry && <div className="words-box">
          <div className="panel-head"><h3>Words for {entry.name} <small>{entry.sku}</small></h3>
            <button type="button" className="icon-btn" aria-label="Close words" onClick={() => setWords(null)}><X className="icon sm" /></button></div>
          <WordsEditor entry={entry} onChanged={refresh} /><AiNote /></div>}
        {loading && all.length === 0 ? <p className="sub">Loading products…</p> : <>
          <div className="scroll"><table className="t prod-t"><thead><tr><th>SKU</th><th>Product</th><th>Shops say</th><th className="n">Price</th><th className="n">Stock</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>{list.slice(0, n).map((p) => {
              const learned = (learnedBy[p.sku] || []).length
              return <tr key={p.sku} className={removed ? 'off' : ''}><td><small>{p.sku}</small></td>
                <td><b>{p.name}</b><br /><small>{p.cat} · {p.per_carton} per carton{p.description ? ' · ' + p.description : ''}</small></td>
                <td><small>{p.aliases.join(', ')}</small>{learned > 0 && <> <span className="chip gold">+{learned} learned</span></>}</td>
                <td className="n money">{rupee(p.price)}</td><td className={'n' + (p.stock <= 0 ? ' bad' : '')}>{p.stock.toLocaleString('en-IN')}</td>
                <td className="row-acts">{removed
                  ? <button type="button" className="small" onClick={() => restore(p)}><Undo2 className="icon sm" aria-hidden="true" />Restore</button>
                  : <>
                    <button type="button" className="small ghost" onClick={() => { setOk(''); setForm(null); setWords(p.sku); loadVocab() }} aria-label={`Words for ${p.name}`}>
                      <BookOpen className="icon sm" aria-hidden="true" />Words</button>
                    <button type="button" className="icon-btn" aria-label={`Edit ${p.name}`} title="Edit"
                      onClick={() => { setOk(''); setWords(null); setForm({ isNew: false, start: toForm(p) }) }}><Pencil className="icon sm" /></button>
                    <button type="button" className="icon-btn danger" aria-label={`Remove ${p.name}`} title="Remove" onClick={() => setConfirm(p)}><Trash2 className="icon sm" /></button></>}
                </td></tr>
            })}
            {list.length === 0 && <tr><td colSpan={6} className="empty">{q ? `No product matches "${q}".` : removed ? 'No removed products.' : 'No products yet. Add one or import a file.'}</td></tr>}</tbody></table></div>
          <div className="btns">
            {list.length > n && <><button type="button" className="small" onClick={() => setN(n + PAGE)}>Show {Math.min(PAGE, list.length - n)} more</button>
              <button type="button" className="small ghost" onClick={() => setN(list.length)}>Show all {list.length}</button></>}
            {list.length > 0 && <span className="sub">Showing {Math.min(n, list.length)} of {list.length}</span>}
          </div>
        </>}
      </>}
      {confirm && <RemoveDialog p={confirm} onCancel={() => setConfirm(null)} onDone={async (m) => { setConfirm(null); await refresh(); flash(m) }} />}
    </Panel>
  )
}
