import {
  ArrowLeft, Bot, CheckCircle2, ChevronRight, Info, IndianRupee, Lock, MessageCircle, RotateCcw, Sparkles, Store, Target, Trash2,
} from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { api, rupee } from '../api.js'
import { useRoute } from '../route.js'
import { Panel } from '../ui.jsx'
import { agentsApi, sentNote, shortDate, to } from './agents/data.js'
import { Draft } from './Home.jsx'
import './shell.css'
import './agents.css'

const QUESTIONS = ['Who owes the most?', "What's running out?", "Which shops haven't ordered this week?", 'Who is due to reorder?', 'Show the latest orders']
const TOOL = {
  top_dues: 'Dues', low_stock: 'Stock', shops_not_ordered: 'Shops', orders_summary: 'Orders', recent_orders: 'Latest orders',
  reorder_due: 'Reorder rhythm', collections_due: 'Dues + UPI',
}
const NUMERIC = /^[₹\d.,%\s-]+$/
const HISTORY_KEY = 'boloCopilotHistory'
const HISTORY_MAX = 20

const loadHistory = () => { try { return JSON.parse(window.sessionStorage.getItem(HISTORY_KEY)) || [] } catch { return [] } }
const saveHistory = (h) => { try { window.sessionStorage.setItem(HISTORY_KEY, JSON.stringify(h)) } catch { /* private mode */ } }
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Shop names and order IDs in the answer become links to the shop or the order.
function Linked({ text, entities }) {
  const shops = entities?.shops || []
  const orders = entities?.orders || []
  const terms = [...shops.map((s) => s.name), ...orders].filter(Boolean).sort((a, b) => b.length - a.length)
  if (!text || !terms.length) return text || null
  const parts = text.split(new RegExp(`(${terms.map(escape).join('|')})`, 'g'))
  return parts.map((p, i) => {
    const shop = shops.find((s) => s.name === p)
    if (shop) return <a key={i} className="ln" href={to.shop(shop.id)}>{p}</a>
    if (orders.includes(p)) return <a key={i} className="ln" href={to.order(p)}>{p}</a>
    return <Fragment key={i}>{p}</Fragment>
  })
}

function Cell({ value, link }) {
  if (link?.shop) return <a className="ln" href={to.shop(link.shop)}>{value}</a>
  if (link?.order) return <a className="ln" href={to.order(link.order)}>{value}</a>
  return value
}

// The co-pilot's answer: one summary line, then a table whose shop names and order IDs open those pages.
function Result({ res }) {
  const cols = res.rows?.length ? Object.keys(res.rows[0]) : []
  const isNum = (c) => res.rows.every((r) => NUMERIC.test(String(r[c])))
  const payCol = (res.links || []).some((l) => l.payments)
  return (
    <div className="answer">
      <div className="steps">
        {res.engine === 'AI agent'
          ? <span className="chip info"><Sparkles className="icon sm" aria-hidden="true" />AI agent</span>
          : <span className="chip mute"><Bot className="icon sm" aria-hidden="true" />Rules</span>}
        {res.steps.map((s, i) => <span key={i} className="chip ok"><CheckCircle2 className="icon sm" aria-hidden="true" />{TOOL[s.tool] || s.tool}</span>)}
      </div>
      <p className="summary"><Linked text={res.summary || res.answer.split('\n')[0]} entities={res.entities} /></p>
      {cols.length > 0 ? (
        <div className="res-scroll">
          <table className="res-table"><thead><tr>{cols.map((c) => <th key={c} className={isNum(c) ? 'num' : ''}>{c}</th>)}
            {payCol && <th><span className="sr-only">Payment history</span></th>}</tr></thead>
            <tbody>{res.rows.map((r, i) => (
              <tr key={i}>{cols.map((c) => <td key={c} className={isNum(c) ? 'num' : ''}><Cell value={r[c]} link={res.links?.[i]?.[c]} /></td>)}
                {payCol && <td>{res.links?.[i]?.payments && <a className="ln" href={to.payments(res.links[i].payments)}>Payments</a>}</td>}</tr>))}
            </tbody></table>
        </div>
      ) : res.answer !== res.summary && <p className="text"><Linked text={res.answer} entities={res.entities} /></p>}
    </div>
  )
}

