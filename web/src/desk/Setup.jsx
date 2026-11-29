import { Activity, Download, Pencil, Plus, Trash2, Undo2, IndianRupee, Package, RotateCcw, SlidersHorizontal, Upload, UserPlus, Users, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { ROLE_LABEL } from '../roles.js'
import { navigate } from '../route.js'
import { Panel, Segmented } from '../ui.jsx'
import './ops.css'

// Section heading: icon + short title.
const Title = ({ Icon, children }) => <span className="ttl"><Icon className="icon" aria-hidden="true" />{children}</span>

const EMPTY = { sku: '', name: '', price: '', stock: '', aliases: '' }

// Add or edit one product. SKU is fixed once a product exists.
function ProductForm({ start, isNew, onSaved, onCancel }) {
  const [f, setF] = useState(start)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async (e) => {
    e.preventDefault(); setErr('')
    if (!f.sku.trim()) return setErr('SKU is required, e.g. LB125.')
    if (!f.name.trim()) return setErr('Name is required.')
    if (f.price === '' || isNaN(Number(f.price)) || Number(f.price) < 0) return setErr('Price must be a number, 0 or more.')
    if (f.stock === '' || !Number.isInteger(Number(f.stock)) || Number(f.stock) < 0) return setErr('Stock must be a whole number, 0 or more.')
    setBusy(true)
    try {
      await api.saveProduct(f.sku.trim(), { name: f.name.trim(), price: Number(f.price), stock: Number(f.stock), aliases: f.aliases })
      onSaved(isNew ? `Added ${f.name.trim()}.` : `Saved ${f.name.trim()}.`)
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <form className="pform" onSubmit={save} aria-label={isNew ? 'Add product' : 'Edit product'}>
      <label>SKU<input value={f.sku} onChange={set('sku')} disabled={!isNew} placeholder="LB125" maxLength={30} /></label>
      <label className="wide">Name<input value={f.name} onChange={set('name')} placeholder="Lifebuoy 125 g" maxLength={80} /></label>
      <label>Price (₹)<input inputMode="decimal" value={f.price} onChange={set('price')} placeholder="30" /></label>
      <label>Stock<input inputMode="numeric" value={f.stock} onChange={set('stock')} placeholder="4000" /></label>
      <label className="full">Words shops say <small>(separate with |)</small><input value={f.aliases} onChange={set('aliases')} placeholder="laal sabun|lal sabun" maxLength={600} /></label>
      {err && <p className="bad full" role="alert">{err}</p>}
      <div className="btns full"><button className="p" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Add product' : 'Save changes'}</button>
        <button type="button" onClick={onCancel}>Cancel</button></div>
    </form>
  )
}

function Catalogue({ products, reloadProducts }) {
  const [res, setRes] = useState(null)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [form, setForm] = useState(null)  // { start, isNew }
  const [removed, setRemoved] = useState(false)
  const upload = async (file) => {
    if (!file) return
    if (!/\.(csv|xlsx)$/i.test(file.name)) { setErr('Please choose a .csv or .xlsx file.'); return }
    setErr(''); setOk(''); setRes(null); setBusy(true)
    try { setRes(await api.importProducts(file)); await reloadProducts() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const run = async (fn, msg) => { setErr(''); setOk(''); try { await fn(); await reloadProducts(); setOk(msg) } catch (e) { setErr(e.message) } }
  const saved = async (msg) => { setForm(null); await reloadProducts(); setOk(msg) }
  const [all, setAll] = useState(false)
  const active = Object.values(products).filter((p) => p.active !== false)
  const gone = Object.values(products).filter((p) => p.active === false)
  const list = (removed ? gone : active).filter((p) => !q || (p.name + ' ' + p.sku + ' ' + p.aliases.join(' ')).toLowerCase().includes(q.toLowerCase()))
  const limit = q || all ? 40 : 8
  return (
    <Panel title={<Title Icon={Package}>Products</Title>} sub={<>Add one by one, or upload Excel/CSV. <b>Words shops say</b> help the AI match (laal sabun|lal sabun).</>}>
      <div className="upload">
        <button className="p" onClick={() => { setOk(''); setForm({ start: EMPTY, isNew: true }) }}><Plus className="icon sm" aria-hidden="true" />Add product</button>
        <label className="button"><Upload className="icon sm" aria-hidden="true" />{busy ? 'Importing…' : 'Upload CSV / Excel'}
          <input type="file" accept=".csv,.xlsx" hidden disabled={busy} onChange={(e) => { upload(e.target.files[0]); e.target.value = '' }} /></label>
        <a className="button" href="/api/products/template.csv" download><Download className="icon sm" aria-hidden="true" />Template</a>
        <span className="sub">{active.length} products{gone.length > 0 && <> · <button className="link small" onClick={() => setRemoved(!removed)}>{removed ? 'Show active' : `${gone.length} removed`}</button></>}</span>
      </div>
      {form && <ProductForm key={form.start.sku || 'new'} {...form} onSaved={saved} onCancel={() => setForm(null)} />}
      {err && <p className="bad" role="alert">{err}</p>}
      {ok && <p className="good" role="status">{ok}</p>}
      {res && <div className="keynote">Added <b>{res.added}</b>, updated <b>{res.updated}</b>
        {res.skipped_count > 0 && <>, skipped <b>{res.skipped_count}</b>:
          <ul className="al">{res.skipped.map((x) => <li key={x.row}>Row {x.row}: {x.reason}</li>)}</ul></>}</div>}
      <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products or words" aria-label="Search products" />
      <div className="scroll"><table className="t"><thead><tr><th>SKU</th><th>Product</th><th>Shops say</th><th className="n">Price</th><th className="n">Stock</th><th /></tr></thead>
        <tbody>{list.slice(0, limit).map((p) => <tr key={p.sku}><td><small>{p.sku}</small></td><td>{p.name}</td>
          <td><small>{p.aliases.join(', ')}</small></td><td className="n money">₹{p.price}</td><td className="n money">{p.stock}</td>
          <td className="row-acts">{removed
            ? <button className="small" onClick={() => run(() => api.restoreProduct(p.sku), `${p.name} is back in the catalogue.`)}><Undo2 className="icon sm" aria-hidden="true" />Restore</button>
            : <><button className="icon-btn" aria-label={`Edit ${p.name}`} title="Edit" onClick={() => { setOk(''); setForm({ isNew: false, start: { sku: p.sku, name: p.name, price: String(p.price), stock: String(p.stock), aliases: p.aliases.join('|') } }) }}><Pencil className="icon sm" /></button>
              <button className="icon-btn danger" aria-label={`Remove ${p.name}`} title="Remove"
                onClick={() => window.confirm(`Remove ${p.name}? Shops can no longer order it. Past orders keep it, and you can restore it.`) && run(() => api.removeProduct(p.sku), `Removed ${p.name}.`)}><Trash2 className="icon sm" /></button></>}
          </td></tr>)}
          {list.length === 0 && <tr><td colSpan={6} className="sub">{removed ? 'No removed products.' : 'No products match.'}</td></tr>}</tbody></table></div>
      {list.length > limit && (limit === 8
        ? <button className="small" onClick={() => setAll(true)}>Show all {list.length} products</button>
        : <p className="sub">Showing 40 of {list.length}. Search to find others.</p>)}
      {all && !q && <button className="small" onClick={() => setAll(false)}>Show fewer</button>}
    </Panel>
  )
}

function PaymentRow({ d, onPaid }) {
  const [amt, setAmt] = useState('')
  const pay = async (e) => { e.preventDefault(); await onPaid(d, Number(amt)); setAmt('') }
  return (
    <tr><td>{d.name}</td><td className="n money"><b>{rupee(d.outstanding)}</b></td><td className="n money">{rupee(d.open)}</td><td className="n money">{rupee(d.limit)}</td>
      <td><form className="paid" onSubmit={pay}>
        <input type="number" min="1" step="1" value={amt} onChange={(e) => setAmt(e.target.value)} placeholder="₹" aria-label={`Amount from ${d.name}`} />
        <button className="small" disabled={!(Number(amt) > 0)}>Record</button></form></td></tr>
  )
}

function Payments({ status, refreshStatus }) {
  const [upi, setUpi] = useState(status?.distributor?.upi_id || '')
  const [dues, setDues] = useState([])
  const [msg, setMsg] = useState('')
  const flash = (t) => { setMsg(t); setTimeout(() => setMsg(''), 4000) }
  const loadDues = () => api.dues().then(setDues)
  useEffect(() => { loadDues() }, [])
  const saveUpi = async (e) => { e.preventDefault(); try { await api.setUpi(upi.trim()); refreshStatus(); flash('UPI ID saved.') } catch (x) { flash(x.message) } }
  const onPaid = async (d, amount) => {
    try { await api.recordPayment(d.id, amount); loadDues(); flash(`Payment recorded for ${d.name}.`) } catch (x) { flash(x.message) }
  }
  return (
    <><Panel title={<Title Icon={IndianRupee}>UPI</Title>} sub="Shown to shops with their balance as a pay button and QR code.">
      <form className="upload" onSubmit={saveUpi}>
        <input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="yourname@okaxis" aria-label="UPI ID" />
        <button className="p" type="submit">Save UPI ID</button>
        {upi.endsWith('@demo') && <small className="quiet">Demo UPI: can't receive money</small>}
      </form>
      {msg && <p className="sub" role="status">{msg}</p>}
    </Panel>
    <Panel title={<Title Icon={Wallet}>Payments</Title>} sub="Record money received; the shop gets a receipt.">
      <div className="scroll"><table className="t"><thead><tr><th>Shop</th><th className="n">Dues</th><th className="n">Unbilled</th><th className="n">Limit</th><th>Received</th></tr></thead>
        <tbody>{dues.map((d) => <PaymentRow key={d.id} d={d} onPaid={onPaid} />)}</tbody></table></div>
    </Panel></>
  )
}

// Technical status for the team running the system; kept off the business screens.
function SystemStatus({ status }) {
  const p = status?.providers
  if (!p) return null
  const row = (label, v) => <div key={label}><small>{label}</small><b>{v}</b></div>
  return (
    <Panel title={<Title Icon={Activity}>System status</Title>} sub="If a service is down, the built-in rules take over.">
      <div className="sysstat">{[row('Order understanding', p.interpretation), row('Translation', p.translation),
        row('Speech to text', p.speech_to_text), row('Voice replies', p.voice)]}</div>
      {status.message && <p className="sub">{status.message}</p>}
    </Panel>
  )
}

const ROLE_HELP = {
  sales: 'Own shops, reminders',
  staff: 'Orders, matches, calls',
  manager: '+ Overrides, billing, payments',
  owner: '+ Settings, products, staff',
}
const RANK = { owner: 0, manager: 1, staff: 2, sales: 3 }
const POLICIES = [['auto', 'Auto-ready routine orders'], ['review', 'Review every order']]

// How orders are handled, and the demo reset (owner only).
function OrderRules({ status, refreshStatus }) {
  const reset = async () => { if (confirm('Reset all demo data?')) { await api.demoReset(); location.reload() } }
  return (
    <Panel title={<Title Icon={SlidersHorizontal}>Order rules</Title>} sub="Clean orders go straight to billing, or all wait for review.">
      <div className="toggle">
        <Segmented className="inline" options={POLICIES} value={status?.distributor?.policy} label="Approval policy"
          onChange={async (v) => { await api.setPolicy(v); refreshStatus() }} />
        {status?.demo_mode && <button className="ghost" onClick={reset}><RotateCcw className="icon sm" aria-hidden="true" />Reset demo data</button>}
      </div>
    </Panel>
  )
}

// Named staff accounts (owner only). Passwords are stored only as salted hashes on the server.
function Staff({ me }) {
  const [list, setList] = useState([])
  const [f, setF] = useState({ username: '', name: '', role: 'staff', password: '' })
  const [msg, setMsg] = useState('')
  const load = () => api.staff().then(setList).catch(() => {})
  useEffect(() => { load() }, [])
  const add = async (e) => {
    e.preventDefault(); setMsg('')
    try { await api.addStaff(f); setF({ username: '', name: '', role: 'staff', password: '' }); setMsg('Added.'); load() } catch (x) { setMsg(x.message) }
  }
  const toggle = async (u) => { try { await api.setStaffActive(u.username, !u.active); load() } catch (x) { setMsg(x.message) } }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  return (
    <Panel title={<Title Icon={Users}>Staff</Title>} sub="Own sign-in for each person; the audit trail names who did what.">
      <table className="t staff-t"><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Can do</th><th /></tr></thead>
        <tbody>{[...list].sort((a, b) => RANK[a.role] - RANK[b.role] || a.name.localeCompare(b.name)).map((u) => (
          <tr key={u.username} className={u.active ? '' : 'off'}>
            <td>{u.name}{u.demo && <> <span className="chip mute">sample</span></>}</td><td>{u.username}</td><td><span className={'role r-' + u.role}>{ROLE_LABEL[u.role] || u.role}</span></td>
            <td><small>{ROLE_HELP[u.role]}</small></td>
            <td>{u.username !== me?.username && <button className="small" onClick={() => toggle(u)}>{u.active ? 'Turn off' : 'Turn on'}</button>}</td>
          </tr>))}
        </tbody></table>
      <form className="staff-add" onSubmit={add}>
        <input aria-label="Name" placeholder="Name" value={f.name} onChange={set('name')} required maxLength={60} />
        <input aria-label="Username" placeholder="Username" value={f.username} onChange={set('username')} required pattern="[a-zA-Z][a-zA-Z0-9._-]{2,31}" />
        <select aria-label="Role" value={f.role} onChange={set('role')}><option value="sales">Sales</option><option value="staff">Order desk</option><option value="manager">Manager</option><option value="owner">Owner</option></select>
        <input aria-label="Password" type="password" placeholder="Password (8+ characters)" value={f.password} onChange={set('password')} required minLength={8} autoComplete="new-password" />
        <button className="p"><UserPlus className="icon sm" aria-hidden="true" />Add</button>
      </form>
      {msg && <p className="sub" role="status">{msg}</p>}
    </Panel>
  )
}

const SECTIONS = [['rules', 'Order rules'], ['products', 'Products'], ['payments', 'Payments'], ['staff', 'Staff'], ['system', 'System']]

// One section at a time, picked from tabs, instead of one long page.
export default function Setup(props) {
  const owner = props.me?.role === 'owner'
  const tab = SECTIONS.some(([k]) => k === props.tab) ? props.tab : 'rules'
  const setTab = (k) => navigate('setup', { tab: k }, { replace: true })
  if (!owner) return <><p className="keynote">Settings are managed by the owner.</p><SystemStatus status={props.status} /></>
  return <div className="setup">
    <Segmented options={SECTIONS} value={tab} onChange={setTab} label="Setup section" className="views setup-tabs" />
    {tab === 'rules' && <OrderRules {...props} />}
    {tab === 'products' && <Catalogue {...props} />}
    {tab === 'payments' && <Payments {...props} />}
    {tab === 'staff' && <Staff me={props.me} />}
    {tab === 'system' && <SystemStatus status={props.status} />}
  </div>
}
