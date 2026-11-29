import { BookOpen, Box, CheckCheck, ChevronRight, Clock, Coins, Hand, IndianRupee, PhoneCall, ShieldAlert, Target, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { permsOf } from '../roles.js'
import { href, useRoute } from '../route.js'
import { Panel } from '../ui.jsx'
import { DEFS, VIEWS } from './insights/defs.js'
import InfoPop from './insights/InfoPop.jsx'
import { hm, inr, periodDays, periodText, useInsight, withDays } from './insights/data.js'
import { PeriodSelect, Sparkline } from './insights/Parts.jsx'
import { CallsView, CostView, CreditView, GoalView, LinesView, TimeView, WaitingView, WordView, WordsView } from './insights/Views.jsx'
import './ops.css'
import './insights.css'

// Insights: the main goal, then three groups of figures; each figure is a door to the records behind it (#/insights?view=…).
// All time uses GET /api/metrics; a period (#/insights?period=7) uses GET /api/insights?days=7, which runs the same rules on that period.

// One clickable figure. The whole card opens the drill-down; the info button sits beside the link, not inside it.
function Kpi({ k, Icon, value, sample, keep, est }) {
  return (
    <div className={'ikpi iq-card' + (est ? ' ikpi-est' : '')} data-k={k}>
      <a className="iq-card-link" href={href('insights', { ...keep, view: k })} aria-label={`${DEFS[k].title}: ${value}${sample ? ', ' + sample : ''}. See the records`}>
        <Icon className="icon" aria-hidden="true" />
        <b className="money">{value}</b>
        <span className="iq-card-label">{DEFS[k].title}</span>
        {sample && <small className="iq-sample">{sample}</small>}
        <ChevronRight className="icon sm iq-go" aria-hidden="true" />
      </a>
      <span className="iq-info"><InfoPop k={k} /></span>
    </div>
  )
}

function Group({ Icon, title, note, children }) {
  return (
    <section className="iq-group" aria-label={title}>
      <h2 className="iq-q"><Icon className="icon" aria-hidden="true" />{title}{note && <small> {note}</small>}</h2>
      <div className="ikpis">{children}</div>
    </section>
  )
}

const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

function Overview({ m, s, series, keep, days }) {
  const ns = m.north_star
  const lines = s?.lines
  const ex = s?.word_examples || []
  const nsText = `${ns.value} of ${ns.total} · ${ns.share}%`
  return (
    <>
      <div className="ns iq-ns" data-k="goal">
        <a className="iq-ns-link" href={href('insights', { ...keep, view: 'goal' })} aria-label={`Main goal: Orders placed without manual help, ${nsText}. See every order`}>
          <Target className="icon lg" aria-hidden="true" />
          <div><small>Main goal</small><b className="money">{nsText}</b></div>
          <div className="ns-label">Orders placed without manual help</div>
          <Sparkline days={series?.days} />
        </a>
        <span className="iq-info"><InfoPop k="goal" light /></span>
      </div>
      <p className="iq-period">{s ? periodText(s.period) : 'All orders so far'}. Every figure opens the records behind it.</p>

      <Group Icon={Box} title="Operational performance">
        <Kpi k="goal" Icon={Hand} value={nsText} keep={keep} sample={ns.total ? `out of ${plural(ns.total, 'order')} counted` : 'no orders in this period'} />
        <Kpi k="waiting" Icon={Clock} value={m.needs_review} keep={keep} sample={days ? 'right now · placed in this period' : 'right now'} />
        <Kpi k="credit" Icon={ShieldAlert} value={m.credit_flags} keep={keep} sample={`out of ${plural(m.orders, 'order')}`} />
      </Group>
      <a className="iq-calls" data-k="calls" href={href('insights', { ...keep, view: 'calls' })}>
        <PhoneCall className="icon sm" aria-hidden="true" /><span>Shops asking for a call: <b>{m.open_callbacks} open</b>
          {s && <small> · {plural(s.calls_total, 'request')} in this period</small>}</span><ChevronRight className="icon sm" aria-hidden="true" /></a>

      <Group Icon={BookOpen} title="Retailer understanding">
        <Kpi k="understood" Icon={CheckCheck} value={m.line_accuracy + '%'} keep={keep}
          sample={lines && `${lines.understood.value} of ${plural(lines.understood.total, 'line')}`} />
        <Kpi k="first-time" Icon={Zap} value={m.first_time_right + '%'} keep={keep}
          sample={lines && `${lines.first_time.value} of ${plural(lines.first_time.total, 'line')}`} />
        <Kpi k="words" Icon={BookOpen} value={m.learned_aliases} keep={keep}
          sample={ex.length ? `e.g., ${ex.join(', ')}` : 'No shop words learned yet'} />
      </Group>

      <Group Icon={Coins} title="Business impact" note="(estimates)">
        <Kpi k="time" Icon={Clock} est value={hm(m.minutes_saved)} keep={keep}
          sample={`≈ ${m.minutes_per_manual_order} min per order · ${plural(ns.value, 'order')} without manual help`} />
        <Kpi k="cost" Icon={IndianRupee} est value={inr(m.cost_per_order, 2)} keep={keep}
          sample={`${inr(m.cost_total, 2)} over ${plural(m.orders, 'order')} · at configured rates`} />
      </Group>
      {!days && s && (s.north_star.value !== ns.value || s.line_accuracy !== m.line_accuracy || s.learned_aliases !== m.learned_aliases) &&
        <p className="iq-note" role="status">New activity just came in; the lists are catching up.</p>}
    </>
  )
}

export default function Insights({ metrics }) {
  const route = useRoute()
  const { view: rawView, key, ...keep } = route.params  // keep the period when going back
  const view = VIEWS.includes(rawView) ? rawView : null
  const days = periodDays(keep.period)
  const back = href('insights', keep)
  const version = metrics ? JSON.stringify(metrics) : ''
  const summary = useInsight(view ? null : withDays('', days), version)  // GET /api/insights: the period's figures and sample sizes
  const series = useInsight(view ? null : '/series?days=7', version)       // last 7 days, for the banner bars
  const [me, setMe] = useState(null)
  useEffect(() => { api.me().then(setMe).catch(() => setMe(null)) }, [])
  const canRemove = !!permsOf(me).override  // owner and manager: the server checks the same

  // Focus: into the drill-down title on open; back onto the figure that was opened on return.
  const last = useRef(null)
  useEffect(() => {
    if (view) { last.current = view === 'word' ? 'words' : view; setTimeout(() => document.querySelector('.iq-drill-title')?.focus(), 0) }
    else if (last.current) { const k = last.current; last.current = null; setTimeout(() => document.querySelector(`[data-k="${k}"] a, a[data-k="${k}"]`)?.focus(), 0) }
    window.scrollTo?.(0, 0)
  }, [view, key])

  if (!metrics) return <Panel><p className="empty">Loading insights…</p></Panel>
  const p = { back, keep, version, days }
  const m = days ? summary.data : metrics  // a period: every figure from the period; all time: the live metrics
  return (
    <Panel className="iq">
      {!view && <>
        <header className="iq-head">
          <div><h1>Insights</h1><p>How well is Bolo Order working for your business</p></div>
          <PeriodSelect />
        </header>
        {summary.error && <p className="iq-error" role="alert">{summary.error} <button type="button" className="small" onClick={summary.reload}>Try again</button></p>}
        {m ? <Overview m={m} s={summary.data} series={series.data} keep={keep} days={days} />
          : !summary.error && <p className="empty" aria-live="polite">Loading this period…</p>}
      </>}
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