function Copilot() {
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState('')
  const [history, setHistory] = useState(loadHistory)
  useEffect(() => saveHistory(history), [history])

  const ask = async (text) => {
    const question = (text ?? q).trim()
    if (!question || busy) return
    setBusy(question)
    let item
    try { item = { q: question, res: await api.ask(question) } } catch (e) { item = { q: question, err: e.message } }
    setHistory((h) => [{ ...item, id: Date.now() }, ...h].slice(0, HISTORY_MAX))
    setQ(''); setBusy('')
  }

  return (
    <Panel>
      <div className="copilot-head"><span className="mark" aria-hidden="true"><Sparkles className="icon" /></span><h2>Co-pilot</h2>
        {history.length > 0 && <button type="button" className="small ghost clear-btn" onClick={() => setHistory([])}>
          <Trash2 className="icon sm" aria-hidden="true" />Clear</button>}</div>
      <p className="readonly"><Lock className="icon sm" aria-hidden="true" />Looks things up; never changes orders, prices or payments.</p>
      <form className="ask" onSubmit={(e) => { e.preventDefault(); ask() }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about dues, stock, orders or reorders" aria-label="Question for the co-pilot" maxLength={300} />
        <button className="p" disabled={!q.trim() || !!busy}>{busy ? 'Looking…' : 'Ask'}</button>
      </form>
      <div className="qs">{QUESTIONS.map((x) => <button key={x} type="button" className="small" disabled={!!busy} onClick={() => ask(x)}>{x}</button>)}</div>
      <div className="conv" aria-live="polite">
        {busy && <div className="turn pending"><p className="you">{busy}</p><p className="sub">Looking it up…</p></div>}
        {!busy && history.length === 0 && <p className="conv-empty">Ask a question, or pick one above. Answers stay here while you work.</p>}
        {history.map((h) => (
          <div className="turn" key={h.id}>
            <p className="you">{h.q}</p>
            {h.err ? <p className="bad" role="alert">{h.err}</p> : <Result res={h.res} />}
          </div>))}
      </div>
    </Panel>
  )
}

// A small "how is this decided" note that opens with a click or keyboard.
function InfoTip({ label, text }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="info-btn" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>
        <Info className="icon sm" aria-hidden="true" /></button>
      {open && <p className="rule-note">{text}</p>}
    </>
  )
}

// Opens WhatsApp with the message typed and logs the reminder. Asks first if one already went out in the last 24 hours.
function SendButton({ kind, rid, shop, draft, lastAt, label = 'Send', onSent, big }) {
  const note = sentNote(lastAt)
  const onClick = (e) => {
    if (note && !window.confirm(`A reminder already went to ${shop} ${note.replace('Sent ', '')}. Send again?`)) { e.preventDefault(); return }
    agentsApi.logReminder(rid, kind).then(() => onSent(rid, kind)).catch((x) => onSent(rid, kind, x.message))
  }
  return (
    <span className="send-wrap">
      {note && <span className="sent-note"><CheckCircle2 className="icon sm" aria-hidden="true" />{note}</span>}
      <a className={'button small btn-wa wa-link' + (big ? ' big' : '')} href={draft.link} target="_blank" rel="noreferrer" onClick={onClick}
        title="Opens WhatsApp with the message typed; edit it there before sending" aria-label={`${note ? 'Send again' : label} to ${shop} on WhatsApp`}>
        <MessageCircle className="icon sm" aria-hidden="true" />{note ? 'Send again' : label}</a>
    </span>
  )
}

