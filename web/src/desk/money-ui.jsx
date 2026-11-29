import { MessageCircle, Wallet, X } from 'lucide-react'
import { useState } from 'react'
import { api, rupee } from '../api.js'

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

// "Record payment" opens a small form: amount, confirm. The shop gets a receipt in its language.
export function RecordPayment({ rid, shop, hint, onDone, label = 'Record payment' }) {
  const [open, setOpen] = useState(false)
  const [amt, setAmt] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const stop = (e) => e.stopPropagation()
  if (!open) {
    return <button type="button" className="small" onClick={(e) => { stop(e); setOpen(true); setErr('') }}>
      <Wallet className="icon sm" aria-hidden="true" />{label}</button>
  }
  const submit = async (e) => {
    e.preventDefault(); stop(e); setErr('')
    const n = Number(amt)
    if (!amt || !(n > 0)) { setErr('Enter the amount received, more than ₹0.'); return }
    if (hint && n > hint * 2) { setErr(`That is more than double the dues (${rupee(hint)}). Check the amount.`); return }
    setBusy(true)
    try {
      await api.recordPayment(rid, n)
      setOpen(false); setAmt('')
      onDone?.(`${rupee(n)} recorded for ${shop}. They get a receipt on WhatsApp.`)
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <form className="pay-form" onSubmit={submit} onClick={stop} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }} aria-label={`Record payment for ${shop}`}>
      <label>Amount received from {shop}
        <span className="pay-row"><span className="rs">₹</span>
          <input autoFocus type="number" min="1" step="1" inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value)}
            placeholder={hint ? String(hint) : 'Amount'} />
          {hint > 0 && <button type="button" className="small ghost" onClick={() => setAmt(String(hint))}>Full {rupee(hint)}</button>}</span></label>
      {err && <p className="bad" role="alert">{err}</p>}
      <span className="btns"><button className="small p" disabled={busy}>{busy ? 'Saving…' : 'Save payment'}</button>
        <button type="button" className="small" onClick={() => setOpen(false)}><X className="icon sm" aria-hidden="true" />Cancel</button></span>
    </form>
  )
}
