import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { permsOf } from '../roles.js'
import { Panel, StatusChip, day, openWhatsApp } from '../ui.jsx'
import OutOfStock from './OutOfStock.jsx'
import ProductPicker from './ProductPicker.jsx'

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
        <small>{l.src}{l.learned ? ' · ★ learned' : ''}</small>
        {l.substituted_from && <><br /><small>↺ replaced {products[l.substituted_from]?.name}</small></>}
        {l.removed && <><br /><small className="bad">✕ removed by retailer</small></>}</td>
      <td>
        {needs && !canMatch ? <span className="chip warn">needs a match</span> : needs ? <>
          <ProductPicker line={l} products={products} value={pick || l.sku} onChange={setPick} />
          <button className="small p" disabled={!chosen} onClick={() => act(() => api.approveLine(o.id, i, chosen))}>
            {chosen ? `Use ${products[chosen]?.name}` : 'Choose a product'}</button>
        </> : l.ok ? <span className="chip ok">ok</span> : l.approved ? <span className="chip ok">approved</span> : ''}
        {canSub && l.sku && !l.removed && !l.free &&
          <details className="more"><summary aria-label="More actions">⋯</summary><OutOfStock order={o} line={i} act={act} /></details>}
      </td>
    </tr>
  )
}

// The answer first: what's wrong with this order, the numbers behind it, and what to do next.
function decide({ o, open, credit, perms, products }) {
  if (o.status === 'Ready for billing') {
    return { tone: 'ok', title: 'Ready for billing', lines: [o.over_credit ? 'Approved over the credit limit (credit override); see the audit trail for who approved it.'
      : 'All products matched, in stock and within credit.'] }
  }
  if (o.status === 'Exported to billing') return { tone: 'info', title: 'Billed', lines: ["Sent to billing; the retailer's dues and stock are updated."] }
  if (o.status !== 'Needs review') return { tone: 'mute', title: o.status, lines: [] }
  const lines = []
  let title = o.reason || 'Needs review'
  if (o.pending_sub) { title = "Waiting for the retailer's answer"; lines.push(`Asked to accept ${products[o.pending_sub.to]?.name} instead of ${products[o.pending_sub.from]?.name} (out of stock).`) }
  if (o.recheck_failed) lines.push(o.recheck_failed)
  if (o.over_credit && credit) {
    const avail = Math.max(credit.limit - credit.outstanding - (credit.open - o.total), 0)
    lines.push(`Order ${rupee(o.total)} · Available credit ${rupee(avail)} · Over by ${rupee(o.total - avail)}`)
    lines.push(`Dues ${rupee(credit.outstanding)} · Other unbilled orders ${rupee(Math.max(credit.open - o.total, 0))} · Limit ${rupee(credit.limit)}`)
    if (!perms.override) lines.push('A manager must approve a credit override.')
  }
  if (open.length) lines.push(`${open.length} line${open.length > 1 ? 's need' : ' needs'} a product match: ` + open.map(([l]) => `"${l.phrase}"`).join(', '))
  return { tone: o.over_credit ? 'bad' : 'warn', title, lines }
}

// One order in detail: the decision first, then the evidence (lines, matches, audit trail).
export default function Review({ o, products, refresh, me }) {
  const [credit, setCredit] = useState(null)
  useEffect(() => {
    if (o.over_credit) api.dues().then((d) => setCredit(d.find((r) => r.id === o.retailer_id))).catch(() => {})
  }, [o.id, o.over_credit, o.retailer_id])
  const [pick, setPick] = useState({})
  const [err, setErr] = useState('')
  const act = async (fn) => { setErr(''); try { await fn(); await refresh() } catch (e) { setErr(e.message) } }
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
  const d = decide({ o, open, credit, perms, products })
  // Show only what this person may do; the server checks the same rules.
  const canApprove = o.over_credit ? perms.override : perms.approve
  const canMatchAll = perms.match && canApprove
  return (
    <Panel title={`${o.id} · ${o.retailer_name}`}>
      <div className={'decision d-' + d.tone} role="region" aria-label="What needs to happen">
        <div className="d-head"><b>{d.tone === 'ok' ? '✓ ' : d.tone === 'bad' || d.tone === 'warn' ? '⚠ ' : ''}{d.title}</b>
          <span><StatusChip status={o.status} /> {rupee(o.total)}{o.delivery_date && <> · Delivery {day(o.delivery_date)}</>}</span></div>
        {d.lines.map((x, i) => <p key={i}>{x}</p>)}
        <div className="btns">
          {review && <>
            {open.length > 0 && allChosen && canMatchAll && <button className="p" onClick={approveAll}>Approve {open.length} suggested line{open.length > 1 ? 's' : ''} and the order</button>}
            {canApprove && <button className={open.length ? '' : 'p'} disabled={open.length > 0}
              onClick={() => act(() => api.approve(o.id))}>{o.over_credit ? 'Approve credit override' : 'Approve order'}</button>}
            {perms.reject && <button onClick={() => act(() => api.reject(o.id))}>Reject order</button>}</>}
          {ps && perms.call && <button onClick={() => act(() => api.callRetailer(o.id))}>Call retailer</button>}
          {o.status === 'Ready for billing' && perms.export &&
            <button className="p" onClick={() => act(async () => download(`${o.id}.csv`, await api.exportCsv(o.id)))}>Export to billing (CSV)</button>}
          <button className="wa" title="Opens your WhatsApp with the latest update typed in the retailer's language"
            onClick={() => openWhatsApp(() => api.whatsapp(o.retailer_id)).catch((e) => setErr(e.message))}>Send update on WhatsApp</button>
        </div>
        {review && open.length > 0 && canApprove && <p className="sub why">Approve order unlocks once the highlighted line{open.length > 1 ? 's are' : ' is'} matched to a product.</p>}
        {err && <p className="bad" role="alert">{err}</p>}
      </div>
      <h3 className="evidence">Details</h3>
      <div className="scroll"><table className="t">
        <thead><tr><th>Spoken phrase</th>{o.lines.some((l) => l.ai) && <th>AI interpretation</th>}<th>Catalogue check</th><th>Match</th><th>Action</th></tr></thead>
        <tbody>{o.lines.map((l, i) => <LineRow key={i} {...{ o, l, i, products, review, act }} showAi={o.lines.some((x) => x.ai)}
          canSub={perms.match && (review || o.status === 'Ready for billing')} canMatch={perms.match} pick={pick[i]} setPick={(v) => setPick({ ...pick, [i]: v })} />)}</tbody>
      </table></div>
      <details><summary>Audit trail ({o.audit.length}) · engine: {o.engine}</summary>
        <p className="sub">The model only proposes candidates. The catalogue decides what exists, and the rules decide what is valid.</p>
        <ul className="al">{o.audit.map((a, i) => <li key={i}><small>{new Date(a.at).toLocaleTimeString()}</small> {a.event}{a.by && <small> · by {a.by}</small>}</li>)}</ul>
        {o.raw_model_output && <pre>{JSON.stringify(o.raw_model_output, null, 1)}</pre>}</details>
    </Panel>
  )
}
