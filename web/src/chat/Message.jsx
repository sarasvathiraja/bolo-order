import { AlertTriangle, Bell, CheckCheck, CheckCircle2, Clock, Info, Pencil, Play, Wallet } from 'lucide-react'
import { rupee } from '../api.js'
import { langTag, ui as labels, uiLang, unit } from '../i18n.js'

const time = (at) => (at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')
const noteSeconds = (t) => Math.max(2, Math.min(30, Math.round((t || '').split(/\s+/).length * 0.45)))
const STOCK = /stock|ஸ்டாக்|स्टॉक/i

export function VoiceNote({ text }) {
  return (
    <div className="vnote" aria-label="Voice note">
      <span className="play" aria-hidden="true"><Play className="icon sm" fill="currentColor" /></span>
      <span className="wave" aria-hidden="true">{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ height: 4 + ((i * 7) % 14) }} />)}</span>
      <span className="dur">0:{String(noteSeconds(text)).padStart(2, '0')}</span>
    </div>
  )
}

// Read-back: the total first, short lines, the retailer's own words quietly underneath.
export function OrderCard({ card, lang }) {
  const t = labels(lang)
  return (
    <div className="rb" lang={uiLang(lang)}>
      <div className="rb-total"><span>{t.total}</span><b className="money">{rupee(card.total)}</b></div>
      <ul className="rb-lines">{card.rows.map((r, i) => (
        <li key={i} className={r.name ? '' : 'unmatched'}>
          <span className="rb-qty">{(r.qty ?? '?') + ' ' + unit(r.unit, lang)}</span>
          <span className="rb-name">{r.name
            ? <>{r.name}<small lang={langTag(r.phrase, lang)}>{r.phrase}</small></>
            : <><span lang={langTag(r.phrase, lang)}>{r.phrase}</span> <span className="chip bad"><AlertTriangle className="icon sm" aria-hidden="true" />{r.status}</span></>}</span>
          <span className="rb-amt money">{r.name ? rupee(r.amount) : '–'}</span>
        </li>))}
      </ul>
      <div className="rb-credit">
        <span>{t.credit} <span className="info-tip" title={t.creditTip}><Info className="icon sm" aria-label={t.creditTip} /></span> <b className="money">{rupee(card.outstanding)}</b></span>
        <span>{t.avail} <b className={'money ' + (card.over ? 'bad' : '')}>{rupee(card.available)}</b></span>
      </div>
    </div>
  )
}

// Balance and UPI: three figures side by side, one pay button, the QR for laptops.
export function PayCard({ pay, rid, lang }) {
  const t = labels(lang)
  const figs = pay.dues != null ? [[t.dues, pay.dues], [t.unbilled, pay.unbilled], [t.avail, pay.available]] : null
  return (
    <div className="paycard" lang={uiLang(lang)}>
      {figs && <div className="pay-figs">{figs.map(([k, v]) => <div key={k}><small>{k}</small><b className="money">{rupee(v)}</b></div>)}</div>}
      <div className="pay-row">
        <a className="button p pay-btn" href={pay.link}><Wallet className="icon" aria-hidden="true" />{t.pay} {rupee(pay.amount)}</a>
        <img src={`/api/retailers/${rid}/upi-qr.svg?a=${pay.amount}`} alt="UPI QR code" width="96" height="96" />
      </div>
      {pay.demo && <small className="demo-note">{t.demoNote}</small>}
    </div>
  )
}

// Receipt: a mint card when the order is placed, gold while it waits for the distributor.
export function Receipt({ r, lang }) {
  const t = labels(lang)
  const ready = r.status === 'Ready for billing'
  return (
    <div className={'receipt-card ' + (ready ? 'done' : 'wait')} lang={uiLang(lang)}>
      {ready ? <CheckCircle2 className="icon lg" aria-hidden="true" /> : <Clock className="icon lg" aria-hidden="true" />}
      <div><b>{t.order} {r.id}</b><small>{r.items} {r.items === 1 ? t.item : t.items}{r.delivery ? ` · ${t.delivery} ${r.delivery}` : ''}</small></div>
      {r.total > 0 && <b className="money">{rupee(r.total)}</b>}
    </div>
  )
}

// One chat bubble: retailer voice note or text, or a bot reply with its cards and buttons.
export default function Message({ m, rid, chatLang, showButtons, onButton, onEdit }) {
  const mine = m.who === 'retailer'
  const cls = ['msg', mine ? 'r' : 'b', m.pending && 'pending', m.receipt && 'receipt', m.notice && 'notice'].filter(Boolean).join(' ')
  const voice = mine && m.voice
  const alert = !mine && m.notice && STOCK.test(m.text)
  return (
    <div className={cls}>
      {voice && <VoiceNote text={m.text} />}
      {m.receipt && <Receipt r={m.receipt} lang={m.lang} />}
      <div className={'mtext' + (voice ? ' transcript' : '') + (m.receipt || m.pay || m.card ? ' quiet' : '')} lang={langTag(m.text, m.lang || chatLang)}>
        {!mine && m.notice && (alert ? <AlertTriangle className="icon sm notice-icon bad" aria-hidden="true" /> : <Bell className="icon sm notice-icon" aria-hidden="true" />)}
        {m.text}
      </div>
      {m.card && <OrderCard card={m.card} lang={m.lang} />}
      {m.pay && <PayCard pay={m.pay} rid={rid} lang={m.lang} />}
      {showButtons && m.buttons && m.card && <p className="ask-q" lang={uiLang(m.lang)}>{labels(m.lang).check}</p>}
      {showButtons && m.buttons && (
        <div className="btns" lang={langTag(m.buttons.join(' '), m.lang)}>{m.buttons.map((b, k) => <button key={b} className={k === 0 ? 'p' : 'ghost'} onClick={() => onButton(b)}>{b}</button>)}</div>
      )}
      <div className="meta">
        {voice && <button className="lnk" title="Edit transcript" aria-label="Edit transcript" onClick={() => onEdit(m.text)}><Pencil className="icon sm" aria-hidden="true" /></button>}
        <span>{time(m.at)}</span>{mine && !m.pending && <CheckCheck className="icon sm ticks" role="img" aria-label="Delivered" />}
      </div>
    </div>
  )
}
