import { MessageCircle, Wallet, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { href } from '../route.js'

// Shared money pieces for Today, the Money pages and Shop Details.

export const when = (iso) => {
  if (!iso) return ''
  const d = new Date(iso), today = new Date()
  const t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === today.toDateString() ? `Today ${t}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${t}`
}

export function CreditBar({ pct }) {
  const v = Math.max(0, Math.min(pct ?? 0, 100))
  const tone = (pct ?? 0) >= 80 ? 'bad' : (pct ?? 0) >= 50 ? 'warn' : 'ok'
  return <span className={'credit-bar t-' + tone} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0}
    aria-label={`${pct ?? 0}% of credit used`}><i style={{ width: v + '%' }} /><b>{pct ?? 0}%</b></span>
}

// Opens WhatsApp with a drafted reminder and logs it on the shop's history.
export function WhatsAppLink({ link, rid, kind, label = 'WhatsApp', small = true }) {
  if (!link) return null
  return <a className={'button btn-wa wa-link' + (small ? ' small' : '')} href={link} target="_blank" rel="noreferrer"
    title="Opens WhatsApp with the message typed; edit it there before sending"
    onClick={(e) => { e.stopPropagation(); if (rid) api.logReminder(rid, kind) }}>
    <MessageCircle className="icon sm" aria-hidden="true" />{label}</a>
}

export const MODES = [['upi', 'UPI'], ['cash', 'Cash'], ['cheque', 'Cheque'], ['bank', 'Bank transfer']]
const REF = { upi: ['UPI reference (UTR)', 'Optional, e.g. 431298765432'], cheque: ['Cheque number', 'Required for a cheque'],
  bank: ['Transfer reference', 'Optional, e.g. NEFT/IMPS reference'] }
