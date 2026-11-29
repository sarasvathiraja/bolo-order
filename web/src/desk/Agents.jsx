import {
  ArrowLeft, ArrowRight, Bot, CheckCircle2, ChevronRight, Clock, Copy, EllipsisVertical, Eye, EyeOff, FileText, Gauge, IndianRupee, Info, Lock,
  MessageCircle, Mic, Package, RotateCcw, Search, SendHorizontal, ShoppingCart, Sparkles, Store, Target, Trash2, TriangleAlert, Wallet, X,
} from 'lucide-react'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, rupee } from '../api.js'
import { useRoute } from '../route.js'
import { agentsApi, sentNote, to } from './agents/data.js'
import { CreditBar } from './money-ui.jsx'
import { langTag } from '../i18n.js'
import './shell.css'
import './agents.css'

const QUESTIONS = [['Who owes the most?', IndianRupee], ["What's running out?", Package], ['Who is due to reorder?', RotateCcw],
  ['Show latest orders', FileText]]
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

// Bolo's answer: one summary line, then a table whose shop names and order IDs open those pages.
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

export function Copilot({ onClose }) {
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

  const turns = history  // newest question first
  return (
    <section className="ag-card copilot-hero ask-bolo" id="ask-bolo" aria-labelledby="ask-bolo-h">
      <div className="copilot-head"><span className="mark" aria-hidden="true"><Sparkles className="icon" /></span>
        <div><h3 id="ask-bolo-h">Ask Bolo <span className="assist-name">Bolo Business Assistant</span></h3>
          <p className="agent-sub">Ask anything about your business. Bolo finds the answer.</p></div>
        {history.length > 0 && <button type="button" className="small ghost clear-btn" onClick={() => setHistory([])}>
          <Trash2 className="icon sm" aria-hidden="true" />Clear</button>}
        {onClose && <button type="button" className="small ghost bolo-close" onClick={onClose} aria-label="Close Ask Bolo"><X className="icon sm" /></button>}</div>
      <form className="ask" onSubmit={(e) => { e.preventDefault(); ask() }}>
        <Mic className="icon ask-mic" aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about shops, orders, stock, reorders or collections…"
          aria-label="Question for Bolo Business Assistant" maxLength={300} />
        <button className="p send-round" disabled={!q.trim() || !!busy} aria-label={busy ? 'Looking it up' : 'Ask'} title="Ask">
          <SendHorizontal className="icon sm" aria-hidden="true" /></button>
      </form>
      <div className="qs">{QUESTIONS.map(([x, Icon]) => <button key={x} type="button" disabled={!!busy} onClick={() => ask(x)}>
        <Icon className="icon sm" aria-hidden="true" />{x}</button>)}</div>
      {(busy || history.length > 0) && <div className="conv" aria-live="polite">
        {busy && <div className="turn pending"><p className="you">{busy}</p><p className="sub">Looking it up…</p></div>}
        {turns.map((h) => (
          <div className="turn" key={h.id}>
            <p className="you">{h.q}</p>
            <div className="bot"><span className="bot-ic" aria-hidden="true"><Sparkles className="icon sm" /></span>
              {h.err ? <p className="bad" role="alert">{h.err}</p> : <Result res={h.res} />}</div>
          </div>))}
      </div>}
      <p className="readonly"><Lock className="icon sm" aria-hidden="true" />Looks things up; never changes orders, prices or payments.</p>
    </section>
  )
}

// A small "how is this decided" note that opens with a click or keyboard.
function InfoTip({ label, text }) {
  const [open, setOpen] = useState(false)
  if (!text) return null
  return (
    <>
      <button type="button" className="info-btn" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>
        <Info className="icon sm" aria-hidden="true" /></button>
      {open && <p className="rule-note">{text}</p>}
    </>
  )
}

// Opens WhatsApp with the message typed and logs the reminder. Asks first if one already went out in the last 24 hours.
function SendButton({ kind, rid, shop, draft, lastAt, label = 'Send reminder', onSent }) {
  const note = sentNote(lastAt)
  const onClick = (e) => {
    if (note && !window.confirm(`A reminder already went to ${shop} ${note.replace('Sent ', '')}. Send again?`)) { e.preventDefault(); return }
    agentsApi.logReminder(rid, kind).then(() => onSent(rid, kind)).catch((x) => onSent(rid, kind, x.message))
  }
  return (
    <span className="send-wrap">
      <a className="button small btn-wa wa-link" href={draft.link} target="_blank" rel="noreferrer" onClick={onClick}
        title={note ? `${note}. Opens WhatsApp again with the message typed` : 'Opens WhatsApp with the message typed; edit it there before sending'}
        aria-label={`${note ? 'Send again' : label} to ${shop} on WhatsApp`}>
        <MessageCircle className="icon sm" aria-hidden="true" />{note ? 'Send again' : label}</a>
      {note && <span className="sent-note"><CheckCircle2 className="icon sm" aria-hidden="true" />{note}</span>}
    </span>
  )
}

