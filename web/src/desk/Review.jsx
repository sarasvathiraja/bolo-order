import { AlertTriangle, CheckCircle2, Download, MessageCircle, Phone, Receipt, ShieldAlert, ShieldCheck, Sparkles, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { permsOf } from '../roles.js'
import { Panel, day, openWhatsApp } from '../ui.jsx'
import { OrderState } from './OrderList.jsx'
import OutOfStock from './OutOfStock.jsx'
import ProductPicker from './ProductPicker.jsx'
import './ops.css'

const conf = (x) => (x == null ? '–' : x.toFixed(2))

function download(name, text) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click()
}

function LineRow({ o, l, i, products, showAi, review, pick, setPick, act, canSub, canMatch }) {
  const needs = review && !l.ok && !l.approved && !l.removed
  const chosen = pick || l.sku || (l.candidates || [])[0] || (l.suggest || [])[0]
  return (
    <tr className={(l.removed ? 'removed' : '') + (needs ? ' needs' : '')}>
      <td>"{l.phrase}"<br /><small>{(l.qty ?? '?') + ' ' + l.unit}</small></td>
      {showAi && <td>{l.ai ? <>{(l.ai.cands || []).join(', ') || 'none'}<br /><small>product {conf(l.ai.cp)} · pack {conf(l.ai.ck)}</small></> : <small>{l.eng}</small>}</td>}
      <td><small>{l.cat_chk}</small></td>
      <td>{l.sku ? products[l.sku]?.name : '—'} {l.free && <span className="chip ok">free</span>}<br />
        <small>{l.src}{l.learned ? ' · learned' : ''}</small>
        {l.substituted_from && <><br /><small>replaced {products[l.substituted_from]?.name}</small></>}
        {l.removed && <><br /><small className="bad">removed by retailer</small></>}</td>
      <td>
        {needs && !canMatch ? <span className="chip gold">needs a match</span> : needs ? <>
          <ProductPicker line={l} products={products} value={pick || l.sku} onChange={setPick} />
          <button className="small p" disabled={!chosen} onClick={() => act(() => api.approveLine(o.id, i, chosen))}>
            {chosen ? `Use ${products[chosen]?.name}` : 'Choose a product'}</button>
        </> : l.ok || l.approved ? <CheckCircle2 className="icon sm okc" aria-label="Matched" /> : ''}
        {canSub && l.sku && !l.removed && !l.free &&
          <details className="more"><summary aria-label="More actions">⋯</summary><OutOfStock order={o} line={i} act={act} /></details>}
      </td>
    </tr>
  )
}

// The answer first: what's wrong, the numbers behind it, and who can act.
function decide({ o, open, credit, products }) {
  if (o.status === 'Ready for billing') {
    return { tone: 'ok', Icon: CheckCircle2, title: 'Ready for billing', note: o.over_credit ? 'Approved as a credit override' : null }
  }
  if (o.status === 'Exported to billing') return { tone: 'info', Icon: Receipt, title: 'Billed', note: 'Dues and stock updated' }
  if (o.status === 'Waiting for retailer' || o.pending_sub) {
    const ps = o.pending_sub
    return { tone: 'info', Icon: MessageCircle, title: "Waiting for the retailer's reply",
      note: ps ? `${products[ps.from]?.name} out of stock; offered ${products[ps.to]?.name}` : null }
  }
  if (o.status !== 'Needs review') return { tone: 'mute', Icon: X, title: o.status }
  if (o.over_credit) {
    let stats = null
    if (credit) {
      const avail = Math.max(credit.limit - credit.outstanding - (credit.open - o.total), 0)
      stats = [['Order', rupee(o.total), ''], ['Available', rupee(avail), ''], ['Over by', rupee(o.total - avail), 'bad']]
    }
    return { tone: 'bad', Icon: ShieldAlert, title: 'Credit limit exceeded', stats, who: 'Manager or owner approves', overBy: stats?.[2][1] }
  }
  if (open.length) return { tone: 'gold', Icon: AlertTriangle, title: `${open.length} product${open.length > 1 ? 's' : ''} to match`, note: o.recheck_failed || null }
  return { tone: 'gold', Icon: AlertTriangle, title: o.reason || 'Needs review', note: o.recheck_failed || null }
}

// A credit override is a deliberate decision: confirm the amount and give a reason, recorded with your name.
function ConfirmOverride({ overBy, onConfirm, onCancel }) {
  const [reason, setReason] = useState('')
  return (
    <div className="confirm" role="group" aria-label="Confirm credit override">
      <p><ShieldCheck className="icon" aria-hidden="true" /> Approve <b className="money">{overBy || 'this amount'}</b> over the credit limit?</p>
      <label>Reason (optional)<input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Pays on time, festival stock" /></label>
      <div className="btns"><button className="btn-gold" onClick={() => onConfirm(reason.trim())}>Confirm override</button>
        <button onClick={onCancel}>Cancel</button></div>
    </div>
  )
}