export const day = (iso) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const localDay = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const newKey = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`)

// "Record payment" opens a form: amount, how it was paid, reference, date, notes. Each opened form carries its own
// key, so a double click or a retry records one payment. After saving it links to the receipt.
export function RecordPayment({ rid, shop, hint, onDone, label = 'Record payment' }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState(null)
  const [busy, setBusy] = useState(false)
  const [errs, setErrs] = useState({})
  const [err, setErr] = useState('')
  const [done, setDone] = useState(null)
  const stop = (e) => e.stopPropagation()
  const start = (e) => {
    stop(e); setErr(''); setErrs({}); setDone(null); setOpen(true)
    setF({ amount: '', mode: 'upi', reference: '', paid_on: localDay(), notes: '', key: newKey() })
  }
  if (!open) {
    return <span className="pay-done">
      {done && <span className="chip ok" role="status">{done.id} recorded · <a href={href('money/payments', { id: done.id })} onClick={stop}>Receipt</a></span>}
      <button type="button" className="small" onClick={start}><Wallet className="icon sm" aria-hidden="true" />{done ? 'Record another' : label}</button></span>
  }
  const set = (k, v) => { setF({ ...f, [k]: v }); setErrs({ ...errs, [k]: '', ...(k === 'mode' ? { reference: '' } : {}) }) }
  const check = () => {
    const e = {}, n = Number(f.amount)
    if (!f.amount || !(n > 0)) e.amount = 'Enter the amount received, more than ₹0.'
    else if (n > 10000000) e.amount = 'That is more than ₹1 crore. Check the amount.'
    else if (hint && n > hint * 2) e.amount = `More than double the dues (${rupee(hint)}). Check the amount.`
    if (!f.paid_on) e.paid_on = 'Choose the date it was paid.'
    else if (f.paid_on > localDay()) e.paid_on = "The payment date can't be in the future."
    if (f.mode === 'cheque' && !f.reference.trim()) e.reference = 'Add the cheque number.'
    return e
  }
  const submit = async (e) => {
    e.preventDefault(); stop(e); setErr('')
    if (busy) return
    const found = check(); setErrs(found)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      const n = Number(f.amount)
      const r = await api.payPayment(rid, { amount: n, mode: f.mode, reference: f.mode === 'cash' ? null : f.reference.trim() || null,
        paid_on: f.paid_on, notes: f.notes.trim() || null, idempotency_key: f.key })
      setOpen(false); setDone(r.payment)
      onDone?.(`${rupee(n)} recorded for ${shop} as ${r.payment.id}. Dues now ${rupee(r.outstanding)}. A receipt was sent to their Bolo chat.`)
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const ref = REF[f.mode]
  return (
    <form className="pay-form" onSubmit={submit} onClick={stop} noValidate onKeyDown={(e) => { if (e.key === 'Escape' && !busy) setOpen(false) }}
      aria-label={`Record payment for ${shop}`}>
      <p className="pay-title">Payment from <b>{shop}</b>{hint > 0 && <> · dues {rupee(hint)}</>}</p>
      <label>Amount received
        <span className="pay-row"><span className="rs">₹</span>
          <input autoFocus type="number" min="1" step="1" inputMode="numeric" value={f.amount} onChange={(e) => set('amount', e.target.value)}
            placeholder={hint ? String(hint) : 'Amount'} aria-invalid={errs.amount ? true : undefined} />
          {hint > 0 && <button type="button" className="small ghost" onClick={() => set('amount', String(hint))}>Full {rupee(hint)}</button>}</span>
        {errs.amount && <small className="err">{errs.amount}</small>}</label>
      <span className="pay-lbl" id={`mode-${rid}`}>Paid by</span>
      <span className="pills pay-modes" role="radiogroup" aria-labelledby={`mode-${rid}`}>{MODES.map(([k, l]) =>
        <button key={k} type="button" role="radio" aria-checked={f.mode === k} aria-pressed={f.mode === k} onClick={() => set('mode', k)}>{l}</button>)}</span>
      {ref && <label>{ref[0]}<input value={f.reference} onChange={(e) => set('reference', e.target.value)} maxLength={60} placeholder={ref[1]}
        aria-invalid={errs.reference ? true : undefined} />{errs.reference && <small className="err">{errs.reference}</small>}</label>}
      <label>Paid on<input type="date" value={f.paid_on} max={localDay()} onChange={(e) => set('paid_on', e.target.value)}
        aria-invalid={errs.paid_on ? true : undefined} />{errs.paid_on && <small className="err">{errs.paid_on}</small>}</label>
      <label>Notes (optional)<input value={f.notes} onChange={(e) => set('notes', e.target.value)} maxLength={200} placeholder="e.g. paid at the counter" /></label>
      <small className="hint">Saved as "Recorded manually". Bolo Order does not check payments with the bank.</small>
      {err && <p className="bad" role="alert">{err}</p>}
      <span className="btns"><button className="small p" disabled={busy}>{busy ? 'Saving…' : 'Save payment'}</button>
        <button type="button" className="small" onClick={() => setOpen(false)} disabled={busy}><X className="icon sm" aria-hidden="true" />Cancel</button></span>
    </form>
  )
}

// One payment as a receipt: what, how, when, who recorded it, and the message the shop received.
export function Receipt({ pid, onClose }) {
  const [p, setP] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => { setP(null); setErr(''); api.payment(pid).then(setP).catch((e) => setErr(e.message)) }, [pid])
  if (err) return <div className="receipt"><p className="bad" role="alert">{err}</p>{onClose && <button type="button" className="small" onClick={onClose}>Close</button>}</div>
  if (!p) return <div className="receipt"><p className="sub">Loading receipt…</p></div>
  const row = (k, v) => v ? <div><dt>{k}</dt><dd>{v}</dd></div> : null
  return (
    <div className="receipt" aria-label={`Receipt ${p.id}`}>
      <div className="panel-head"><h3>Receipt {p.id}</h3>{onClose && <button type="button" className="icon-btn" aria-label="Close receipt" onClick={onClose}><X className="icon sm" /></button>}</div>
      <p className="receipt-amt money">{rupee(p.amount)}</p>
      <dl>
        {row('Shop', <a href={href('shop/' + p.retailer_id)}>{p.shop}</a>)}
        {row('Paid by', p.mode_name)}{row('Reference', p.reference)}{row('Paid on', day(p.paid_on))}
        {row('Recorded', when(p.at))}{row('Recorded by', p.by)}
        {row('Status', <span className="chip mute">{p.status}</span>)}
        {p.outstanding_after !== null && p.outstanding_after !== undefined && row('Dues after this', rupee(p.outstanding_after))}
        {row('Notes', p.notes)}
      </dl>
      {p.receipt && <><p className="sub">Message sent to the shop:</p><p className="draft">{p.receipt}</p></>}
      {p.whatsapp && <a className="button btn-wa small" href={p.whatsapp} target="_blank" rel="noreferrer"><MessageCircle className="icon sm" aria-hidden="true" />Send receipt on WhatsApp</a>}
    </div>
  )
}
