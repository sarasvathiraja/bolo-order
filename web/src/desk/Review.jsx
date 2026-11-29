import { AlertTriangle, CheckCircle2, Download, MessageCircle, Phone, Receipt, ShieldAlert, ShieldCheck, Sparkles, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { permsOf } from '../roles.js'
import { Panel, day, openWhatsApp } from '../ui.jsx'
import { OrderState } from './OrderList.jsx'
import OutOfStock from './OutOfStock.jsx'
import ProductPicker from './ProductPicker.jsx'
import './ops.css'

function download(name, text) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click()
}

// One plain word on how each line was matched, instead of engine codes.
function how(l) {
  const s = (l.src || '').toLowerCase()
  if (l.removed) return ['Removed by retailer', 'mute']
  if (l.free) return ['Free (scheme)', 'ok']
  if (s.includes('substitute')) return ['Substitute accepted', 'info']
  if (s.includes('operator')) return ['Fixed by desk', 'info']
  if (s.includes('clarified') || s.includes('confirmed')) return ['Retailer chose', 'info']
  if (s.includes('learned')) return ['Learned name', 'ok']
  if (s.includes('size')) return ['Size rule', 'ok']
  if (!l.ok && !l.approved) return ['Needs a match', 'gold']
  return ['Matched', 'ok']
}

function LineRow({ o, l, i, products, review, pick, setPick, act, canSub, canMatch }) {
  const needs = review && !l.ok && !l.approved && !l.removed
  const chosen = pick || l.sku || (l.candidates || [])[0] || (l.suggest || [])[0]
  const [tag, tone] = how(l)
  return (
    <tr className={(l.removed ? 'removed' : '') + (needs ? ' needs' : '')}>
      <td><b>{l.sku ? products[l.sku]?.name : `"${l.phrase}"`}</b>
        {l.substituted_from && <><br /><small>instead of {products[l.substituted_from]?.name}</small></>}</td>
      <td>{(l.qty ?? '?') + ' ' + l.unit}</td>
      <td><span className={'chip ' + tone}>{tag}</span></td>
      <td className="act-cell">
        {needs && !canMatch ? null : needs ? <>
          <ProductPicker line={l} products={products} value={pick || l.sku} onChange={setPick} />
          <button className="small p" disabled={!chosen} onClick={() => act(() => api.approveLine(o.id, i, chosen))}>
            {chosen ? `Use ${products[chosen]?.name}` : 'Choose a product'}</button>
        </> : null}
        {canSub && l.sku && !l.removed && !l.free &&
          <details className="more"><summary aria-label="More actions">⋯</summary><OutOfStock order={o} line={i} act={act} /></details>}
      </td>
    </tr>
  )
}

const pct = (x) => (x == null ? null : Math.round(x * 100) + '% sure')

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
      <h3 className="evidence">Items</h3>
      <div className="scroll"><table className="t lines">
        <thead><tr><th>Product</th><th>Qty</th><th>How it was matched</th><th /></tr></thead>
        <tbody>{o.lines.map((l, i) => <LineRow key={i} {...{ o, l, i, products, review, act }}
          canSub={perms.match && (review || o.status === 'Ready for billing')} canMatch={perms.match} pick={pick[i]} setPick={(v) => setPick({ ...pick, [i]: v })} />)}</tbody>
      </table></div>
      <details className="fold"><summary>How the AI read this order</summary>
        <ul className="ai-read">{o.lines.map((l, i) => (
          <li key={i}><span className="said">"{l.phrase}"</span> → <b>{l.sku ? products[l.sku]?.name : 'no match'}</b>
            {l.ai && pct(l.ai.cp) && <small> · {pct(l.ai.cp)}</small>}<br /><small>{l.cat_chk}</small></li>))}</ul>
        <p className="mute-note">{o.engine === 'AI model' ? 'The AI only reads the words. Prices, stock and credit come from your catalogue and rules.' : `Read by the ${o.engine || 'rules engine'}.`}</p>
        {o.raw_model_output && <details className="raw"><summary>Show raw</summary><pre>{JSON.stringify(o.raw_model_output, null, 1)}</pre></details>}
      </details>
      <details className="fold"><summary>History ({o.audit.length})</summary>
        <ol className="timeline">{o.audit.map((a, i) => <li key={i}><time>{new Date(a.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
          <span>{a.event.replace(/ Idempotency key \w+\./, '')}</span>{a.by && <b className="by">{a.by}</b>}</li>)}</ol>
      </details>
    </Panel>
  )
}
