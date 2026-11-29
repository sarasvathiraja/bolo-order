import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { langTag } from '../i18n.js'
import { Panel } from '../ui.jsx'

// "Today": each person's own home, built by the server around their role. This file only renders it.

function Kpis({ kpis }) {
  if (!kpis?.length) return null
  return (
    <div className="kpis-row">{kpis.map((k) => (
      <div key={k.label} className={'kpi' + (k.tone ? ' t-' + k.tone : '')}>
        <b>{k.value}</b><span>{k.label}</span>{k.note && <small>{k.note}</small>}
      </div>))}
    </div>
  )
}

function RecordPayment({ action, onDone }) {
  const [amt, setAmt] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault(); setBusy(true)
    try { await api.recordPayment(action.retailer_id, Number(amt)); setAmt(''); onDone('Payment recorded. The retailer gets a receipt in their language.') }
    catch (x) { onDone(x.message, true) } finally { setBusy(false) }
  }
  return (
    <form className="pay-inline" onSubmit={submit}>
      <input type="number" min="1" step="1" inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value)}
        placeholder={action.amount_hint ? `₹ e.g. ${action.amount_hint}` : '₹ amount'} aria-label={`Amount received for ${action.label}`} />
      <button className="small p" disabled={!amt || busy}>{action.label || 'Record payment'}</button>
    </form>
  )
}

function Action({ a, onOpenOrder, onOrderForShop, onDone }) {
  if (a.kind === 'open_order') return <button className="small p" onClick={() => onOpenOrder?.(a.order_id)}>{a.label}</button>
  if (a.kind === 'whatsapp') return <a className="button small wa-link" href={a.link} target="_blank" rel="noreferrer">{a.label}</a>
  if (a.kind === 'order_for_shop') return <button className="small" onClick={() => onOrderForShop?.(a.retailer_id)}>{a.label}</button>
  if (a.kind === 'record_payment') return <RecordPayment action={a} onDone={onDone} />
  if (a.kind === 'resolve_call') {
    return <button className="small" onClick={async () => {
      try { await api.resolveHandoff(a.handoff_id); onDone('Marked as called.') } catch (x) { onDone(x.message, true) }
    }}>{a.label}</button>
  }
  return null
}

function Item({ item, ...handlers }) {
  return (
    <li className="home-card">
      <div className="row"><b>{item.title}</b>
        <span className="chips">{(item.chips || []).map((c) => <span key={c.text} className={'chip ' + (c.tone || 'mute')}>{c.text}</span>)}</span></div>
      {item.subtitle && <small>{item.subtitle}</small>}
      {(item.lines || []).map((x, i) => <p key={i}>{x}</p>)}
      {item.draft && <p className="draft" lang={langTag(item.draft.text, item.draft.lang)}>{item.draft.text}</p>}
      {item.actions?.length > 0 && <div className="acts">{item.actions.map((a, i) => <Action key={i} a={a} {...handlers} />)}</div>}
    </li>
  )
}

export default function Home({ tick, onOpenOrder, onOrderForShop }) {
  const [home, setHome] = useState(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState(null)
  const load = () => api.home().then((h) => { setHome(h); setErr('') }).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [tick])
  useEffect(() => { const t = setInterval(load, 10000); return () => clearInterval(t) }, [])
  const onDone = (text, bad = false) => { setNote({ text, bad }); load() }

  if (err && !home) return <Panel><p className="bad" role="alert">{err}</p></Panel>
  if (!home) return <Panel><p className="sub">Loading your day…</p></Panel>
  return (
    <div className="home">
      <div className="home-head"><h3>{home.title}</h3>{home.sub && <p className="sub">{home.sub}</p>}</div>
      <Kpis kpis={home.kpis} />
      {note && <p className={note.bad ? 'bad' : 'sub'} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
      {err && <p className="bad" role="alert">{err}</p>}
      {home.sections.map((s) => (
        <Panel key={s.id} title={s.title} sub={s.sub}>
          {s.items.length === 0 ? <p className="empty">{s.empty}</p>
            : <ul className="home-list">{s.items.map((it, i) => <Item key={i} item={it} onOpenOrder={onOpenOrder} onOrderForShop={onOrderForShop} onDone={onDone} />)}</ul>}
        </Panel>))}
    </div>
  )
}
