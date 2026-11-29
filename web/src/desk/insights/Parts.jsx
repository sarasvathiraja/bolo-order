import { ArrowDown, ArrowUp, CalendarDays, ChevronLeft, ChevronRight, Filter, Search } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { navigate, useRoute } from '../../route.js'
import { PERIODS, shortDay } from './data.js'

// Period picker: a native select (keyboard and screen reader friendly), kept in the address (#/insights?period=7).
export function PeriodSelect() {
  const { params } = useRoute()
  const id = useId()
  const value = ['1', '7', '30'].includes(params.period) ? params.period : ''
  return (
    <label className="iq-period-pick" htmlFor={id}>
      <CalendarDays className="icon sm" aria-hidden="true" />
      <span className="sr">Period</span>
      <select id={id} value={value} onChange={(e) => navigate('insights', { ...params, period: e.target.value || undefined })}>
        {PERIODS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
      </select>
    </label>
  )
}

// Small bars for the main goal banner: one bar per day that had orders (no bars for empty days, nothing invented).
export function Sparkline({ days }) {
  const pts = (days || []).filter((d) => d.total > 0)
  if (!pts.length) return null
  return (
    <div className="iq-spark" role="img" aria-label={'Daily share without manual help: ' + pts.map((d) => `${shortDay(d.date)} ${d.rate}%`).join(', ')}>
      {pts.map((d) => <span key={d.date} style={{ height: `${Math.max(8, d.rate)}%` }} title={`${shortDay(d.date)}: ${d.hands_free} of ${d.total} · ${d.rate}%`} />)}
    </div>
  )
}

// Change against the period before: only when that period had orders.
export function ChangeChip({ now, prev, days }) {
  if (!prev || !now?.total) return null
  const d = now.share - prev.share
  const Icon = d >= 0 ? ArrowUp : ArrowDown
  const span = days === 1 ? 'yesterday' : `previous ${days} days`
  return (
    <span className={'iq-change ' + (d > 0 ? 'up' : d < 0 ? 'down' : 'flat')}>
      <b><Icon className="icon sm" aria-hidden="true" />{d > 0 ? '+' : ''}{d} pp</b>
      <small>vs {span} ({prev.share}%)</small>
    </span>
  )
}

// Daily rate as a simple line chart. Days with no orders are skipped (no point is drawn for them).
export function TrendChart({ days, title }) {
  const pts = (days || []).filter((d) => d.total > 0)
  if (pts.length < 2) {
    return (
      <div className="iq-trend">
        <h3>{title}</h3>
        <p className="iq-note">{pts.length ? `Only one day with orders in this period (${shortDay(pts[0].date)}: ${pts[0].rate}%). A trend shows once there are two or more days.`
          : 'No orders in this period, so there is no trend yet.'}</p>
      </div>)
  }
  const W = 640, H = 180, L = 40, R = 24, T = 22, B = 26
  const lo = Math.max(0, Math.floor((Math.min(...pts.map((p) => p.rate)) - 10) / 20) * 20)
  const x = (i) => L + (i * (W - L - R)) / (pts.length - 1)
  const y = (v) => T + ((100 - v) * (H - T - B)) / (100 - lo || 1)
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.rate)}`).join(' ')
  const ticks = [lo, (lo + 100) / 2, 100]
  const last = pts[pts.length - 1]
  const every = Math.ceil(pts.length / 7)
  return (
    <div className="iq-trend">
      <h3>{title}</h3>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ` + pts.map((p) => `${shortDay(p.date)} ${p.rate}%`).join(', ')}>
        <defs><linearGradient id="iqfill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#0e5f37" stopOpacity=".16" /><stop offset="1" stopColor="#0e5f37" stopOpacity="0" /></linearGradient></defs>
        {ticks.map((t) => <g key={t}><line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" /><text x={L - 6} y={y(t) + 4} textAnchor="end">{t}%</text></g>)}
        <path d={`${line} L${x(pts.length - 1)},${H - B} L${x(0)},${H - B} Z`} fill="url(#iqfill)" />
        <path d={line} className="ln" />
        {pts.map((p, i) => <circle key={p.date} cx={x(i)} cy={y(p.rate)} r="4"><title>{`${shortDay(p.date)}: ${p.hands_free} of ${p.total} · ${p.rate}%`}</title></circle>)}
        {pts.map((p, i) => (i % every === 0 || i === pts.length - 1) && <text key={'d' + p.date} x={x(i)} y={H - 6} textAnchor="middle">{shortDay(p.date)}</text>)}
        <g transform={`translate(${Math.min(x(pts.length - 1), W - R - 20)},${y(last.rate) - 20})`}>
          <rect x="-20" y="-11" width="40" height="20" rx="6" className="tag" /><text y="4" textAnchor="middle" className="tag-t">{last.rate}%</text>
        </g>
      </svg>
    </div>
  )
}

