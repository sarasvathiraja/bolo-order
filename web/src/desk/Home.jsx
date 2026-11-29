import {
  AlertTriangle, ArrowRight, CheckCircle2, ChevronDown, ChevronUp, Clock, Gauge, IndianRupee, Info, MessageCircle,
  Phone, PhoneCall, RotateCcw, Search, ShieldAlert, ShoppingBag, ShoppingCart, Store, Wallet,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../api.js'
import { langTag } from '../i18n.js'
import { Panel } from '../ui.jsx'
import { permsOf } from '../roles.js'
import { href } from '../route.js'
import { RecordPayment as PaymentForm, WhatsAppLink } from './money-ui.jsx'
import Overview from './Overview.jsx'
import './shell.css'

// "Today": each person's own home, built by the server around their role. This file only renders it.

// One icon per KPI, picked from its label (the server owns the wording).
const KPI_ICONS = [
  [/override/i, ShieldAlert], [/decision/i, AlertTriangle], [/collected/i, Wallet], [/near|limit/i, Gauge],
  [/dues|collect/i, IndianRupee], [/review/i, Clock], [/match/i, Search], [/call/i, Phone], [/ready/i, CheckCircle2],
  [/reorder/i, RotateCcw], [/shops/i, Store], [/order/i, ShoppingBag],
]
const kpiIcon = (label) => (KPI_ICONS.find(([rx]) => rx.test(label)) || [null, ShoppingBag])[1]
const SHOW = 3  // long lists start with the top three

function Kpis({ kpis }) {
  if (!kpis?.length) return null
  return (
    <div className="kpis-row">{kpis.map((k) => {
      const Icon = kpiIcon(k.label)
        const body = <><span className="kpi-icon" aria-hidden="true"><Icon className="icon" /></span>
          <b className="hero-num money">{k.value}</b><span>{k.label}</span>{k.link && <ArrowRight className="icon sm kpi-go" aria-hidden="true" />}</>
        return k.link
          ? <a key={k.label} href={href(k.link.split('?')[0], Object.fromEntries(new URLSearchParams(k.link.split('?')[1] || '')))}
            className={'kpi kpi-link' + (k.tone ? ' t-' + k.tone : '')} title={k.note || undefined} aria-label={`${k.label}: ${k.value}. Open`}>{body}</a>
          : <div key={k.label} className={'kpi' + (k.tone ? ' t-' + k.tone : '')} title={k.note || undefined}>{body}</div>
    })}
    </div>
  )
}

const KIND = { reorder: 'reorder' }  // which reminder a section's WhatsApp sends (default: payment reminder)

function Action({ a, item, sid, onOpenOrder, onOrderForShop, onDone }) {
  if (a.kind === 'open_order') {
    return <button className="small p" onClick={() => onOpenOrder?.(a.order_id)}>{a.label}<ArrowRight className="icon sm" aria-hidden="true" /></button>
  }
  if (a.kind === 'whatsapp') return <WhatsAppLink link={a.link} rid={item.retailer_id} kind={KIND[sid] || 'collections'} />
  if (a.kind === 'order_for_shop') {
    return <button className="small" onClick={() => onOrderForShop?.(a.retailer_id)}><ShoppingCart className="icon sm" aria-hidden="true" />Take order</button>
  }
  if (a.kind === 'record_payment') return <PaymentForm rid={a.retailer_id} shop={item.title} hint={a.amount_hint} onDone={onDone} />
  if (a.kind === 'resolve_call') {
    return <button className="small" onClick={async () => {
      try { await api.resolveHandoff(a.handoff_id); onDone('Marked as called.') } catch (x) { onDone(x.message, true) }
    }}><PhoneCall className="icon sm" aria-hidden="true" />{a.label}</button>
  }
  return null
}

// A drafted message: one line until opened, so the list stays short.
export function Draft({ draft }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={'draft-box' + (open ? '' : ' closed')}>
      <p className="draft" lang={langTag(draft.text, draft.lang)}>{draft.text}</p>
      <button type="button" className="draft-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronUp className="icon sm" aria-hidden="true" /> : <ChevronDown className="icon sm" aria-hidden="true" />}{open ? 'Hide' : 'Preview'}
      </button>
    </div>
  )
}

