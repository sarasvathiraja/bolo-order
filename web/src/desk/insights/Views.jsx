import { ArrowLeft, BookOpen, CheckCheck, CheckCircle2, CircleAlert, CircleHelp, Clock, Hand, IndianRupee, PhoneCall, RotateCw, ShieldAlert, Trash2, Zap } from 'lucide-react'
import { useState } from 'react'
import { href } from '../../route.js'
import { StatusChip } from '../../ui.jsx'
import { DEFS } from './defs.js'
import InfoPop from './InfoPop.jsx'
import { ChangeChip, PeriodSelect, Records, TrendChart } from './Parts.jsx'
import { hm, inr, insightsApi, periodText, rate, useInsight, waited, when, withDays } from './data.js'

const orderHref = (id) => href('orders', { show: 'all', id })
const shopHref = (rid) => href('shop/' + rid)
export const OrderLink = ({ id }) => <a className="iq-ref" href={orderHref(id)} aria-label={`Open order ${id}`}>{id}</a>
export const ShopLink = ({ id, name }) => <a className="shop-link" href={shopHref(id)}>{name}</a>

export const ICONS = { goal: Hand, waiting: Clock, credit: ShieldAlert, calls: PhoneCall, understood: CheckCheck, 'first-time': Zap, words: BookOpen,
  word: BookOpen, time: Clock, cost: IndianRupee }

// The frame every drill-down shares: back, period, refresh; icon, title, one-line meaning; the big value; then the records.
function Shell({ k, back, headline, sub, extra, data, error, loading, reload, children, title, defs }) {
  const d = { ...DEFS[k], ...defs }
  const Icon = ICONS[k]
  return (
    <div className="iq-drill">
      <div className="iq-bar">
        <a className="iq-back button ghost small" href={back}><ArrowLeft className="icon sm" aria-hidden="true" />Back to Insights</a>
        <span className="iq-bar-end">
          <PeriodSelect />
          <button type="button" className="small ghost iq-reload" onClick={reload} aria-label="Refresh this page" disabled={loading}>
            <RotateCw className={'icon sm' + (loading ? ' spin' : '')} aria-hidden="true" />Refresh</button>
        </span>
      </div>
      <div className="iq-drill-head">
        <span className={'iq-tile' + (d.kind === 'estimate' ? ' est' : '')}><Icon className="icon" aria-hidden="true" /></span>
        <div>
          <div className="iq-drill-titleline">
            <h2 tabIndex={-1} className="iq-drill-title">{title || d.title}</h2>
            <InfoPop k={k} />
            {d.kind === 'estimate' && <span className="chip warn">Estimate at assumed rates</span>}
          </div>
          <p className="iq-def">{d.def}</p>
        </div>
      </div>
      {error && <p className="iq-error" role="alert">{error} <button type="button" className="small" onClick={reload}>Try again</button></p>}
      {!data && !error && <p className="empty" aria-live="polite">Loading the records…</p>}
      {data && <>
        {headline != null && <div className="iq-value"><div><b className="money">{headline}</b>{sub && <span>{sub}</span>}
          <small className="iq-period">{periodText(data.period)}</small></div>{extra}</div>}
        {children}
        <p className="iq-limit"><small>Good to know: {d.limits}</small></p>
      </>}
    </div>
  )
}

function Empty({ children }) {
  return <div className="iq-empty"><CircleHelp className="icon" aria-hidden="true" /><p>{children}</p></div>
}