function PreviewBtn({ open, onClick, id }) {
  return <button type="button" className="small ghost prev-btn" aria-expanded={open} aria-controls={id} onClick={onClick}>
    {open ? <EyeOff className="icon sm" aria-hidden="true" /> : <Eye className="icon sm" aria-hidden="true" />}{open ? 'Hide' : 'Preview'}</button>
}

function Message({ r, id, open }) {
  return <div className="msg-preview" id={id} hidden={!open}>
    <p className="draft" lang={langTag(r.text, r.lang)}>{r.text}</p>
    <small>Opens in your WhatsApp with this typed. You can edit it there before sending.</small></div>
}

// ---------- reorder and collections facts, shared by the cards and the full pages ----------
const DAY = 86400000
const longDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const ago = (n) => (n === 0 ? 'Today' : n === 1 ? 'Yesterday' : `${n} days ago`)
const daysLine = (r) => (r.status === 'due_soon' ? `Due in ${plural(r.due_in_days, 'day')}` : r.overdue_days ? `${plural(r.overdue_days, 'day')} late` : 'Due today')
const est = (v) => (v == null ? '—' : `≈ ${rupee(v)}`)
const itemsLine = (names = []) => (names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and '))

function StatusChip({ r }) {
  return r.status === 'due_soon' ? <span className="chip gold">Due soon</span> : <span className="chip bad">Overdue</span>
}
const TONE = { overdue: 'bad', near_limit: 'bad', high: 'gold', due: 'mute' }
const SHORT = { overdue: 'Overdue payment', near_limit: 'Approaching limit', high: 'High outstanding', due: 'Payment due' }
const CatChip = ({ r }) => <span className={'chip ' + TONE[r.category_key]} title={r.category}>{SHORT[r.category_key] || r.category}</span>

function ShopIcon() { return <span className="shop-ic" aria-hidden="true"><Store className="icon sm" /></span> }

// ---------- overview: priority actions ----------
function PriorityActions({ items, rule, byId, onSent, title = 'What needs your attention' }) {
  return (
    <section className="ag-card nba" id="attention" aria-label={title}>
      <div className="card-head"><Target className="icon head-ic" aria-hidden="true" /><h3>{title}</h3>
        <span className="count-chip gold">{items.length} pending</span><InfoTip label="How these are ranked" text={rule} /></div>
      {items.length === 0 ? <p className="empty"><CheckCircle2 className="icon" aria-hidden="true" />Nothing urgent. Every reminder that matters has gone out today.</p> : (
        <ol className="nba-list">{items.map((a, i) => {
          const col = a.kind === 'collections', row = byId[a.kind]?.[a.retailer_id]
          const line = col ? a.title.replace(` from ${a.shop}`, '') : row ? `Reorder, ${daysLine(row).toLowerCase()}` : 'Reorder reminder'
          return (
            <li key={a.retailer_id} className="nba-item">
              <span className={'rank r' + Math.min(i + 1, 3)} aria-hidden="true">{i + 1}</span>
              <span className="kind-ic" aria-hidden="true">{col ? <Wallet className="icon sm" /> : <RotateCcw className="icon sm" />}</span>
              <div className="nba-body"><a className="shop-ln" href={to.shop(a.retailer_id)}>{a.shop}</a><span title={a.why}>{line}</span></div>
              <div className="nba-amt">
                {col ? <><b>{rupee(row?.dues ?? a.impact)} due</b>{row?.credit_used_pct != null && <CreditBar pct={row.credit_used_pct} />}</>
                  : <><b>{row?.estimated_order_value != null ? `≈ ${rupee(row.estimated_order_value)} order` : `≈ ${rupee(a.impact)} order`}</b>
                    {row && <span className="t-bad small-line">{daysLine(row)}</span>}</>}
              </div>
              <div className="nba-acts">
                <SendButton kind={a.kind} rid={a.retailer_id} shop={a.shop} draft={a} label={col ? 'Send reminder' : 'Send reorder'} onSent={onSent} />
                <a className="button small ghost" href={to.shop(a.retailer_id)}>Open shop</a>
              </div>
            </li>)
        })}
        </ol>)}
    </section>
  )
}

// ---------- overview: agent cards ----------
function CardRow({ r, kind, onSent }) {
  const [open, setOpen] = useState(false)
  const id = `msg-${kind}-${r.id}`
  return (
    <li className="card-row">
      <ShopIcon />
      <div className="cr-main">
        <span className="title-line"><a className="shop-ln" href={to.shop(r.id)}>{r.shop}</a>{kind === 'reorder' ? <StatusChip r={r} /> : <CatChip r={r} />}</span>
        {kind === 'reorder'
          ? <span className="ag-meta">Last order: {ago(r.days_since)}<i className="sep" aria-hidden="true">|</i>Usual: every {plural(r.usual_every_days, 'day')}</span>
          : <span className="ag-meta"><a className="ln" href={to.dues(r.id)}>{rupee(r.dues)} due</a><i className="sep" aria-hidden="true">|</i>{r.credit_used_pct ?? '—'}% credit used</span>}
      </div>
      <div className="cr-stat">{kind === 'reorder'
        ? <b className={r.status === 'due_soon' ? 't-ok' : 't-bad'}>{daysLine(r)}</b>
        : r.credit_used_pct != null ? <a href={to.risk()} className="bar-ln" title="Open the credit risk list"><CreditBar pct={r.credit_used_pct} /></a> : '—'}</div>
      <div className="cr-acts">
        <SendButton kind={kind} rid={r.id} shop={r.shop} draft={r} lastAt={r.last_reminder_at} onSent={onSent} />
        <PreviewBtn open={open} id={id} onClick={() => setOpen(!open)} />
      </div>
      <Message r={r} id={id} open={open} />
    </li>
  )
}

const SHOW = 3
function AgentCard({ kind, Icon, title, sub, rows, rule, empty, onSent, more }) {
  return (
    <section className="ag-card agent-card" aria-label={title}>
      <div className="card-head"><span className="big-ic" aria-hidden="true"><Icon className="icon" /></span>
        <div><h3><a className="head-ln" href={to.view(kind)}>{title}</a><span className="count-chip">{plural(rows.length, 'shop')}</span>
          <InfoTip label={`How the ${title} decides`} text={rule} /></h3><p className="agent-sub">{sub}</p>
          <p className="tagline" aria-label="Detect, recommend, prepare">Detect · Recommend · Prepare</p></div></div>
      {rows.length === 0 ? <p className="empty"><CheckCircle2 className="icon" aria-hidden="true" />{empty}</p>
        : <ul className="card-rows">{rows.slice(0, SHOW).map((r) => <CardRow key={r.id} r={r} kind={kind} onSent={onSent} />)}</ul>}
      <a className="view-all" href={to.view(kind)}>{more}{rows.length > SHOW ? ` (${rows.length})` : ''}<ArrowRight className="icon sm" aria-hidden="true" /></a>
    </section>
  )
}

// ---------- full pages ----------
function RowMenu({ r, onOrderForShop, onNote }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const away = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])
  const close = () => { setOpen(false); ref.current?.querySelector('.menu-btn')?.focus() }
  const copy = async () => {
    try { await navigator.clipboard.writeText(r.text); onNote(`Message for ${r.shop} copied.`) } catch { onNote('Could not copy. Use Preview and select the text.', true) }
    close()
  }
  return (
    <div className="row-menu" ref={ref} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); close() } }}>
      <button type="button" className="menu-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`More for ${r.shop}`}
        onClick={() => setOpen(!open)}><EllipsisVertical className="icon sm" aria-hidden="true" /></button>
      {open && <div className="menu" role="menu" ref={(m) => m?.querySelector('[role=menuitem]')?.focus()}>
        <a role="menuitem" href={to.shop(r.id)}><Store className="icon sm" aria-hidden="true" />Open shop</a>
        {onOrderForShop && <button type="button" role="menuitem" onClick={() => { close(); onOrderForShop(r.id) }}>
          <ShoppingCart className="icon sm" aria-hidden="true" />Take order for this shop</button>}
        <button type="button" role="menuitem" onClick={copy}><Copy className="icon sm" aria-hidden="true" />Copy message</button>
      </div>}
    </div>
  )
}

