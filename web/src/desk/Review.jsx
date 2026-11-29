import { useState } from 'react'
import { api } from '../api.js'
import { Panel, StatusChip, day, openWhatsApp } from '../ui.jsx'
import OutOfStock from './OutOfStock.jsx'
import ProductPicker from './ProductPicker.jsx'

const conf = (x) => (x == null ? '–' : x.toFixed(2))

function download(name, text) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click()
}

function LineRow({ o, l, i, products, showAi, review, pick, setPick, act, canSub }) {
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
        {needs ? <>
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

// One order in detail: what was said, what it matched, and the actions for it.
export default function Review({ o, products, refresh }) {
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
  return (
    <Panel title={`${o.id} · ${o.retailer_name}`}>
      <p className="sub"><StatusChip status={o.status} /> {review && o.reason}
        {o.recheck_failed && <b className="bad"> {o.recheck_failed}</b>}
        {o.delivery_date && <> · Delivery <b>{day(o.delivery_date)}</b></>}</p>
      {ps && <div className="keynote">Asked {o.retailer_name} by voice message to accept <b>{products[ps.to]?.name}</b> instead of{' '}
        <b>{products[ps.from]?.name}</b> (out of stock). Waiting for their answer.{' '}
        <button className="small" onClick={() => act(() => api.callRetailer(o.id))}>Call retailer</button></div>}
      <div className="scroll"><table className="t">
        <thead><tr><th>Spoken phrase</th>{o.lines.some((l) => l.ai) && <th>AI interpretation</th>}<th>Catalogue check</th><th>Match</th><th>Action</th></tr></thead>
        <tbody>{o.lines.map((l, i) => <LineRow key={i} {...{ o, l, i, products, review, act }} showAi={o.lines.some((x) => x.ai)}
          canSub={review || o.status === 'Ready for billing'} pick={pick[i]} setPick={(v) => setPick({ ...pick, [i]: v })} />)}</tbody>
      </table></div>
      <div className="btns">
        {review && <>
          {open.length > 0 && allChosen && <button className="p" onClick={approveAll}>Approve {open.length} suggested line{open.length > 1 ? 's' : ''} and the order</button>}
          <button className={open.length ? '' : 'p'} disabled={open.length > 0} onClick={() => act(() => api.approve(o.id))}>
            {o.over_credit ? 'Approve (credit override)' : 'Approve order'}</button>
          <button onClick={() => act(() => api.reject(o.id))}>Reject order</button></>}
        <button className="wa" title="Opens your WhatsApp with the latest update typed in the retailer's language"
          onClick={() => openWhatsApp(() => api.whatsapp(o.retailer_id)).catch((e) => setErr(e.message))}>Send update on WhatsApp</button>
        {o.status === 'Ready for billing' &&
          <button className="p" onClick={() => act(async () => download(`${o.id}.csv`, await api.exportCsv(o.id)))}>Export to billing (CSV)</button>}
      </div>
      {review && open.length > 0 && <p className="sub why">Approve order unlocks once the {open.length} highlighted line{open.length > 1 ? 's are' : ' is'} matched to a product.</p>}
      {err && <p className="bad" role="alert">{err}</p>}
      <details><summary>Audit trail ({o.audit.length}) · engine: {o.engine}</summary>
        <p className="sub">The model only proposes candidates. The catalogue decides what exists, and the rules decide what is valid.</p>
        <ul className="al">{o.audit.map((a, i) => <li key={i}><small>{new Date(a.at).toLocaleTimeString()}</small> {a.event}</li>)}</ul>
        {o.raw_model_output && <pre>{JSON.stringify(o.raw_model_output, null, 1)}</pre>}</details>
    </Panel>
  )
}