// One order: the decision first, then the details and the audit trail.
export default function Review({ o, products, refresh, me }) {
  const [credit, setCredit] = useState(null)
  useEffect(() => {
    if (o.over_credit) api.dues().then((d) => setCredit(d.find((r) => r.id === o.retailer_id))).catch(() => {})
  }, [o.id, o.over_credit, o.retailer_id])
  const [pick, setPick] = useState({})
  const [err, setErr] = useState('')
  const [confirming, setConfirming] = useState(false)
  const act = async (fn) => { setErr(''); try { await fn(); setConfirming(false); await refresh() } catch (e) { setErr(e.message) } }
  const review = o.status === 'Needs review'
  const open = o.lines.map((l, i) => [l, i]).filter(([l]) => !l.ok && !l.approved && !l.removed)
  const choice = (l, i) => pick[i] || l.sku || (l.candidates || [])[0] || (l.suggest || [])[0]
  const allChosen = open.every(([l, i]) => choice(l, i))
  const ps = o.pending_sub
  const approveAll = () => act(async () => {
    for (const [l, i] of open) await api.approveLine(o.id, i, choice(l, i))
    await api.approve(o.id)
  })
  const perms = permsOf(me)
  const d = decide({ o, open, credit, products })
  // Show only what this person may do; the server checks the same rules.
  const canApprove = o.over_credit ? perms.override : perms.approve
  const canMatchAll = perms.match && canApprove && !o.over_credit
  const showAi = o.lines.some((x) => x.ai)
  return (
    <Panel title={`${o.id} · ${o.retailer_name}`} actions={<span className="ohead"><OrderState o={o} /><b className="money">{rupee(o.total)}</b>
      {o.delivery_date && <small>Delivery {day(o.delivery_date)}</small>}</span>}>
      <div className={'hero d-' + d.tone} role="region" aria-label="What needs to happen">
        <div className="hero-title"><d.Icon className="icon lg" aria-hidden="true" /><b>{d.title}</b>{d.who && <span className="approver">{d.who}</span>}</div>
        {d.stats && <div className="stats">{d.stats.map(([k, v, tone]) => <div key={k} className={'stat ' + tone}><small>{k}</small><b className="money">{v}</b></div>)}</div>}
        {d.note && <p className="note">{d.note}</p>}
        {review && o.over_credit && !perms.override && <p className="note"><ShieldAlert className="icon sm" aria-hidden="true" /> A manager must approve a credit override.</p>}
        {confirming ? <ConfirmOverride overBy={d.overBy} onCancel={() => setConfirming(false)}
          onConfirm={(reason) => act(() => api.approve(o.id, reason))} /> : (
          <div className="btns">
            {review && <>
              {open.length > 0 && allChosen && canMatchAll && <button className="p" onClick={approveAll}><Sparkles className="icon sm" aria-hidden="true" />Use suggestions and approve</button>}
              {canApprove && !open.length && (o.over_credit
                ? <button className="btn-gold" onClick={() => setConfirming(true)}><ShieldCheck className="icon sm" aria-hidden="true" />Approve credit override</button>
                : <button className="p" onClick={() => act(() => api.approve(o.id))}><CheckCircle2 className="icon sm" aria-hidden="true" />Approve order</button>)}
              {perms.reject && <button className="ghost-bad" onClick={() => act(() => api.reject(o.id))}><X className="icon sm" aria-hidden="true" />Reject</button>}</>}
            {ps && perms.call && <button onClick={() => act(() => api.callRetailer(o.id))}><Phone className="icon sm" aria-hidden="true" />Call retailer</button>}
            {o.status === 'Ready for billing' && perms.export &&
              <button className="p" onClick={() => act(async () => download(`${o.id}.csv`, await api.exportCsv(o.id)))}><Download className="icon sm" aria-hidden="true" />Export to billing</button>}
            <button className="wa" title="Opens your WhatsApp with the latest update in the retailer's language"
              onClick={() => openWhatsApp(() => api.whatsapp(o.retailer_id)).catch((e) => setErr(e.message))}><MessageCircle className="icon sm" aria-hidden="true" />WhatsApp update</button>
          </div>)}
        {err && <p className="bad" role="alert">{err}</p>}
      </div>
      <h3 className="evidence">Details</h3>
      <div className="scroll"><table className="t lines">
        <thead><tr><th>Said</th>{showAi && <th>AI read</th>}<th>Check</th><th>Product</th><th /></tr></thead>
        <tbody>{o.lines.map((l, i) => <LineRow key={i} {...{ o, l, i, products, review, act, showAi }}
          canSub={perms.match && (review || o.status === 'Ready for billing')} canMatch={perms.match} pick={pick[i]} setPick={(v) => setPick({ ...pick, [i]: v })} />)}</tbody>
      </table></div>
      <details className="audit"><summary>Audit trail ({o.audit.length}) · {o.engine}</summary>
        <ul className="al">{o.audit.map((a, i) => <li key={i}><small>{new Date(a.at).toLocaleTimeString()}</small> {a.event}{a.by && <b className="by"> · {a.by}</b>}</li>)}</ul>
        {o.raw_model_output && <pre>{JSON.stringify(o.raw_model_output, null, 1)}</pre>}</details>
    </Panel>
  )
}