const VIEWS = {
  reorder: {
    Icon: RotateCcw, title: 'Reorder Agent', sub: 'Shops that are due to reorder based on their order pattern.', unit: 'shop',
    kpis: (rows) => {
      const priced = rows.filter((r) => r.estimated_order_value != null)
      return [
        { Icon: Store, label: 'Shops to reorder', value: rows.length, tone: 'ok' },
        { Icon: TriangleAlert, label: 'Overdue', value: rows.filter((r) => r.status === 'overdue').length, tone: 'bad' },
        { Icon: Clock, label: 'Due soon', value: rows.filter((r) => r.status === 'due_soon').length, tone: 'warn' },
        { Icon: ShoppingCart, label: 'Estimated order value', tone: 'info', sep: true, value: priced.length ? rupee(priced.reduce((s, r) => s + r.estimated_order_value, 0)) : '—',
          note: priced.length && priced.length < rows.length ? `${rows.length - priced.length} shop${rows.length - priced.length === 1 ? '' : 's'} not priced` : 'Usual items at today\'s prices' },
      ]
    },
    filters: [['all', 'All'], ['overdue', 'Overdue', (r) => r.status === 'overdue'], ['due_soon', 'Due soon', (r) => r.status === 'due_soon']],
    sorts: [['late', 'Days late', (a, b) => (b.status === 'overdue') - (a.status === 'overdue') || b.overdue_days - a.overdue_days || (a.due_in_days ?? 0) - (b.due_in_days ?? 0)],
      ['name', 'Shop name', (a, b) => a.shop.localeCompare(b.shop)],
      ['value', 'Order value', (a, b) => (b.estimated_order_value ?? -1) - (a.estimated_order_value ?? -1)]],
    cols: ['Shop', 'Last order', 'Usual frequency', 'Days status', 'Recommended action'],
    cells: (r) => [
      <td key="l"><span className="cell2"><b>{ago(r.days_since)}</b><small>{r.last_order_id
        ? <a className="ln" href={to.order(r.last_order_id)}>{longDate(r.last_order_at)}</a>
        : `${longDate(Date.now() - r.days_since * DAY)}, before using Bolo Order`}</small></span></td>,
      <td key="f">Every {plural(r.usual_every_days, 'day')}</td>,
      <td key="d"><span className="cell2"><StatusChip r={r} /><b className={r.status === 'due_soon' ? 't-ok' : 't-bad'}>{daysLine(r)}</b></span></td>,
      <td key="a" className="act-cell"><span className="cell2">
        <span>{r.status === 'due_soon' ? 'Prepare reorder' : 'Reorder your usual items'} ({est(r.estimated_order_value)})</span>
        {r.item_names?.length > 0 && <small title={r.items}>{itemsLine(r.item_names)}</small>}
        {r.context && <small className="t-bad">{r.context}</small>}</span></td>,
    ],
  },
  collections: {
    Icon: IndianRupee, title: 'Collections Agent', sub: 'Shops with outstanding dues or approaching their credit limit, most urgent first.', unit: 'shop',
    kpis: (rows) => [
      { Icon: Store, label: 'Shops with dues', value: rows.length, tone: 'ok' },
      { Icon: Wallet, label: 'Total due', value: rupee(rows.reduce((s, r) => s + r.dues, 0)), tone: 'info' },
      { Icon: TriangleAlert, label: 'Overdue amount', value: rupee(rows.reduce((s, r) => s + (r.overdue || 0), 0)), tone: 'bad' },
      { Icon: Gauge, label: 'Near credit limit', value: rows.filter((r) => r.near_limit).length, tone: 'warn', note: '80% or more used' },
    ],
    filters: [['all', 'All'], ...Object.entries(SHORT).map(([k, l]) => [k, l, (r) => r.category_key === k])],
    sorts: [['priority', 'Priority', () => 0], ['amount', 'Amount', (a, b) => b.dues - a.dues],
      ['credit', 'Credit used', (a, b) => (b.credit_used_pct ?? -1) - (a.credit_used_pct ?? -1)]],
    cols: ['Shop', 'Dues', 'Overdue', 'Credit used', 'Category', 'Suggested action'],
    cells: (r) => [
      <td key="d" className="num"><a className="ln money" href={to.dues(r.id)} title="Open the dues ledger">{rupee(r.dues)}</a></td>,
      <td key="o" className="num">{r.overdue > 0 ? <b className="t-bad">{rupee(r.overdue)}</b> : <span className="mute">None</span>}</td>,
      <td key="c">{r.credit_used_pct != null ? <a className="bar-ln" href={to.risk()} title="Open the credit risk list"><CreditBar pct={r.credit_used_pct} /></a> : '—'}</td>,
      <td key="k"><CatChip r={r} /></td>,
      <td key="a" className="act-cell"><span className="cell2"><span>{r.suggested_action}</span>
        {r.reorder_late_days != null && <small>Also {r.reorder_late_days ? `${plural(r.reorder_late_days, 'day')} late` : 'due'} to reorder</small>}</span></td>,
    ],
  },
}