const s_ = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`
const shopText = (r) => `${r.id || r.order_id || ''} ${r.retailer_name || ''}`
const statusFilters = (rows) => [{ value: 'all', label: 'All statuses' },
  ...[...new Set(rows.map((r) => r.status))].map((st) => ({ value: 'st:' + st, label: st, test: (r) => r.status === st }))]

// ---------- 1. main goal ----------
export function GoalView({ back, version, days }) {
  const q = useInsight(withDays('/orders', days), version)
  const ser = useInsight(`/series?days=${days || 30}`, version)
  const d = q.data
  const reload = () => { q.reload(); ser.reload() }
  const filters = d ? [{ value: 'hf', label: 'Without manual help', test: (r) => r.hands_free },
    { value: 'help', label: 'Needed help', test: (r) => r.counted && !r.hands_free },
    { value: 'all', label: 'All orders' }, ...statusFilters(d.rows).slice(1)] : []
  return (
    <Shell k="goal" back={back} {...q} reload={reload} headline={d && rate(d.hands_free)}
      sub={d && `${s_(d.orders, 'order')} in this period · ${d.counted} counted${d.excluded ? ` · ${d.excluded} rejected or cancelled, left out` : ''}`}
      extra={d && <ChangeChip now={d.hands_free} prev={d.previous} days={days} />}>
      {d && <TrendChart days={ser.data?.days} title={`Trend (orders without manual help${days ? '' : ', last 30 days'})`} />}
      {d && <Records noun="Orders" rows={d.rows} filters={filters} initial={d.hands_free.value ? 'hf' : 'all'} text={shopText} rowKey={(r) => r.id}
        caption="Orders, with what happened to each"
        empty={<Empty>No orders in this period. When a shop confirms an order in the chat, it shows up here with what happened to it.</Empty>}
        columns={[
          { key: 'id', label: 'Order ID', cell: (r) => <OrderLink id={r.id} /> },
          { key: 'shop', label: 'Shop', cell: (r) => <ShopLink id={r.retailer_id} name={r.retailer_name} /> },
          { key: 'at', label: 'Order time', cell: (r) => when(r.created_at) },
          { key: 'items', label: 'Items', n: true, cell: (r) => r.items_understood === r.items_total ? r.items_total : `${r.items_understood}/${r.items_total} understood` },
          { key: 'st', label: 'Status', cell: (r) => <StatusChip status={r.status} /> },
          { key: 'hf', label: 'Manual help', cell: (r) => r.hands_free ? <span className="chip ok"><CheckCircle2 className="icon sm" aria-hidden="true" />None</span>
            : <><span className="chip mute">{r.counted ? 'Needed' : 'Not counted'}</span><ul className="iq-why">{r.why_not.map((w) => <li key={w}>{w}</li>)}</ul></> },
        ]} />}
    </Shell>
  )
}

// ---------- 2. items understood / understood without asking ----------
export function LinesView({ k, back, version, days }) {
  const q = useInsight(withDays('/lines', days), version)
  const first = k === 'first-time'
  const d = q.data
  const r = d && (first ? d.first_time : d.understood)
  const hit = (x) => (first ? x.first_time : x.matched)
  return (
    <Shell k={k} back={back} {...q} headline={d && rate(r)} sub={d && `lines in ${s_(new Set(d.rows.map((x) => x.order_id)).size, 'order')}`}>
      {d && <Records noun="Lines" rows={d.rows} rowKey={(x) => x.order_id + x.line} caption="Order lines and how each was matched"
        text={(x) => `${x.order_id} ${x.retailer_name} ${x.phrase || ''} ${x.said || ''} ${x.product || ''}`}
        filters={[{ value: 'all', label: 'All lines' }, { value: 'hit', label: first ? 'Without asking' : 'Understood', test: hit },
          { value: 'miss', label: first ? 'Asked or not understood' : 'Not understood', test: (x) => !hit(x) }]}
        empty={<Empty>No order lines in this period. Each item a shop asks for becomes a line here, with the product it was matched to and how.</Empty>}
        columns={[
          { key: 'said', label: 'What the shop said', cell: (x) => <>{x.free ? <i>free scheme line</i> : x.phrase ? <>“{x.said || x.phrase}”</> : <i>(no product words)</i>}
            {x.qty != null && <small className="iq-by">{x.qty} {x.unit}</small>}</> },
          { key: 'p', label: 'Matched product', cell: (x) => x.product || <span className="chip bad">No product</span> },
          { key: 'how', label: 'How', cell: (x) => <><small>{x.how}</small>{x.asked && <> <span className="chip info">asked the shop</span></>}
            {x.staff_fixed && <> <span className="chip warn">checked by staff</span></>}</> },
          { key: 'ok', label: first ? 'Without asking?' : 'Understood?', cell: (x) => hit(x) ? <span className="chip ok">Yes</span> : <span className="chip mute">No</span> },
          { key: 'o', label: 'Order ID', cell: (x) => <><OrderLink id={x.order_id} /> <small>line {x.line}</small></> },
          { key: 's', label: 'Shop', cell: (x) => <ShopLink id={x.retailer_id} name={x.retailer_name} /> },
        ]} />}
    </Shell>
  )
}

// ---------- 3. waiting for staff ----------
export function WaitingView({ back, version, days }) {
  const q = useInsight(withDays('/review', days), version)
  const d = q.data
  return (
    <Shell k="waiting" back={back} {...q} headline={d && s_(d.count, 'order')} sub="waiting for staff right now, longest first">
      {d && <Records noun="Orders" rows={d.rows} rowKey={(r) => r.id} text={(r) => `${shopText(r)} ${r.reason}`} caption="Orders waiting for staff"
        empty={<Empty>Nothing is waiting. Orders land here when they are over the credit limit, a line isn’t understood, stock changed, or every order is set to be reviewed.</Empty>}
        columns={[
          { key: 'id', label: 'Order ID', cell: (r) => <OrderLink id={r.id} /> },
          { key: 's', label: 'Shop', cell: (r) => <ShopLink id={r.retailer_id} name={r.retailer_name} /> },
          { key: 'at', label: 'Order time', cell: (r) => when(r.created_at) },
          { key: 'why', label: 'Why it’s waiting', cell: (r) => <>{r.reason}{r.open_lines > 0 && <small className="iq-by">{s_(r.open_lines, 'line')} to check</small>}</> },
          { key: 'v', label: 'Value', n: true, cell: (r) => inr(r.total) },
          { key: 'w', label: 'Waiting', cell: (r) => <span className={'chip ' + (r.waiting_minutes >= 60 ? 'warn' : 'mute')}>{waited(r.waiting_minutes)}</span> },
        ]} />}
    </Shell>
  )
}

// ---------- 4. over credit ----------
export function CreditView({ back, version, days }) {
  const q = useInsight(withDays('/credit', days), version)
  const d = q.data
  return (
    <Shell k="credit" back={back} {...q} headline={d && s_(d.count, 'order')} sub="held before going over a shop’s credit limit">
      {d && <Records noun="Orders" rows={d.rows} rowKey={(r) => r.id} text={shopText} filters={statusFilters(d.rows)} caption="Orders over the credit limit"
        empty={<Empty>No order went over a credit limit in this period. If one would, it is held for a manager instead of going to billing.</Empty>}
        columns={[
          { key: 'id', label: 'Order ID', cell: (r) => <OrderLink id={r.id} /> },
          { key: 's', label: 'Shop', cell: (r) => <ShopLink id={r.retailer_id} name={r.retailer_name} /> },
          { key: 'at', label: 'Order time', cell: (r) => when(r.created_at) },
          { key: 'v', label: 'Order value', n: true, cell: (r) => inr(r.order_total) },
          { key: 'l', label: 'Dues + unbilled / limit', n: true, cell: (r) => <>{inr((r.outstanding || 0) + (r.other_open || 0))} / {inr(r.limit)}</> },
          { key: 'o', label: 'Over by', n: true, cell: (r) => r.over_by > 0 ? <b className="bad">{inr(r.over_by)}</b> : <small>within limit today</small> },
          { key: 'st', label: 'Status', cell: (r) => <><StatusChip status={r.status} /><small className="iq-by">{r.outcome}</small></> },
        ]} />}
    </Shell>
  )
}

// ---------- 5. shop words ----------
export const WORDS_EMPTY = 'No shop words learned yet. When a shop uses its own words for a product and staff pick the right product on the order, those words are saved for that shop. Next time the same words are matched straight away.'

const wordCols = (keep) => [
  { key: 'w', label: 'Shop’s words', cell: (w) => <a className="iq-ref" href={href('insights', { ...keep, view: 'word', key: w.key })}>“{w.phrase}”</a> },
  { key: 'p', label: 'Saved as', cell: (w) => w.product || w.sku },
  { key: 's', label: 'Shop', cell: (w) => <ShopLink id={w.retailer_id} name={w.retailer_name} /> },
  { key: 'by', label: 'Confirmed by', cell: (w) => <><span className="chip ok">{w.status}</span><small className="iq-by">{w.approved_by || 'not recorded'}{w.saved_at && ` · ${when(w.saved_at)}`}</small></> },
  { key: 'u', label: 'Used since', n: true, cell: (w) => s_(w.uses, 'order') },
]

export function WordsView({ back, keep, version, days }) {
  const q = useInsight(withDays('/words', days), version)
  const d = q.data
  return (
    <Shell k="words" back={back} {...q} headline={d && s_(d.count, 'word')} sub="saved for shops after a staff correction">
      {d && <Records noun="Words" rows={d.rows} rowKey={(w) => w.key} columns={wordCols(keep)} caption="Words shops use for products"
        text={(w) => `${w.phrase} ${w.product || ''} ${w.retailer_name}`}
        filters={[{ value: 'all', label: 'All words' }, { value: 'used', label: 'Used again', test: (w) => w.uses > 0 }, { value: 'new', label: 'Not used yet', test: (w) => !w.uses }]}
        empty={<Empty>{WORDS_EMPTY}</Empty>} />}
    </Shell>
  )
}

const WORD_DEFS = {
  def: 'One shop’s own words for a product, saved when staff picked the right product on that shop’s order.',
  formula: 'Used = later order lines from this shop, with these exact words, matched by this saved word',
}

export function WordView({ wkey, back, keep, version, canRemove }) {
  // Read from the full list (all time, not a single-item call), so an old link to a removed word is a calm empty state, not an error.
  const q = useInsight('/words', version)
  const [msg, setMsg] = useState(null)
  const [confirm, setConfirm] = useState(false)
  const toList = href('insights', { ...keep, view: 'words' })
  const w = q.data?.rows.find((r) => r.key === wkey)
  if (q.data && !w) {
    return (
      <Shell k="words" title="Shop word" back={toList} {...q}>
        <div role="status"><Empty>{msg || 'This word is not saved any more. It may have been removed.'} <a href={toList}>See all shop words</a></Empty></div>
      </Shell>)
  }
  const remove = async () => {
    try { await insightsApi.removeWord(w.retailer_id, w.phrase); setMsg(`“${w.phrase}” was removed. New orders from this shop are matched from the catalogue again.`); q.reload() }
    catch (e) { setMsg(e.message) }
    setConfirm(false)
  }
  return (
    <Shell k="words" title={w ? `“${w.phrase}”` : 'Shop word'} back={toList} {...q} defs={WORD_DEFS} headline={w && (w.product || w.sku)} sub={w && `for ${w.retailer_name}`}>
      {w && <>
        <dl className="iq-facts">
          <div><dt>Shop</dt><dd><ShopLink id={w.retailer_id} name={w.retailer_name} /></dd></div>
          <div><dt>Shop’s words</dt><dd>“{w.phrase}”</dd></div>
          <div><dt>Saved as</dt><dd>{w.product} <small>({w.sku})</small></dd></div>
          <div><dt>Status</dt><dd><span className="chip ok">{w.status}</span></dd></div>
          <div><dt>Confirmed by</dt><dd>{w.approved_by || 'Not recorded'}{w.saved_at && <small> · {when(w.saved_at)}</small>}</dd></div>
          <div><dt>Learned on</dt><dd>{w.origin ? <><OrderLink id={w.origin.order_id} /> <small>line {w.origin.line}</small></> : <small>The order it came from was not found.</small>}</dd></div>
        </dl>
        <h3 className="iq-sub">Used in later orders · {w.uses}</h3>
        {w.used_in.length ? <ul className="iq-uses">{w.used_in.map((u) => (
          <li key={u.order_id + u.line}><OrderLink id={u.order_id} /> <small>line {u.line} · {when(u.at)}</small> <StatusChip status={u.status} /></li>))}</ul>
          : <Empty>Not used yet. The next time {w.retailer_name} says “{w.phrase}”, it will be matched to {w.product} straight away.</Empty>}
        {canRemove && (
          <div className="iq-remove">
            {!confirm ? <button type="button" className="ghost small" onClick={() => setConfirm(true)}><Trash2 className="icon sm" aria-hidden="true" />Remove this learned word</button>
              : <span role="group" aria-label="Confirm removal" className="iq-confirm">
                <span>Remove “{w.phrase}” for {w.retailer_name}? Past orders stay as they are.</span>
                <button type="button" className="small p" onClick={remove} autoFocus>Yes, remove</button>
                <button type="button" className="small" onClick={() => setConfirm(false)}>Keep it</button></span>}
          </div>)}
        {msg && <p className="iq-error" role="alert">{msg}</p>}
      </>}
    </Shell>
  )
}

// ---------- 6. call requests ----------
export function CallsView({ back, version, days }) {
  const q = useInsight(withDays('/callbacks', days), version)
  const d = q.data
  return (
    <Shell k="calls" back={back} {...q} headline={d && `${d.open} open`} sub={d && `of ${s_(d.count, 'request')} in this period`}>
      {d && <Records noun="Requests" rows={d.rows} rowKey={(r) => r.id} text={(r) => `${r.retailer_name} ${r.text}`} caption="Shops that asked for a call"
        filters={[{ value: 'all', label: 'All requests' }, { value: 'open', label: 'Waiting for a call', test: (r) => r.status === 'open' },
          { value: 'done', label: 'Called back', test: (r) => r.status !== 'open' }]}
        empty={<Empty>No shop asked for a call in this period. If a shop says something like “mujhe kisi se baat karni hai” in the chat, the request shows up here and on the Orders screen.</Empty>}
        columns={[
          { key: 's', label: 'Shop', cell: (r) => <ShopLink id={r.retailer_id} name={r.retailer_name} /> },
          { key: 't', label: 'What they said', cell: (r) => `“${r.text}”` },
          { key: 'at', label: 'Asked at', cell: (r) => when(r.at) },
          { key: 'st', label: 'Status', cell: (r) => r.status === 'open' ? <span className="chip warn"><CircleAlert className="icon sm" aria-hidden="true" />Waiting for a call</span>
            : <span className="chip ok">Called back{r.resolved_at && ` · ${when(r.resolved_at)}`}</span> },
        ]} />}
      {d && d.open > 0 && <p className="iq-note"><a href={href('orders')}>Go to Orders</a> to call them and mark them called.</p>}
    </Shell>
  )
}

// ---------- estimates ----------
export function TimeView({ back, version, days }) {
  const q = useInsight(withDays('/time', days), version)
  const d = q.data
  return (
    <Shell k="time" back={back} {...q} headline={d && `≈ ${hm(d.minutes_saved)}`} sub={d && `estimated desk time saved · ≈ ${d.minutes_per_manual_order} min per order without manual help`}>
      {d && <>
        <div className="iq-card-box"><h3>How it’s worked out</h3><table className="t iq-calc"><tbody>
          <tr><th>Orders without manual help</th><td className="n money">{d.orders}</td><td><small>counted from the orders below</small></td></tr>
          <tr><th>Assumed minutes to decode and type one order by hand</th><td className="n money">× {d.minutes_per_manual_order}</td><td><small>setting {d.setting}</small></td></tr>
          <tr><th>Time staff still spend on orders that needed help</th><td className="n">—</td><td><small>No such setting exists and it isn’t measured, so nothing is subtracted.</small></td></tr>
          <tr className="iq-total"><th>Estimated time saved</th><td className="n money">= {Math.round(d.minutes_saved)} min</td><td /></tr>
        </tbody></table></div>
        <h3 className="iq-sub">Orders included ({d.rows.length})</h3>
        {d.rows.length ? <ul className="iq-uses">{d.rows.map((r) => (
          <li key={r.id}><OrderLink id={r.id} /> <ShopLink id={r.retailer_id} name={r.retailer_name} /> <small>· {when(r.created_at)} · {r.minutes} min</small></li>))}</ul>
          : <Empty>No order went straight through in this period, so no time is counted as saved.</Empty>}
      </>}
    </Shell>
  )
}

const qty = (r) => r.kind === 'audio_seconds' ? `${(r.amount / 60).toFixed(1)} min` : r.kind === 'tts_chars' ? `${Math.round(r.amount).toLocaleString('en-IN')} chars` : Math.round(r.amount).toLocaleString('en-IN')

export function CostView({ back, version, days }) {
  const q = useInsight(withDays('/cost', days), version)
  const d = q.data
  const other = d ? Object.entries(d.uncosted) : []
  return (
    <Shell k="cost" back={back} {...q} headline={d && inr(d.cost_per_order, 2)} sub={d && `per order · ${inr(d.cost_total, 2)} in total over ${s_(d.orders, 'order')} · at the rates set in configuration`}>
      {d && <>
        <div className="iq-card-box"><h3>How it’s worked out</h3><div className="scroll"><table className="t iq-t">
          <caption className="sr">Usage and assumed rates</caption>
          <thead><tr><th>What was used</th><th className="n">Used</th><th>Assumed rate</th><th className="n">Cost</th></tr></thead>
          <tbody>{d.rows.map((r) => (
            <tr key={r.kind}><td>{r.label}</td><td className="n money">{qty(r)}</td>
              <td>{inr(r.rate, 2)} {r.unit}<small className="iq-by">setting {r.setting}</small></td><td className="n money">{inr(r.cost, 2)}</td></tr>))}
            <tr className="iq-total"><th>Total</th><td /><td /><td className="n money">{inr(d.cost_total, 2)}</td></tr>
            <tr><th>÷ orders</th><td /><td><small>all orders, including rejected or cancelled</small></td><td className="n money">{d.orders}</td></tr>
            <tr className="iq-total"><th>Cost per order</th><td /><td /><td className="n money">{inr(d.cost_per_order, 2)}</td></tr>
          </tbody></table></div></div>
        {other.length > 0 && <p className="iq-note">Also counted but not priced: {other.map(([k, v]) => `${k} ${v}`).join(', ')}.</p>}
        {d.orders === 0 && <Empty>No orders in this period, so there is no cost per order to show.</Empty>}
      </>}
    </Shell>
  )
}