const lastOrder = (r) => (r.last_order_id
  ? <a className="ln" href={to.order(r.last_order_id)}>{shortDate(r.last_order_at)}</a>
  : <span>{r.days_since} days ago, before using Bolo Order</span>)

function ReorderRow({ r, onSent, full }) {
  return (
    <li className="agent-row">
      <div className="who">
        <a className="shop-ln" href={to.shop(r.id)}>{r.shop}</a>
        <span className="why t-gold">{r.reason}</span>
        <span className="ag-meta">Last order: {lastOrder(r)} · Usually every {r.usual_every_days} days
          {full && r.items && <> · Usual items: {r.items}</>}</span>
        {r.context && <span className="chip bad ctx">{r.context}</span>}
        <span className="next-step">{r.suggested_action}</span>
      </div>
      <SendButton kind="reorder" rid={r.id} shop={r.shop} draft={r} lastAt={r.last_reminder_at} onSent={onSent} />
      <div className="msg"><Draft draft={r} /></div>
    </li>
  )
}

const TONE = { overdue: 'bad', near_limit: 'bad', high: 'gold', due: 'mute' }

function CollectionRow({ r, onSent, full }) {
  return (
    <li className="agent-row">
      <div className="who">
        <span className="title-line"><a className="shop-ln" href={to.shop(r.id)}>{r.shop}</a>
          <span className={'chip ' + TONE[r.category_key]}>{r.category}</span></span>
        <span className="ag-meta">
          <a className="ln money" href={to.dues(r.id)} title="Open the dues ledger">{rupee(r.dues)} due</a>
          {r.overdue > 0 && <> · <b className="t-bad">{rupee(r.overdue)} overdue</b></>}
          {' · '}<a className={'ln' + (r.near_limit ? ' t-bad' : '')} href={to.risk()} title="Open the credit risk list">Credit {r.credit_used_pct}% used</a>
          {full && <> · Limit {rupee(r.limit)} · Open orders {rupee(r.open)} · <a className="ln" href={to.payments(r.id)}>Payments</a></>}
        </span>
        {r.reorder_late_days != null && <span className="ag-meta">Also {r.reorder_late_days ? `${r.reorder_late_days} days late` : 'due'} to reorder
          {['overdue', 'near_limit'].includes(r.category_key) ? '; collect first.' : '.'}</span>}
        <span className="next-step">{r.suggested_action}</span>
      </div>
      <SendButton kind="collections" rid={r.id} shop={r.shop} draft={r} lastAt={r.last_reminder_at} onSent={onSent} />
      <div className="msg"><Draft draft={r} /></div>
    </li>
  )
}

function Column({ id, Icon, title, sub, rule, rows, empty, Row, onSent, full }) {
  return (
    <section className={'agent-col' + (full ? ' full' : '')} aria-label={title}>
      <div className="sec-head"><Icon className="icon" aria-hidden="true" />
        <h4>{full ? title : <a className="head-ln" href={to.view(id)}>{title}<span className="count">{rows.length}</span>
          <ChevronRight className="icon sm" aria-hidden="true" /></a>}</h4>
        {full && <span className="count">{rows.length}</span>}
        <InfoTip label={`How the ${title.toLowerCase()} decides`} text={rule} />
      </div>
      <p className="agent-sub">{sub}</p>
      {rows.length === 0 ? <p className="empty"><CheckCircle2 className="icon" aria-hidden="true" />{empty}</p> : (
        <ul className="agent-list">{rows.map((r) => <Row key={r.id} r={r} onSent={onSent} full={full} />)}</ul>)}
    </section>
  )
}

