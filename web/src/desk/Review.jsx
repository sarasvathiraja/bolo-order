import { AlertTriangle, ArrowLeftRight, CheckCircle2, Circle, Download, Flag, Info, MessageCircle, PackageX, Pencil, Phone, Receipt, ShieldAlert,
  ShieldCheck, Sparkles, Trash2, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { api, rupee } from '../api.js'
import { permsOf } from '../roles.js'
import { Panel, day } from '../ui.jsx'
import { OrderState } from './OrderList.jsx'
import ProductPicker from './ProductPicker.jsx'
import ItemMenu from './order/ItemMenu.jsx'
import LinePanel, { lineName } from './order/LinePanel.jsx'
import { AiRead, History } from './order/Sections.jsx'
import StateTip from './order/StateTip.jsx'
import { basis, confidence } from './order/explain.js'
import { orderApi } from './order/orderApi.js'
import { openWhatsAppUpdate } from './order/whatsapp.js'
import './ops.css'

function download(name, text) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click()
}

// One plain word on how each line was matched, instead of engine codes.
function how(l) {
  const s = (l.src || '').toLowerCase()
  if (l.removed) return [s.includes('removed by desk') ? 'Removed by desk' : 'Removed by retailer', 'mute']
  if (l.free) return ['Free (scheme)', 'ok']
  if (s.includes('substitute')) return ['Substitute accepted', 'info']
  if (s.includes('operator')) return ['Fixed by desk', 'info']
  if (s.includes('clarified') || s.includes('confirmed')) return ['Retailer chose', 'info']
  if (s.includes('learned')) return ['Learned name', 'ok']
  if (s.includes('size')) return ['Size rule', 'ok']
  if (!l.ok && !l.approved) return ['Needs a match', 'gold']
  return ['Matched', 'ok']
}

const EDITABLE = ['Needs review', 'Ready for billing']
function lockedHint(o, perms) {
  if (!perms.match) return "Your role can't change items"
  if (o.status === 'Exported to billing') return "Billed orders can't be changed"
  if (o.status === 'Waiting for retailer') return "Waiting for the retailer's reply"
  return 'This order is closed'
}

function menuItems({ o, l, perms, canSub, open }) {
  const editable = perms.match && EDITABLE.includes(o.status)
  const locked = !editable ? lockedHint(o, perms) : l.removed ? 'This item was removed' : l.free ? 'Free items follow the paid item' : null
  return [
    { key: 'details', label: 'View product details', Icon: Info, disabled: !l.sku, hint: 'No product matched yet', onSelect: () => open('details') },
    { key: 'change', label: 'Change matched product', Icon: ArrowLeftRight, disabled: !!locked, hint: locked, onSelect: () => open('change') },
    { key: 'qty', label: 'Edit quantity', Icon: Pencil, disabled: !!locked, hint: locked, onSelect: () => open('qty') },
    ...(canSub && l.sku && !l.removed && !l.free ? [{ key: 'oos', label: 'Mark out of stock', Icon: PackageX, onSelect: () => open('oos') }] : []),
    { key: 'flag', label: l.flagged ? 'Clear flag' : 'Flag for review', Icon: Flag, disabled: !editable || l.removed,
      hint: !editable ? lockedHint(o, perms) : 'This item was removed', onSelect: () => open('flag') },
    { key: 'remove', label: 'Remove item', Icon: Trash2, danger: true, disabled: !!locked, hint: locked, onSelect: () => open('remove') },
  ]
}

