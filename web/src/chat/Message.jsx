import { rupee } from '../api.js'
import { langTag, ui as labels, uiLang, unit } from '../i18n.js'

const time = (at) => (at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')
const noteSeconds = (t) => Math.max(2, Math.min(30, Math.round((t || '').split(/\s+/).length * 0.45)))

export function VoiceNote({ text }) {
  return (
    <div className="vnote" aria-label="Voice note">
      <span className="play">▶</span>
      <span className="wave" aria-hidden="true">{Array.from({ length: 22 }, (_, i) => <i key={i} style={{ height: 4 + ((i * 7) % 13) }} />)}</span>
      <span className="dur">0:{String(noteSeconds(text)).padStart(2, '0')}</span>
    </div>
  )
}

export function OrderCard({ card, lang }) {
  const t = labels(lang)
  return (
    <div className="card" lang={uiLang(lang)}>
      <div className="card-total"><span>{t.total}</span><b>{rupee(card.total)}</b></div>
      <table><tbody>{card.rows.map((r, i) => (
        <tr key={i}>
          <td>{(r.qty ?? '?') + ' ' + unit(r.unit, lang)}</td>
          <td>{r.name ? <>{r.name}<br /><small lang={langTag(r.phrase, lang)}>"{r.phrase}"</small></>
            : <><span lang={langTag(r.phrase, lang)}>"{r.phrase}"</span> <span className="chip warn">{r.status}</span></>}</td>
          <td className="n">{r.name ? rupee(r.amount) : '–'}</td>
        </tr>))}
      </tbody></table>
      <div className="sum">{t.credit} {rupee(card.outstanding)} · {t.avail}{' '}
        <b className={card.over ? 'bad' : ''}>{rupee(card.available)}</b></div>
    </div>
  )
}

export function PayCard({ pay, rid, lang }) {
  const t = labels(lang)
  return (
    <div className="pay">
      {pay.demo && <span className="chip warn test-mode">{t.testMode}</span>}
      <a className="button p" href={pay.link}>{t.pay} {rupee(pay.amount)} · UPI</a>
      <img src={`/api/retailers/${rid}/upi-qr.svg?a=${pay.amount}`} alt="UPI QR code" width="116" height="116" />
      <small>{t.payHint}{pay.demo && t.demoUpi}</small>
    </div>
  )
}

// One chat bubble: retailer voice note or text, or a bot reply with its order card, pay card and buttons.
export default function Message({ m, rid, chatLang, showButtons, onButton, onEdit }) {
  const mine = m.who === 'retailer'
  const cls = ['msg', mine ? 'r' : 'b', m.pending && 'pending', m.receipt && 'receipt', m.notice && 'notice'].filter(Boolean).join(' ')
  const voice = mine && m.voice
  return (
    <div className={cls}>
      {voice && <VoiceNote text={m.text} />}
      <div className={voice ? 'transcript' : ''} lang={langTag(m.text, m.lang || chatLang)}>{m.text}</div>
      {m.card && <OrderCard card={m.card} lang={m.lang} />}
      {m.pay && <PayCard pay={m.pay} rid={rid} lang={m.lang} />}
      {showButtons && m.buttons && m.card && <p className="ask-q" lang={uiLang(m.lang)}>{labels(m.lang).check}</p>}
      {showButtons && m.buttons && (
        <div className="btns" lang={langTag(m.buttons.join(' '), m.lang)}>{m.buttons.map((b, k) => <button key={b} className={k === 0 ? 'p' : ''} onClick={() => onButton(b)}>{b}</button>)}</div>
      )}
      <div className="meta">
        {voice && <button className="lnk" title="Edit transcript" aria-label="Edit transcript" onClick={() => onEdit(m.text)}>✎ edit</button>}
        <span>{time(m.at)}</span>{mine && !m.pending && <span className="ticks" role="img" aria-label="Delivered">✓✓</span>}
      </div>
    </div>
  )
}
