import { BookOpen, CheckCheck, ChevronRight, Clock, IndianRupee, PhoneCall, ShieldAlert, Target, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { permsOf } from '../roles.js'
import { href, useRoute } from '../route.js'
import { Panel } from '../ui.jsx'
import { DEFS, VIEWS } from './insights/defs.js'
import InfoPop from './insights/InfoPop.jsx'
import { inr, periodText, useInsight } from './insights/data.js'
import { CallsView, CostView, CreditView, GoalView, LinesView, TimeView, WaitingView, WordsTable, WordView, WordsView, WORDS_EMPTY }
  from './insights/Views.jsx'
import './ops.css'
import './insights.css'

// Insights: three plain questions, each figure a door to the records behind it (#/insights?view=…).
// Every number here comes from GET /api/metrics; the drill-downs rebuild it from the records with the same rules.

// One clickable figure. The card opens the drill-down; the info button beside it explains the figure.
function Kpi({ k, Icon, value, sample, keep, est }) {
  return (
    <div className={'ikpi iq-card' + (est ? ' ikpi-est' : '')} data-k={k}>
      <a className="iq-card-link" href={href('insights', { ...keep, view: k })} aria-label={`${DEFS[k].title}: ${value}. See the records`}>
        <Icon className="icon" aria-hidden="true" />
        <b className="money">{value}</b>
        <span>{DEFS[k].title}{est && <span className="chip mute">estimate</span>}</span>
        {sample && <small className="iq-sample">{sample}</small>}
        <ChevronRight className="icon sm iq-go" aria-hidden="true" />
      </a>
      <span className="iq-info"><InfoPop k={k} /></span>
    </div>
  )
}

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

function Overview({ m, s, keep, aliases, retailers, products }) {
  const ns = m.north_star
  const lines = s?.lines
  const words = aliases.map((a) => ({ key: `${a.retailer_id}|${a.phrase}`, phrase: a.phrase, sku: a.sku, product: products[a.sku]?.name,
    retailer_id: a.retailer_id, retailer_name: retailers.find((r) => r.id === a.retailer_id)?.name || a.retailer_id,
    status: 'Approved by staff', approved_by: null, saved_at: a.at, uses: null }))
  const detailed = s?.words  // usage counts and who confirmed, from the records
  return (
    <>
      <p className="iq-period">{s ? periodText(s.period) : 'All orders so far'}. Every figure opens the records behind it.</p>

      <h2 className="iq-q">How much work is Bolo Order handling on its own?</h2>
      <div className="ns iq-ns" data-k="goal">
        <a className="iq-ns-link" href={href('insights', { ...keep, view: 'goal' })} aria-label={`Main goal: ${ns.label}, ${ns.value} of ${ns.total}, ${ns.share}%. See every order`}>
          <Target className="icon lg" aria-hidden="true" />
          <div><small>Main goal</small><b className="money">{ns.value} <em>of {ns.total}</em></b></div>
          <div className="ns-label">{ns.label}<span className="chip ok">{ns.share}%</span>
            <span className="iq-ns-go">See every order <ChevronRight className="icon sm" aria-hidden="true" /></span></div>
        </a>
        <span className="iq-info"><InfoPop k="goal" light /></span>
      </div>
      <div className="ikpis">
        <Kpi k="waiting" Icon={Clock} value={m.needs_review} keep={keep} sample="right now" />
        <Kpi k="credit" Icon={ShieldAlert} value={m.credit_flags} keep={keep} sample={`out of ${plural(m.orders, 'order')}`} />
        <Kpi k="calls" Icon={PhoneCall} value={m.open_callbacks} keep={keep} sample={s ? `open · ${plural(s.calls_total, 'request')} so far` : 'open'} />
      </div>

      <h2 className="iq-q">How well is it understanding my retailers?</h2>
      <div className="ikpis">
        <Kpi k="understood" Icon={CheckCheck} value={m.line_accuracy + '%'} keep={keep}
          sample={lines && `${lines.understood.value} of ${plural(lines.understood.total, 'line')}`} />
        <Kpi k="first-time" Icon={Zap} value={m.first_time_right + '%'} keep={keep}
          sample={lines && `${lines.first_time.value} of ${plural(lines.first_time.total, 'line')}`} />
        <Kpi k="words" Icon={BookOpen} value={m.learned_aliases} keep={keep} sample="saved after a staff correction" />
      </div>
      <div className="iq-words">
        <div className="iq-words-head">
          <h3>Shop words learned</h3><InfoPop k="words" />
          {words.length > 0 && <a className="button small ghost" href={href('insights', { ...keep, view: 'words' })}>See all {words.length}</a>}
        </div>
        {words.length ? <WordsTable rows={(detailed || words).slice(0, 5)} keep={keep} />
          : <div className="iq-empty"><BookOpen className="icon" aria-hidden="true" /><p>{WORDS_EMPTY}</p></div>}
      </div>

      <h2 className="iq-q">How much time and money is it saving?</h2>
      <p className="iq-est-note">These two are estimates: real counts multiplied by assumed rates. They are not audited savings.</p>
      <div className="ikpis">
        <Kpi k="time" Icon={Clock} est value={Math.round(m.minutes_saved) + ' min'} keep={keep}
          sample={`${plural(ns.value, 'order')} × ${m.minutes_per_manual_order} min each`} />
        <Kpi k="cost" Icon={IndianRupee} est value={inr(m.cost_per_order, 2)} keep={keep}
          sample={`${inr(m.cost_total, 2)} over ${plural(m.orders, 'order')}`} />
      </div>
      {s && (s.north_star.value !== ns.value || s.line_accuracy !== m.line_accuracy || s.learned_aliases !== m.learned_aliases) &&
        <p className="iq-note" role="status">New activity just came in; the lists are catching up.</p>}
    </>
  )
}

export default function Insights({ metrics, aliases, products, retailers }) {
  const route = useRoute()
  const { view: rawView, key, ...keep } = route.params  // keep any other param (a period, later) when going back
  const view = VIEWS.includes(rawView) ? rawView : null
  const back = href('insights', keep)
  const version = metrics ? JSON.stringify(metrics) : ''
  const summary = useInsight(view ? null : '', version)  // GET /api/insights: sample sizes for the cards
  const words = useInsight(view ? null : '/words', version)
  const [me, setMe] = useState(null)
  useEffect(() => { api.me().then(setMe).catch(() => setMe(null)) }, [])
  const canRemove = !!permsOf(me).override  // owner and manager: the server checks the same

  // Focus: into the drill-down title on open; back onto the figure that was opened on return.
  const last = useRef(null)
  useEffect(() => {
    if (view) { last.current = view === 'word' ? 'words' : view; setTimeout(() => document.querySelector('.iq-drill-title')?.focus(), 0) }
    else if (last.current) { const k = last.current; last.current = null; setTimeout(() => document.querySelector(`[data-k="${k}"] a`)?.focus(), 0) }
    window.scrollTo?.(0, 0)
  }, [view, key])

  if (!metrics) return <Panel><p className="empty">Loading insights…</p></Panel>
  const p = { back, keep, version }
  return (
    <Panel className="iq">
      {!view && <Overview m={metrics} s={summary.data && { ...summary.data, words: words.data?.rows }} keep={keep}
        aliases={aliases} retailers={retailers} products={products} />}
      {view === 'goal' && <GoalView {...p} />}
      {(view === 'understood' || view === 'first-time') && <LinesView k={view} {...p} key={view} />}
      {view === 'waiting' && <WaitingView {...p} />}
      {view === 'credit' && <CreditView {...p} />}
      {view === 'words' && <WordsView {...p} />}
      {view === 'word' && <WordView {...p} wkey={key} canRemove={canRemove} key={key} />}
      {view === 'calls' && <CallsView {...p} />}
      {view === 'time' && <TimeView {...p} />}
      {view === 'cost' && <CostView {...p} />}
    </Panel>
  )
}
