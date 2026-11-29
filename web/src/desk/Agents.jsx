import { Bot, CheckCircle2, IndianRupee, Lock, MessageCircle, RotateCcw, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { Panel } from '../ui.jsx'
import { Draft } from './Home.jsx'
import './shell.css'

const QUESTIONS = ['Who owes the most?', "What's running out?", "Which shops haven't ordered this week?", 'Who is due to reorder?']
const TOOL = { top_dues: 'Dues', low_stock: 'Stock', shops_not_ordered: 'Shops', orders_summary: 'Orders', reorder_due: 'Reorder rhythm', collections_due: 'Dues + UPI' }
const NUMERIC = /^[₹\d.,%\s-]+$/

// The co-pilot's answer as a table, with one summary line on top.
function Result({ res }) {
  const cols = res.rows?.length ? Object.keys(res.rows[0]) : []
  const isNum = (c) => res.rows.every((r) => NUMERIC.test(String(r[c])))
  return (
    <div className="answer" aria-live="polite">
      <div className="steps">
        {res.engine === 'AI agent'
          ? <span className="chip info"><Sparkles className="icon sm" aria-hidden="true" />AI agent</span>
          : <span className="chip mute"><Bot className="icon sm" aria-hidden="true" />Rules</span>}
        {res.steps.map((s, i) => <span key={i} className="chip ok"><CheckCircle2 className="icon sm" aria-hidden="true" />{TOOL[s.tool] || s.tool}</span>)}
      </div>
      <p className="summary">{res.summary || res.answer.split('\n')[0]}</p>
      {cols.length > 0 ? (
        <table className="res-table"><thead><tr>{cols.map((c) => <th key={c} className={isNum(c) ? 'num' : ''}>{c}</th>)}</tr></thead>
          <tbody>{res.rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c} className={isNum(c) ? 'num' : ''}>{r[c]}</td>)}</tr>)}</tbody></table>
      ) : res.answer !== res.summary && <p className="text">{res.answer}</p>}
    </div>
  )
}

// One row per shop: who, why, and the send button. The message itself opens on demand.
function DraftCard({ title, why, tone, draft }) {
  return (
    <li className="agent-row">
      <div className="who"><b>{title}</b><span className={'why t-' + tone}>{why}</span></div>
      <a className="button small btn-wa wa-link" href={draft.link} target="_blank" rel="noreferrer"
        title="Opens WhatsApp with the message typed; edit it there before sending"><MessageCircle className="icon sm" aria-hidden="true" />Send</a>
      <div className="msg"><Draft draft={draft} /></div>
    </li>
  )
}

// Distributor agents. They look and suggest; staff approve and press send. Nothing changes orders or money.
export default function Agents({ tick }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [reorder, setReorder] = useState([])
  const [dues, setDues] = useState([])

  useEffect(() => {
    api.reorderDue().then(setReorder).catch(() => {})
    api.collectionsDue().then(setDues).catch(() => {})
  }, [tick])

  const ask = async (text) => {
    const question = (text ?? q).trim()
    if (!question || busy) return
    setQ(question); setBusy(true); setErr('')
    try { setRes(await api.ask(question)) } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="agents">
      <Panel>
        <div className="copilot-head"><span className="mark" aria-hidden="true"><Sparkles className="icon" /></span><h2>Co-pilot</h2></div>
        <p className="readonly"><Lock className="icon sm" aria-hidden="true" />Looks things up; never changes orders, prices or payments.</p>
        <form className="ask" onSubmit={(e) => { e.preventDefault(); ask() }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Who owes the most?" aria-label="Question for the co-pilot" maxLength={300} />
          <button className="p" disabled={!q.trim() || busy}>{busy ? 'Looking…' : 'Ask'}</button>
        </form>
        <div className="qs">{QUESTIONS.map((x) => <button key={x} type="button" className="small" onClick={() => ask(x)}>{x}</button>)}</div>
        {err && <p className="bad" role="alert">{err}</p>}
        {res && <Result res={res} />}
      </Panel>

      <div className="agent-cols">
        <section className="agent-col" aria-label="Reorder agent">
          <div className="sec-head"><RotateCcw className="icon" aria-hidden="true" /><h4>Reorder agent</h4><span className="count">{reorder.length}</span></div>
          <p className="agent-sub">Shops later than their usual order. A reminder is ready in their language.</p>
          {reorder.length === 0 ? <p className="empty"><CheckCircle2 className="icon" aria-hidden="true" />Every shop ordered on time.</p> : (
            <ul className="agent-list">{reorder.map((r) => (
              <DraftCard key={r.id} title={r.shop} why={`Last order ${r.days_since} days ago · usually every ${r.usual_every_days}`} tone="gold" draft={r} />))}
            </ul>)}
        </section>
        <section className="agent-col" aria-label="Collections helper">
          <div className="sec-head"><IndianRupee className="icon" aria-hidden="true" /><h4>Collections helper</h4><span className="count">{dues.length}</span></div>
          <p className="agent-sub">Shops with money due. A polite payment reminder with your UPI is ready.</p>
          {dues.length === 0 ? <p className="empty"><CheckCircle2 className="icon" aria-hidden="true" />No dues right now.</p> : (
            <ul className="agent-list">{dues.map((r) => (
              <DraftCard key={r.id} title={r.shop} why={`${rupee(r.dues)} due · ${r.credit_used_pct}% of credit used`} tone={r.near_limit ? 'bad' : 'gold'} draft={r} />))}
            </ul>)}
        </section>
      </div>
    </div>
  )
}