function TableRow({ r, kind, cfg, onSent, onOrderForShop, onNote }) {
  const [open, setOpen] = useState(false)
  const id = `msg-full-${kind}-${r.id}`
  return (
    <>
      <tr className={open ? 'open' : ''}>
        <td><span className="shop-cell"><ShopIcon /><span className="cell2"><a className="shop-ln" href={to.shop(r.id)}>{r.shop}</a>
          {r.area && <small>{r.area}</small>}</span></span></td>
        {cfg.cells(r)}
        <td className="row-acts"><span>
          <SendButton kind={kind} rid={r.id} shop={r.shop} draft={r} lastAt={r.last_reminder_at} onSent={onSent} />
          <PreviewBtn open={open} id={id} onClick={() => setOpen(!open)} />
          <RowMenu r={r} onOrderForShop={onOrderForShop} onNote={onNote} /></span></td>
      </tr>
      <tr className="msg-row" hidden={!open}><td colSpan={cfg.cols.length + 1}><Message r={r} id={id} open={open} /></td></tr>
    </>
  )
}

function FullView({ kind, rows, rule, onSent, onOrderForShop, onNote }) {
  const cfg = VIEWS[kind]
  const [filter, setFilter] = useState('all')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState(cfg.sorts[0][0])
  const counts = Object.fromEntries(cfg.filters.map(([k, , fn]) => [k, fn ? rows.filter(fn).length : rows.length]))
  const shown = useMemo(() => {
    const fn = cfg.filters.find(([k]) => k === filter)?.[2]
    const needle = q.trim().toLowerCase()
    const cmp = (cfg.sorts.find(([k]) => k === sort) || cfg.sorts[0])[2]
    return rows.filter((r) => (!fn || fn(r)) && (!needle || `${r.shop} ${r.area || ''}`.toLowerCase().includes(needle))).sort(cmp)
  }, [rows, filter, q, sort, cfg])
  const { Icon } = cfg
  return (
    <div className="full-view">
      <nav className="crumbs" aria-label="Breadcrumb"><a className="back-ln" href={to.view()}><ArrowLeft className="icon sm" aria-hidden="true" />AI Team</a></nav>
      <div className="page-head"><span className="big-ic lg" aria-hidden="true"><Icon className="icon" /></span>
        <div><h2>{cfg.title}</h2><p className="agent-sub">{cfg.sub} <InfoTip label="How this list is decided" text={rule} /></p></div></div>
      <div className="ag-kpis">{cfg.kpis(rows).map((k) => (
        <div key={k.label} className={'ag-kpi t-' + k.tone + (k.sep ? ' sep' : '')}><span className="kpi-ic" aria-hidden="true"><k.Icon className="icon" /></span>
          <div><b>{k.value}</b><span>{k.label}</span>{k.note && <small>{k.note}</small>}</div></div>))}</div>
      <div className="tools">
        <span className="pills ag-pills" role="group" aria-label="Filter">{cfg.filters.filter(([k]) => k === 'all' || counts[k] > 0 || kind === 'reorder').map(([k, l]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} ({counts[k]})</button>))}</span>
        <label className="search"><Search className="icon sm" aria-hidden="true" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)}
          placeholder="Search shop…" aria-label="Search shop" /></label>
        <label className="sort">Sort by:<select value={sort} onChange={(e) => setSort(e.target.value)}>
          {cfg.sorts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      </div>
      <div className="ag-table-wrap">
        <table className="ag-table">
          <thead><tr>{cfg.cols.map((c) => <th key={c} className={['Dues', 'Overdue'].includes(c) ? 'num' : ''}>{c}</th>)}<th><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{shown.map((r) => <TableRow key={r.id} r={r} kind={kind} cfg={cfg} onSent={onSent} onOrderForShop={onOrderForShop} onNote={onNote} />)}</tbody>
        </table>
        {shown.length === 0 && <p className="empty"><CheckCircle2 className="icon" aria-hidden="true" />{rows.length ? 'No shop matches. Clear the search or filter.' : 'Nothing here right now.'}</p>}
        <p className="showing">{shown.length ? `Showing 1–${shown.length} of ${plural(shown.length, cfg.unit)}` : 'Showing 0 shops'}
          {shown.length !== rows.length && ` (${rows.length} in all)`}</p>
      </div>
    </div>
  )
}