function pages(n, cur) {
  if (n <= 7) return [...Array(n)].map((_, i) => i + 1)
  const s = new Set([1, n, cur - 1, cur, cur + 1].filter((p) => p >= 1 && p <= n))
  const out = []
  ;[...s].sort((a, b) => a - b).forEach((p, i, a) => { if (i && p - a[i - 1] > 1) out.push('…' + p); out.push(p) })
  return out
}

// A records table: title with count, search, one filter, paging (10 a page).
// columns: [{ key, label, cell(row), n (numeric) }]; filters: [{ value, label, test(row) }]; text(row) is what search looks in.
export function Records({ noun, rows, columns, filters, text, rowKey, empty, none = 'Nothing matches. Try another search or filter.', caption, size = 10, initial }) {
  const [q, setQ] = useState('')
  const [f, setF] = useState(initial || filters?.[0]?.value || 'all')
  const [page, setPage] = useState(1)
  const fid = useId()
  const shown = useMemo(() => {
    const t = filters?.find((x) => x.value === f)?.test
    const s = q.trim().toLowerCase()
    return rows.filter((r) => (!t || t(r)) && (!s || text(r).toLowerCase().includes(s)))
  }, [rows, f, q, filters, text])
  if (!rows.length) return <div className="iq-records">{empty}</div>
  const n = Math.max(1, Math.ceil(shown.length / size))
  const p = Math.min(page, n)
  const slice = shown.slice((p - 1) * size, p * size)
  return (
    <section className="iq-records" aria-label={`${noun} (${shown.length})`}>
      <div className="iq-records-head">
        <h3>{noun} <span>({shown.length})</span></h3>
        <label className="iq-search"><Search className="icon sm" aria-hidden="true" /><span className="sr">Search {noun.toLowerCase()}</span>
          <input type="search" placeholder="Search order or shop…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} /></label>
        {filters && <label className="iq-filter" htmlFor={fid}><Filter className="icon sm" aria-hidden="true" /><span className="sr">Filter</span>
          <select id={fid} value={f} onChange={(e) => { setF(e.target.value); setPage(1) }}>
            {filters.map((x) => <option key={x.value} value={x.value}>{x.label} ({rows.filter((r) => !x.test || x.test(r)).length})</option>)}
          </select></label>}
      </div>
      {slice.length ? <div className="scroll"><table className="t iq-t">
        {caption && <caption className="sr">{caption}</caption>}
        <thead><tr>{columns.map((c) => <th key={c.key} className={c.n ? 'n' : ''}>{c.label}</th>)}</tr></thead>
        <tbody>{slice.map((r) => <tr key={rowKey(r)}>{columns.map((c) => <td key={c.key} className={c.n ? 'n money' : ''}>{c.cell(r)}</td>)}</tr>)}</tbody>
      </table></div> : <p className="iq-note iq-none">{none}</p>}
      {shown.length > 0 && <nav className="iq-pages" aria-label={`${noun} pages`}>
        <span>Showing {(p - 1) * size + 1}–{Math.min(p * size, shown.length)} of {shown.length}</span>
        {n > 1 && <span className="iq-page-btns">
          <button type="button" className="small ghost" aria-label="Previous page" disabled={p === 1} onClick={() => setPage(p - 1)}><ChevronLeft className="icon sm" aria-hidden="true" /></button>
          {pages(n, p).map((x) => typeof x === 'string' ? <span key={x} className="iq-gap">…</span>
            : <button key={x} type="button" className="small ghost" aria-current={x === p ? 'page' : undefined} aria-label={`Page ${x}`} onClick={() => setPage(x)}>{x}</button>)}
          <button type="button" className="small ghost" aria-label="Next page" disabled={p === n} onClick={() => setPage(p + 1)}><ChevronRight className="icon sm" aria-hidden="true" /></button>
        </span>}
      </nav>}
    </section>
  )
}