function NextActions({ items, rule, onSent }) {
  return (
    <section className="nba" aria-label="Next best actions">
      <div className="sec-head"><Target className="icon" aria-hidden="true" /><h4>Next best actions</h4><span className="count">{items.length}</span>
        <InfoTip label="How these are ranked" text={rule} /></div>
      {items.length === 0 ? <p className="empty"><CheckCircle2 className="icon" aria-hidden="true" />Nothing urgent. Every reminder that matters has gone out today.</p> : (
        <ol className="nba-list">{items.map((a, i) => (
          <li key={a.retailer_id} className="nba-item">
            <span className="rank" aria-hidden="true">{i + 1}</span>
            <div className="nba-body"><b>{a.title}</b><span>{a.why}</span></div>
            <div className="nba-acts">
              <SendButton kind={a.kind} rid={a.retailer_id} shop={a.shop} draft={a} label={a.button} onSent={onSent} big />
              <a className="ln shop-open" href={to.shop(a.retailer_id)}><Store className="icon sm" aria-hidden="true" />Open shop</a>
            </div>
          </li>))}
        </ol>)}
    </section>
  )
}

const COLUMNS = {
  reorder: { Icon: RotateCcw, title: 'Reorder agent', key: 'reorder', Row: ReorderRow, empty: 'Every shop ordered on time.',
    sub: 'Shops later than their usual order. A reminder is ready in their language.' },
  collections: { Icon: IndianRupee, title: 'Collections helper', key: 'collections', Row: CollectionRow, empty: 'No dues right now.',
    sub: 'Shops with money due, most urgent first. A polite reminder with your UPI is ready.' },
}

// Distributor agents. They look and suggest; staff approve and press send. Nothing changes orders or money.
export default function Agents({ tick }) {
  const { params } = useRoute()
  const view = COLUMNS[params.view] ? params.view : null
  const [board, setBoard] = useState(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState(null)

  const load = useCallback(() => agentsApi.board().then((b) => {
    if (!Array.isArray(b?.reorder) || !Array.isArray(b?.collections)) throw new Error('The agents could not load. Please try again.')
    setBoard(b); setErr('')
  }).catch((e) => setErr(e.message)), [])
  useEffect(() => { load() }, [tick, load])

  const onSent = useCallback((rid, kind, failed) => {
    if (failed) { setNote({ bad: true, text: `WhatsApp opened, but the reminder wasn't logged: ${failed}` }); return }
    const at = new Date().toISOString()
    const mark = (rows) => rows.map((r) => (r.id === rid ? { ...r, last_reminder_at: at } : r))
    setBoard((b) => b && { ...b, [kind]: mark(b[kind]) })  // show "Sent today" at once, then refresh the ranking
    setNote(null)
    load()
  }, [load])

  const cols = useMemo(() => Object.entries(COLUMNS).map(([id, c]) => ({ id, ...c, rows: board?.[c.key] || [], rule: board?.rules?.[id] || '' })), [board])

  const lists = !board ? (err ? <Panel><p className="bad" role="alert">{err}</p><button type="button" className="small" onClick={load}>Try again</button></Panel>
    : <Panel><p className="sub">Loading the agents…</p></Panel>) : null

  if (view) {
    const c = cols.find((x) => x.id === view)
    return (
      <div className="agents">
        <a className="back-ln" href={to.view()}><ArrowLeft className="icon sm" aria-hidden="true" />Back to agents</a>
        {note && <p className={note.bad ? 'bad' : 'sub'} role="alert">{note.text}</p>}
        {lists || <Column {...c} onSent={onSent} full />}
      </div>
    )
  }

  return (
    <div className="agents">
      <div className="agents-top">
        <Copilot />
        {board ? <NextActions items={board.next_actions || []} rule={board.rules?.next_actions || ''} onSent={onSent} /> : lists}
      </div>
      {note && <p className={note.bad ? 'bad' : 'sub'} role="alert">{note.text}</p>}
      {board && err && <p className="bad" role="alert">{err}</p>}
      {board && <div className="agent-cols">{cols.map((c) => <Column key={c.id} {...c} onSent={onSent} />)}</div>}
    </div>
  )
}

