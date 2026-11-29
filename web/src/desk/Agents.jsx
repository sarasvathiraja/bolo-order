import { useEffect, useState } from 'react'
import { api, rupee } from '../api.js'
import { langTag } from '../i18n.js'
import { Panel } from '../ui.jsx'

const QUESTIONS = ['Who owes the most?', "What's running out?", "Which shops haven't ordered this week?", 'Who is due to reorder?']
const TOOL = { top_dues: 'Dues', low_stock: 'Stock', shops_not_ordered: 'Shops', orders_summary: 'Orders', reorder_due: 'Reorder rhythm', collections_due: 'Dues + UPI' }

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
      <Panel title="Co-pilot" sub="Ask in plain words. The AI picks read-only tools, looks up your data and answers. It can't change orders, prices or payments.">
        <form className="ask" onSubmit={(e) => { e.preventDefault(); ask() }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Who owes the most?" aria-label="Question for the co-pilot" maxLength={300} />
          <button className="p" disabled={!q.trim() || busy}>{busy ? 'Looking…' : 'Ask'}</button>
        </form>
        <div className="qs">{QUESTIONS.map((x) => <button key={x} type="button" className="small" onClick={() => ask(x)}>{x}</button>)}</div>
        {err && <p className="bad" role="alert">{err}</p>}
        {res && (
          <div className="answer" aria-live="polite">
            <div className="steps">
              <span className={'chip ' + (res.engine === 'AI agent' ? 'info' : 'mute')}>{res.engine === 'AI agent' ? 'AI agent' : 'Rules (no AI key)'}</span>
              {res.steps.map((s, i) => <span key={i} className="chip ok">✓ {TOOL[s.tool] || s.tool}</span>)}
            </div>
            <p>{res.answer}</p>
          </div>
        )}
      </Panel>

      <div className="agent-cols">
        <Panel title="Reorder agent" sub="Shops past their usual reorder day. Check the draft, then send it from your WhatsApp.">
          {reorder.length === 0 ? <p className="sub">No shop is past its usual reorder day.</p> : (
            <ul className="drafts">{reorder.map((r) => (
              <li key={r.id}>
                <div className="row"><b>{r.shop}</b><span className="chip warn">{r.days_since} days · usually {r.usual_every_days}</span></div>
                <p className="draft" lang={langTag(r.text, r.lang)}>{r.text}</p>
                <a className="button small wa-link" href={r.link} target="_blank" rel="noreferrer">Send on WhatsApp</a>
              </li>))}
            </ul>)}
        </Panel>
        <Panel title="Collections helper" sub="Shops with dues, highest first. A polite reminder with your UPI ID, in their language.">
          {dues.length === 0 ? <p className="sub">No dues right now.</p> : (
            <ul className="drafts">{dues.map((r) => (
              <li key={r.id}>
                <div className="row"><b>{r.shop}</b><span className={'chip ' + (r.near_limit ? 'bad' : 'mute')}>{rupee(r.dues)} · {r.credit_used_pct}% of credit</span></div>
                <p className="draft" lang={langTag(r.text, r.lang)}>{r.text}</p>
                <a className="button small wa-link" href={r.link} target="_blank" rel="noreferrer">Send on WhatsApp</a>
              </li>))}
            </ul>)}
        </Panel>
      </div>
      <p className="sub center">AI suggests · a person approves. Agents never place, change or bill an order.</p>
    </div>
  )
}
