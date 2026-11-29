import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { Panel, Segmented } from '../ui.jsx'

function Catalogue({ products, reloadProducts }) {
  const [res, setRes] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const upload = async (file) => {
    if (!file) return
    setErr(''); setRes(null); setBusy(true)
    try { setRes(await api.importProducts(file)); await reloadProducts() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const [all, setAll] = useState(false)
  const list = Object.values(products).filter((p) => !q || (p.name + ' ' + p.sku + ' ' + p.aliases.join(' ')).toLowerCase().includes(q.toLowerCase()))
  const limit = q || all ? 40 : 8  // a short preview keeps payments and staff in view
  return (
    <Panel title="Your product list" sub={<>Upload your own products from Excel or CSV. New SKUs are added and existing ones updated (price, stock, names); nothing is deleted.
      Put the names retailers really say in <b>aliases</b>, separated by "|", for example <i>laal sabun|lal sabun</i>.</>}>
      <div className="upload">
        <label className="button p">{busy ? 'Importing…' : 'Upload CSV or Excel'}
          <input type="file" accept=".csv,.xlsx" hidden disabled={busy} onChange={(e) => { upload(e.target.files[0]); e.target.value = '' }} /></label>
        <a className="button" href="/api/products/template.csv" download>Download template</a>
        <span className="sub">{Object.keys(products).length} products</span>
      </div>
      {err && <p className="bad" role="alert">{err}</p>}
      {res && <div className="keynote">Added <b>{res.added}</b>, updated <b>{res.updated}</b>
        {res.skipped_count > 0 && <>, skipped <b>{res.skipped_count}</b>:
          <ul className="al">{res.skipped.map((x) => <li key={x.row}>Row {x.row}: {x.reason}</li>)}</ul></>}</div>}
      <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products or spoken names" aria-label="Search products" />
      <div className="scroll"><table className="t"><thead><tr><th>SKU</th><th>Product</th><th>Names retailers say</th><th>Price</th><th>Stock</th></tr></thead>
        <tbody>{list.slice(0, limit).map((p) => <tr key={p.sku}><td><small>{p.sku}</small></td><td>{p.name}</td>
          <td><small>{p.aliases.join(', ')}</small></td><td className="n">₹{p.price}</td><td className="n">{p.stock}</td></tr>)}</tbody></table></div>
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
    <tr><td>{d.name}</td><td className="n"><b>{rupee(d.outstanding)}</b></td><td className="n">{rupee(d.open)}</td><td className="n">{rupee(d.limit)}</td>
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
    <Panel title="Collect dues by UPI" sub="When a retailer asks for their balance, the reply includes a UPI pay button and QR code for this UPI ID. It's free: any UPI app opens it.">
      <form className="upload" onSubmit={saveUpi}>
        <input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="yourname@okaxis" aria-label="UPI ID" />
        <button className="p" type="submit">Save UPI ID</button>
        {upi.endsWith('@demo') && <small><span className="chip warn">Test mode</span> Sample ID: it cannot receive money. Put your real UPI ID here for a pilot.</small>}
      </form>
      {msg && <p className="sub" role="status">{msg}</p>}
      <h3>Record a payment</h3>
      <p className="sub">Received money by UPI, cash or cheque? Record it: the dues go down and the retailer gets a receipt in their language.</p>
      <div className="scroll"><table className="t"><thead><tr><th>Retailer</th><th>Dues</th><th>Unbilled orders</th><th>Credit limit</th><th>Payment received</th></tr></thead>
        <tbody>{dues.map((d) => <PaymentRow key={d.id} d={d} onPaid={onPaid} />)}</tbody></table></div>
    </Panel>
  )
}

// Technical status for the team running the system; kept off the business screens.
function SystemStatus({ status }) {
  const p = status?.providers
  if (!p) return null
  const row = (label, v) => <div key={label}><small>{label}</small><b>{v}</b></div>
  return (
    <Panel title="System status" sub="Which service handles each step. When an AI service is not set up or not reachable, the built-in rules and the browser take over, so ordering keeps working.">
      <div className="sysstat">{[row('Order understanding', p.interpretation), row('Translation', p.translation),
        row('Speech to text', p.speech_to_text), row('Voice replies', p.voice)]}</div>
      {status.message && <p className="sub">{status.message}</p>}
    </Panel>
  )
}

const ROLE_HELP = {
  staff: 'Orders, product matches, calls, reminders',
  manager: 'Everything staff can do, plus credit overrides, rejecting, billing and payments',
  owner: 'Everything, plus settings, the product list and staff accounts',
}
const RANK = { owner: 0, manager: 1, staff: 2 }
const POLICIES = [['auto', 'Auto-ready routine orders'], ['review', 'Review every order']]

// How orders are handled, and the demo reset (owner only).
function OrderRules({ status, refreshStatus }) {
  const reset = async () => { if (confirm('Reset all demo data?')) { await api.demoReset(); location.reload() } }
  return (
    <Panel title="Order rules" sub="Routine orders that match the catalogue, stock and credit can go straight to billing, or every order can wait for staff review.">
      <div className="toggle">Approval policy:
        <Segmented className="inline" options={POLICIES} value={status?.distributor?.policy} label="Approval policy"
          onChange={async (v) => { await api.setPolicy(v); refreshStatus() }} />
        {status?.demo_mode && <button className="ghost" onClick={reset}>Reset demo data</button>}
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
    <Panel title="Staff accounts" sub="Each person signs in with their own account, so the audit trail shows who approved, billed or rejected. Managers approve credit overrides; only owners change settings.">
      <table className="t staff-t"><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Can do</th><th /></tr></thead>
        <tbody>{[...list].sort((a, b) => RANK[a.role] - RANK[b.role] || a.name.localeCompare(b.name)).map((u) => (
          <tr key={u.username} className={u.active ? '' : 'off'}>
            <td>{u.name}{u.demo && <> <span className="chip mute">sample</span></>}</td><td>{u.username}</td><td>{u.role}</td>
            <td><small>{ROLE_HELP[u.role]}</small></td>
            <td>{u.username !== me?.username && <button className="small" onClick={() => toggle(u)}>{u.active ? 'Turn off' : 'Turn on'}</button>}</td>
          </tr>))}
        </tbody></table>
      <form className="staff-add" onSubmit={add}>
        <input aria-label="Name" placeholder="Name" value={f.name} onChange={set('name')} required maxLength={60} />
        <input aria-label="Username" placeholder="Username" value={f.username} onChange={set('username')} required pattern="[a-zA-Z][a-zA-Z0-9._-]{2,31}" />
        <select aria-label="Role" value={f.role} onChange={set('role')}><option value="staff">Staff</option><option value="manager">Manager</option><option value="owner">Owner</option></select>
        <input aria-label="Password" type="password" placeholder="Password (8+ characters)" value={f.password} onChange={set('password')} required minLength={8} autoComplete="new-password" />
        <button className="p">Add staff</button>
      </form>
      {msg && <p className="sub" role="status">{msg}</p>}
    </Panel>
  )
}

export default function Setup(props) {
  const owner = props.me?.role === 'owner'
  return <>
    {owner ? <><OrderRules {...props} /><Catalogue {...props} /><Payments {...props} /><Staff me={props.me} /></>
      : <p className="keynote">Settings, the product list and staff accounts are managed by the owner. You are signed in as {props.me?.name} ({props.me?.role}).</p>}
    <SystemStatus status={props.status} />
  </>
}
