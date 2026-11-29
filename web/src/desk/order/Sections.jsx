import { ChevronDown, Mic } from 'lucide-react'
import { useState } from 'react'
import { basis, confidence, historyOf } from './explain.js'
import { orderApi } from './orderApi.js'

const when = (iso) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// A folded section with a grey chevron on the right (instead of the browser's black triangle).
export function Fold({ title, children, onOpen, className = '' }) {
  return (
    <details className={'fold ' + className} onToggle={(e) => e.currentTarget.open && onOpen?.()}>
      <summary><span>{title}</span><ChevronDown className="icon chev" aria-hidden="true" /></summary>
      <div className="fold-body">{children}</div>
    </details>
  )
}

// How the AI read this order: the retailer's words, what they became, how sure, and on what basis.
export function AiRead({ o, products, onProduct }) {
  const [chat, setChat] = useState(null)  // null: not loaded; {error}; {messages}
  const loadChat = () => { if (!chat) orderApi.transcript(o.id).then(setChat).catch((e) => setChat({ error: e.message })) }
  const lines = o.lines.filter((l) => !l.free)
  const voice = chat?.messages?.some((m) => m.voice)
  return (
    <Fold title="How the AI read this order">
      <ul className="ai-read">{lines.map((l) => {
        const i = o.lines.indexOf(l)
        const [b, tone] = basis(l)
        const c = confidence(l)
        return (
          <li key={i}>
            <div className="ai-row"><span className="said">"{l.said || l.phrase}"</span> <span aria-hidden="true">→</span>{' '}
              {l.sku ? <button type="button" className="link" onClick={() => onProduct(i)}>{products[l.sku]?.name || l.sku}</button> : <b>no match yet</b>}
              <span className={'chip ' + tone}>{b}</span>{l.removed && <span className="chip mute">Removed</span>}</div>
            <small className="ai-why">{c && <><b>{c.value}</b> · {c.text} </>}{l.cat_chk && <>Rule: {l.cat_chk}. </>}{l.src && <>Source: {l.src}.</>}</small>
          </li>)
      })}</ul>
      <p className="mute-note">{o.engine === 'AI model' ? 'The AI only reads the words. Prices, stock and credit always come from your catalogue and rules.' : `Read by: ${o.engine || 'rules'}. Words were matched to your catalogue, with no AI model.`}</p>
      <details className="raw" onToggle={(e) => e.currentTarget.open && loadChat()}><summary>Show raw</summary>
        <h4>Model output</h4>
        {o.raw_model_output ? <pre>{JSON.stringify(o.raw_model_output, null, 1)}</pre>
          : <p className="mute-note">No model output stored: this order was read by the rules engine.</p>}
        <h4>Chat transcript</h4>
        {!chat ? <p className="mute-note" role="status">Loading the chat…</p>
          : chat.error ? <p className="bad" role="alert">Couldn't load the chat: {chat.error}</p>
          : !chat.messages.length ? <p className="mute-note">No chat messages kept for this order.</p>
          : <ol className="transcript">{chat.messages.map((m, k) => (
            <li key={k} className={m.who}><b>{m.who === 'retailer' ? o.retailer_name : 'Bolo Order'}</b>{m.voice && <span className="chip mute"><Mic className="icon sm" aria-hidden="true" />voice</span>}
              <time>{when(m.at)}</time><span>{m.text}</span></li>))}</ol>}
        <p className="mute-note"><Mic className="icon sm" aria-hidden="true" /> {voice ? 'Voice notes are turned into text; the recording itself is not kept.' : 'No recording kept for this order.'}</p>
      </details>
    </Fold>
  )
}

// The order's history, oldest first, with who did each step.
export function History({ o, products }) {
  const items = historyOf(o, products)
  return (
    <Fold title={`History (${items.length})`}>
      {!items.length ? <p className="mute-note">No history yet.</p> : (
        <ol className="timeline">{items.map((a, k) => (
          <li key={k}><time dateTime={new Date(a.at).toISOString()}>{when(a.at)}</time>
            <span><b className="ev">{a.label}</b>{a.detail && a.detail !== a.label && <small className="ev-detail">{a.detail}</small>}</span>
            {a.by && <b className="by">{a.by}</b>}</li>))}</ol>)}
    </Fold>
  )
}
