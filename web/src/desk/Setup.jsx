import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { Panel } from '../ui.jsx'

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
  const list = Object.values(products).filter((p) => !q || (p.name + ' ' + p.sku + ' ' + p.aliases.join(' ')).toLowerCase().includes(q.toLowerCase()))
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
        <tbody>{list.slice(0, 40).map((p) => <tr key={p.sku}><td><small>{p.sku}</small></td><td>{p.name}</td>
          <td><small>{p.aliases.join(', ')}</small></td><td className="n">₹{p.price}</td><td className="n">{p.stock}</td></tr>)}</tbody></table></div>
      {list.length > 40 && <p className="sub">Showing 40 of {list.length}. Search to find others.</p>}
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

export default function Setup(props) {
  return <><Catalogue {...props} /><Payments {...props} /><SystemStatus status={props.status} /></>
}