function LineRow({ o, l, i, products, review, pick, setPick, act, run, canSub, canMatch, perms, panel, setPanel }) {
  const needs = review && !l.ok && !l.approved && !l.removed
  const chosen = pick || l.sku || (l.candidates || [])[0] || (l.suggest || [])[0]
  const [tag, tone] = how(l)
  const [busy, setBusy] = useState(false)
  const open = (mode) => setPanel(panel === mode ? null : mode)
  const name = lineName(l, products)
  return (
    <Fragment>
      <tr className={(l.removed ? 'removed' : '') + (needs ? ' needs' : '') + (panel ? ' has-panel' : '') + (l.flagged ? ' flagged' : '')}>
        <td><b>{name}</b>{l.flagged && <> <span className="chip gold" title={l.flagged.note || 'Flagged for review'}><Flag className="icon sm" aria-hidden="true" />Flagged</span></>}
          {l.substituted_from && <><br /><small>instead of {products[l.substituted_from]?.name}</small></>}</td>
        <td>{(l.qty ?? '?') + ' ' + l.unit}</td>
        <td><button type="button" className={'chip chip-btn ' + tone} aria-expanded={panel === 'how'} title="How it was matched"
          onClick={(e) => { e.stopPropagation(); open('how') }}>{tag}</button></td>
        <td className="act-cell">
          {needs && canMatch && <>
            <ProductPicker line={l} products={products} value={pick || l.sku} onChange={setPick} />
            <button className="small p" disabled={!chosen || busy} onClick={async () => { setBusy(true); try { await act(() => api.approveLine(o.id, i, chosen)) } finally { setBusy(false) } }}>
              {busy ? 'Saving…' : chosen ? `Use ${products[chosen]?.name}` : 'Choose a product'}</button>
          </>}
          <ItemMenu label={`Actions for ${name}`} items={menuItems({ o, l, perms, canSub, open })} />
        </td>
      </tr>
      {panel && <tr className="line-panel"><td colSpan={4}>
        <LinePanel mode={panel} {...{ o, l, i, products, run, act }} onClose={() => setPanel(null)} /></td></tr>}
    </Fragment>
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

// Why a ready order is ready, from what the server recorded, and what is still to do.
function readyChecks(o, perms) {
  const live = o.lines.filter((l) => !l.removed && !l.free)
  const said = (rx) => o.audit.some((a) => rx.test(a.event))
  const done = [live.length === 1 ? 'The item is matched to a product' : `All ${live.length} items matched to products`]
  done.push(o.over_credit ? 'Over the credit limit: approved as a credit override' : "Within the shop's credit limit")
  if (said(/^Retailer confirmed/)) done.push('The retailer confirmed the order')
  done.push(said(/^Rechecked stock/) ? 'Stock, prices and credit rechecked at approval' : 'Stock was available when the order came in')
  const todo = []
  live.filter((l) => basis(l)[0] === 'AI reading' && (confidence(l) && parseInt(confidence(l).value) < 80) && !l.approved)
    .forEach((l) => todo.push(`"${l.phrase}" was read with low certainty; check it`))
  todo.push(perms.export ? 'Export to billing' : 'Export to billing (a manager or owner does this)')
  return { done, todo }
}

// A credit override is a deliberate decision: confirm the amount and give a reason, recorded with your name.
function ConfirmOverride({ overBy, onConfirm, onCancel, busy }) {
  const [reason, setReason] = useState('')
  return (
    <div className="confirm" role="group" aria-label="Confirm credit override">
      <p><ShieldCheck className="icon" aria-hidden="true" /> Approve <b className="money">{overBy || 'this amount'}</b> over the credit limit?</p>
      <label>Reason (optional)<input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Pays on time, festival stock" /></label>
      <div className="btns"><button className="btn-gold" disabled={busy} onClick={() => onConfirm(reason.trim())}>{busy ? 'Saving…' : 'Confirm override'}</button>
        <button onClick={onCancel}>Cancel</button></div>
    </div>
  )
}

function ConfirmReject({ onConfirm, onCancel, busy }) {
  return (
    <div className="confirm bad-confirm" role="group" aria-label="Confirm reject">
      <p><X className="icon" aria-hidden="true" /> Reject this order? The retailer is told, and it can't be undone.</p>
      <div className="btns"><button className="ghost-bad" disabled={busy} onClick={onConfirm}>{busy ? 'Rejecting…' : 'Reject order'}</button><button onClick={onCancel}>Keep it</button></div>
    </div>
  )
}

// One order: the decision first, then the details and the audit trail.
export default function Review({ o, products, refresh, me, onOpenShop }) {
  const [credit, setCredit] = useState(null)
  useEffect(() => {
    if (o.over_credit) api.dues().then((d) => setCredit(d.find((r) => r.id === o.retailer_id))).catch(() => {})
  }, [o.id, o.over_credit, o.retailer_id])
  const [pick, setPick] = useState({})
  const [err, setErr] = useState('')
  const [done, setDone] = useState(null)  // { text, link? } after an action
  const [busy, setBusy] = useState('')    // which hero action is running
  const [confirming, setConfirming] = useState('')  // 'override' | 'reject'
  const [panels, setPanels] = useState({})  // item index -> open panel
  const act = async (fn) => { setErr(''); setDone(null); try { await fn(); setConfirming(''); await refresh() } catch (e) { setErr(e.message) } }
  const run = async (fn, ok) => { setErr(''); setDone(null); await fn(); await refresh(); if (ok) setDone({ text: ok }) }  // errors go to the item panel
  const running = useRef(false)  // blocks a double click before the button re-renders as disabled
  const hero = (key, fn, ok) => async () => {
    if (running.current) return
    running.current = true
    setBusy(key); setErr(''); setDone(null)
    try { const r = await fn(); setConfirming(''); await refresh(); if (ok) setDone(typeof ok === 'function' ? ok(r) : { text: ok }) } catch (e) { setErr(e.message) } finally { setBusy(''); running.current = false }
  }
  const review = o.status === 'Needs review'
  const ready = o.status === 'Ready for billing'
  const open = o.lines.map((l, i) => [l, i]).filter(([l]) => !l.ok && !l.approved && !l.removed)
  const choice = (l, i) => pick[i] || l.sku || (l.candidates || [])[0] || (l.suggest || [])[0]
  const allChosen = open.every(([l, i]) => choice(l, i))
  const ps = o.pending_sub
  const approveAll = hero('approve', async () => {
    for (const [l, i] of open) await api.approveLine(o.id, i, choice(l, i))
    return api.approve(o.id)
  }, (r) => ({ text: r?.status === 'Ready for billing' ? 'Approved. Ready for billing.' : `Saved. Status: ${r?.status || 'updated'}.` }))
  const perms = permsOf(me)
  const d = decide({ o, open, credit, products })
  // Show only what this person may do; the server checks the same rules.
  const canApprove = o.over_credit ? perms.override : perms.approve
  const canMatchAll = perms.match && canApprove && !o.over_credit
  const canSub = perms.match && (review || ready)
  const exportNow = hero('export', async () => { const csv = await api.exportCsv(o.id); download(`${o.id}.csv`, csv) },
    `Exported to billing. ${o.id}.csv downloaded; dues and stock updated.`)
  const whatsapp = async () => {
    setErr(''); setDone(null); setBusy('wa')
    try {
      const r = await openWhatsAppUpdate(() => orderApi.whatsapp(o.id))
      setDone(r.blocked ? { text: 'Your browser blocked the new tab. Open WhatsApp from this link:', link: r.link }
        : { text: 'WhatsApp opened in a new tab with the update typed. Press send there.' })
      refresh()
    } catch (e) { setErr(e.message === 'Nothing to send yet' ? 'Nothing to send yet: this shop has no update from us.' : e.message) } finally { setBusy('') }
  }
  const checks = ready ? readyChecks(o, perms) : null
  const shop = <a className="shop-link" href={'#/shop/' + o.retailer_id} onClick={(e) => { if (onOpenShop) { e.preventDefault(); onOpenShop(o.retailer_id) } }}>{o.retailer_name}</a>
  return (
    <Panel title={<>{o.id} · {shop}</>} actions={<span className="ohead"><StateTip o={o} perms={perms}><OrderState o={o} /></StateTip><b className="money">{rupee(o.total)}</b>
      {o.delivery_date && <small>Delivery {day(o.delivery_date)}</small>}</span>}>
      <div className={'hero d-' + d.tone} role="region" aria-label="What needs to happen">
        <div className="hero-title"><d.Icon className="icon lg" aria-hidden="true" /><b>{d.title}</b>{d.who && <span className="approver">{d.who}</span>}</div>
        {d.stats && <div className="stats">{d.stats.map(([k, v, tone]) => <div key={k} className={'stat ' + tone}><small>{k}</small><b className="money">{v}</b></div>)}</div>}
        {d.note && <p className="note">{d.note}</p>}
        {checks && <div className="checks">
          <ul aria-label="Why it is ready"><li className="ck-h">Why it is ready</li>{checks.done.map((c) => <li key={c} className="ok"><CheckCircle2 className="icon sm" aria-hidden="true" />{c}</li>)}</ul>
          <ul aria-label="Still to do"><li className="ck-h">Still to do</li>{checks.todo.map((c) => <li key={c}><Circle className="icon sm" aria-hidden="true" />{c}</li>)}</ul>
        </div>}
        {review && o.over_credit && !perms.override && <p className="note"><ShieldAlert className="icon sm" aria-hidden="true" /> A manager must approve a credit override.</p>}
        {confirming === 'override' ? <ConfirmOverride busy={!!busy} overBy={d.overBy} onCancel={() => setConfirming('')}
          onConfirm={(reason) => hero('approve', () => api.approve(o.id, reason), 'Credit override approved.')()} />
          : confirming === 'reject' ? <ConfirmReject busy={!!busy} onCancel={() => setConfirming('')} onConfirm={hero('reject', () => api.reject(o.id), 'Order rejected. The retailer was told.')} /> : (
          <div className="btns">
            {review && <>
              {open.length > 0 && allChosen && canMatchAll && <button className="p" disabled={!!busy} onClick={approveAll}><Sparkles className="icon sm" aria-hidden="true" />{busy === 'approve' ? 'Approving…' : 'Use suggestions and approve'}</button>}
              {canApprove && !open.length && (o.over_credit
                ? <button className="btn-gold" onClick={() => setConfirming('override')}><ShieldCheck className="icon sm" aria-hidden="true" />Approve credit override</button>
                : <button className="p" disabled={!!busy} onClick={hero('approve', () => api.approve(o.id), (r) => ({ text: r?.status === 'Ready for billing' ? 'Approved. Ready for billing.' : `Checked again. Status: ${r?.status}.` }))}>
                  <CheckCircle2 className="icon sm" aria-hidden="true" />{busy === 'approve' ? 'Approving…' : 'Approve order'}</button>)}
              {perms.reject && <button className="ghost-bad" onClick={() => setConfirming('reject')}><X className="icon sm" aria-hidden="true" />Reject</button>}</>}
            {ps && perms.call && <button disabled={!!busy} onClick={hero('call', () => api.callRetailer(o.id), 'Call request added to "Call back requested".')}><Phone className="icon sm" aria-hidden="true" />Call retailer</button>}
            {ready && perms.export &&
              <button className="p" disabled={!!busy} aria-busy={busy === 'export'} onClick={exportNow}><Download className="icon sm" aria-hidden="true" />{busy === 'export' ? 'Exporting…' : 'Export to billing'}</button>}
            <button className="wa" disabled={busy === 'wa'} title="Opens your WhatsApp with the latest update about this order, in the retailer's language"
              onClick={whatsapp}><MessageCircle className="icon sm" aria-hidden="true" />{busy === 'wa' ? 'Opening…' : 'WhatsApp update'}</button>
          </div>)}
        {err && <p className="bad" role="alert">{err}</p>}
        {done && <p className="good" role="status">{done.text}{done.link && <> <a href={done.link} target="_blank" rel="noopener noreferrer">Open WhatsApp</a></>}</p>}
      </div>
      <h3 className="evidence">Items</h3>
      <div className="scroll"><table className="t lines">
        <thead><tr><th>Product</th><th>Qty</th><th>How it was matched</th><th><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{o.lines.map((l, i) => <LineRow key={i} {...{ o, l, i, products, review, act, run, perms, canSub }}
          canMatch={perms.match} pick={pick[i]} setPick={(v) => setPick({ ...pick, [i]: v })}
          panel={panels[i] || null} setPanel={(m) => setPanels({ ...panels, [i]: m })} />)}</tbody>
      </table></div>
      <AiRead o={o} products={products} onProduct={(i) => setPanels({ ...panels, [i]: 'details' })} />
      <History o={o} products={products} />
    </Panel>
  )
}