// Distributor agents. They look and suggest; staff approve and press send. Nothing changes orders or money.
export default function Agents({ tick, onOrderForShop }) {
  const { params } = useRoute()
  const view = VIEWS[params.view] || params.view === 'actions' ? params.view : null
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
    const mark = (rows) => (rows || []).map((r) => (r.id === rid ? { ...r, last_reminder_at: at } : r))
    setBoard((b) => b && (kind === 'reorder' ? { ...b, reorder: mark(b.reorder), reorder_soon: mark(b.reorder_soon) } : { ...b, [kind]: mark(b[kind]) }))
    setNote(null)
    load()
  }, [load])
  const onNote = useCallback((text, bad = false) => setNote({ text, bad }), [])

  const lists = useMemo(() => ({
    reorder: [...(board?.reorder || []), ...(board?.reorder_soon || [])],
    collections: board?.collections || [],
  }), [board])
  const byId = useMemo(() => Object.fromEntries(Object.entries(lists).map(([k, rows]) => [k, Object.fromEntries(rows.map((r) => [r.id, r]))])), [lists])

  const loading = !board ? (err ? <div className="ag-card"><p className="bad" role="alert">{err}</p><button type="button" className="small" onClick={load}>Try again</button></div>
    : <div className="ag-card"><p className="sub">Loading the agents…</p></div>) : null
  const flash = note && <p className={'ag-note' + (note.bad ? ' bad' : '')} role={note.bad ? 'alert' : 'status'}>{note.text}</p>

  if (view) {
    return (
      <div className="agents">
        {flash}
        {loading || (view === 'actions' ? <div className="full-view">
          <nav className="crumbs" aria-label="Breadcrumb"><a className="back-ln" href={to.view()}><ArrowLeft className="icon sm" aria-hidden="true" />AI Team</a></nav>
          <PriorityActions title="Priority actions" items={board.next_actions || []} rule={board.rules?.next_actions} byId={byId} onSent={onSent} />
        </div> : <FullView key={view} kind={view} rows={lists[view]} rule={board.rules?.[view]} onSent={onSent} onOrderForShop={onOrderForShop} onNote={onNote} />)}
      </div>
    )
  }

  return (
    <div className="agents">
      <div className="page-title"><h2>AI Team</h2><p>Your AI team is watching orders, reorders and collections. You approve every action.</p></div>
      {flash}
      {board && err && <p className="bad" role="alert">{err}</p>}
      {board ? <>
        <nav className="ag-tiles" aria-label="Summary">
          {[['reorder', RotateCcw, lists.reorder.length, 'Reorders due'], ['collections', IndianRupee, lists.collections.length, 'Shops with dues'],
            ['actions', Target, (board.next_actions || []).length, 'Priority actions']].map(([k, Icon, n, label]) => (
            <a key={k} className={'ag-tile t-' + k} href={to.view(k)} aria-label={`${n} ${label}`}>
              <span className="tile-ic" aria-hidden="true"><Icon className="icon" /></span><b>{n}</b>
              <span className="tile-label">{label}<ChevronRight className="icon sm" aria-hidden="true" /></span></a>))}
        </nav>
        <PriorityActions items={board.next_actions || []} rule={board.rules?.next_actions} byId={byId} onSent={onSent} />
        <div className="agent-cols">
          <AgentCard kind="reorder" Icon={RotateCcw} title="Reorder Agent" sub="Shops that are due to reorder based on their order pattern"
            rows={lists.reorder} rule={board.rules?.reorder} empty="Every shop is on its usual rhythm." onSent={onSent} more="View all reorder recommendations" />
          <AgentCard kind="collections" Icon={IndianRupee} title="Collections Agent" sub="Shops with outstanding dues or approaching credit limit"
            rows={lists.collections} rule={board.rules?.collections} empty="No dues right now." onSent={onSent} more="View all collections" />
        </div>
      </> : loading}
    </div>
  )
}