// A card opens the shop's details; its own buttons, links and forms do their own thing.
const INNER = 'a, button, input, select, textarea, form, label, summary'
function Item({ item, sid, ...handlers }) {
  const hero = (item.chips || []).some((c) => c.tone === 'bad') && item.actions?.some((a) => a.kind === 'open_order')
  const open = item.retailer_id && handlers.onOpenShop ? () => handlers.onOpenShop(item.retailer_id) : null
  return (
    <li className={'card home-card' + (hero ? ' hero' : '') + (open ? ' clickable' : '')}
      {...(open ? { tabIndex: 0, role: 'link', 'aria-label': `${item.title}: open shop details`,
        onClick: (e) => { if (!e.target.closest(INNER)) open() },
        onKeyDown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open() } } : {})}>
      <div className="row"><b>{item.title}</b>
        <span className="chips">{(item.chips || []).map((c) => <span key={c.text} className={'chip ' + (c.tone === 'warn' ? 'gold' : c.tone || 'mute')}>{c.text}</span>)}</span></div>
      {item.subtitle && <small>{item.subtitle}</small>}
      {(item.lines || []).map((x, i) => <p key={i}>{x}</p>)}
      {item.draft && <Draft draft={item.draft} />}
      {item.actions?.length > 0 && <div className="acts">{item.actions.map((a, i) => <Action key={i} a={a} item={item} sid={sid} {...handlers} />)}</div>}
    </li>
  )
}

function Section({ s, handlers }) {
  const [all, setAll] = useState(false)
  const items = all ? s.items : s.items.slice(0, SHOW)
  return (
    <section className="sec" aria-label={s.title}>
      <div className="sec-head"><h4>{s.title}</h4>{s.items.length > 0 && <span className="count">{s.items.length}</span>}
        {s.sub && <span className="info-tip" title={s.sub}><Info className="icon sm" aria-label={s.sub} /></span>}</div>
      {s.items.length === 0 ? <p className="empty"><CheckCircle2 className="icon" aria-hidden="true" />{s.empty}</p>
        : <ul className="home-list">{items.map((it, i) => <Item key={i} item={it} sid={s.id} {...handlers} />)}</ul>}
      {s.items.length > SHOW && (
        <button type="button" className="more-btn" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${s.items.length}`}</button>)}
    </section>
  )
}

export default function Home({ tick, onOpenOrder, onOrderForShop, onOpenShop, go, me }) {
  const [home, setHome] = useState(null)
  const [err, setErr] = useState('')
  const [note, setNote] = useState(null)
  const load = () => api.home().then((h) => { setHome(h); setErr('') }).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [tick])
  useEffect(() => { const t = setInterval(load, 10000); return () => clearInterval(t) }, [])
  const onDone = (text, bad = false) => { setNote({ text, bad }); load() }

  if (err && !home) return <Panel><p className="bad" role="alert">{err}</p></Panel>
  if (!home) return <Panel><p className="sub">Loading your day…</p></Panel>
  const handlers = { onOpenOrder, onOrderForShop, onOpenShop, onDone }
  return (
    <div className="home">
      <div className="home-head"><h3>{home.title}</h3></div>
      <Kpis kpis={home.kpis} />
      {note && <p className={note.bad ? 'bad' : 'sub'} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
      {err && <p className="bad" role="alert">{err}</p>}
      {home.sections.map((s) => <Section key={s.id} s={s} handlers={handlers} />)}
      {home.more && <Overview more={home.more} go={go} onOpenShop={onOpenShop} perms={permsOf(me)} />}
    </div>
  )
}
