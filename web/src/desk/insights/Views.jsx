import { ArrowLeft, CheckCircle2, CircleAlert, CircleHelp, RotateCw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { href } from '../../route.js'
import { Segmented, StatusChip } from '../../ui.jsx'
import { DEFS } from './defs.js'
import InfoPop from './InfoPop.jsx'
import { inr, insightsApi, periodText, rate, useInsight, waited, when } from './data.js'

const orderHref = (id) => href('orders', { show: 'all', id })
const shopHref = (rid) => href('shop/' + rid)
export const OrderLink = ({ id }) => <a className="iq-ref" href={orderHref(id)} aria-label={`Open order ${id}`}>{id}</a>
export const ShopLink = ({ id, name }) => <a className="shop-link" href={shopHref(id)}>{name}</a>
const YesNo = ({ v, yes = 'Yes', no = 'No', tone = 'warn' }) => <span className={'chip ' + (v ? tone : 'mute')}>{v ? yes : no}</span>

// The frame every drill-down shares: back, title, period, what it means and how it's worked out, the headline, the records.
function Shell({ k, back, headline, sub, data, error, loading, reload, children, title, defs }) {
  const d = { ...DEFS[k], ...defs }
  return (
    <div className="iq-drill">
      <a className="iq-back button ghost small" href={back}><ArrowLeft className="icon sm" aria-hidden="true" />Back to insights</a>
      <div className="iq-drill-head">
        <h2 tabIndex={-1} className="iq-drill-title">{title || d.title}</h2>
        <span className={'chip ' + (d.kind === 'estimate' ? 'warn' : 'ok')}>{d.kind === 'estimate' ? 'Estimate at assumed rates, not audited' : 'Actual count'}</span>
        <InfoPop k={k} />
        <button type="button" className="small ghost iq-reload" onClick={reload} aria-label="Refresh this list" disabled={loading}>
          <RotateCw className={'icon sm' + (loading ? ' spin' : '')} aria-hidden="true" />Refresh</button>
      </div>
      <p className="iq-period">{data ? periodText(data.period) : d.period}</p>
      <div className="iq-defs">
        <div><small>What it means</small><p>{d.def}</p></div>
        <div><small>How it’s worked out</small><p>{d.formula}</p></div>
      </div>
      {error && <p className="iq-error" role="alert">{error} <button type="button" className="small" onClick={reload}>Try again</button></p>}
      {!data && !error && <p className="empty" aria-live="polite">Loading the records…</p>}
      {data && <>
        {headline && <div className="iq-headline"><b className="money">{headline}</b>{sub && <span>{sub}</span>}</div>}
        {children}
        <p className="iq-limit"><small>Good to know: {d.limits}</small></p>
      </>}
    </div>
  )
}

function Empty({ children }) {
  return <div className="iq-empty"><CircleHelp className="icon" aria-hidden="true" /><p>{children}</p></div>
}

// ---------- 1. main goal ----------
export function GoalView({ back, version }) {
  const q = useInsight('/orders', version)
  const d = q.data
  return (
    <Shell k="goal" back={back} {...q} headline={d && rate(d.hands_free)}
      sub={d && `${d.orders} order${d.orders === 1 ? '' : 's'} in total · ${d.counted} counted${d.excluded ? ` · ${d.excluded} rejected or cancelled, left out` : ''}`}>
      {d && (d.rows.length ? (
        <div className="scroll"><table className="t iq-t">
          <caption className="sr">Every order, with what happened to it</caption>
          <thead><tr><th>Order</th><th>Shop</th><th className="n">Items understood</th><th>Clarifying question?</th><th>Staff stepped in?</th><th>Final status</th><th>Without manual help?</th></tr></thead>
          <tbody>{d.rows.map((r) => (
            <tr key={r.id} className={r.counted ? '' : 'iq-out'}>
              <td><OrderLink id={r.id} /><br /><small>{when(r.created_at)}</small></td>
              <td><ShopLink id={r.retailer_id} name={r.retailer_name} /></td>
              <td className="n money">{r.items_understood}/{r.items_total}</td>
              <td><YesNo v={r.asked_question} tone="info" /></td>
              <td><YesNo v={r.staff_intervention} />
                {r.staff_steps.length > 0 && <small className="iq-by">{[...new Set(r.staff_steps.map((s) => s.by))].join(', ')}</small>}</td>
              <td><StatusChip status={r.status} /></td>
              <td>{r.hands_free ? <span className="chip ok"><CheckCircle2 className="icon sm" aria-hidden="true" />Yes</span>
                : <><span className="chip mute">{r.counted ? 'No' : 'Not counted'}</span>
                  <ul className="iq-why">{r.why_not.map((w) => <li key={w}>{w}</li>)}</ul></>}</td>
            </tr>))}</tbody></table></div>
      ) : <Empty>No orders yet. When a shop confirms an order in the chat, it shows up here with what happened to it.</Empty>)}
    </Shell>
  )
}

// ---------- 2. items understood / understood without asking ----------
export function LinesView({ k, back, version }) {
  const q = useInsight('/lines', version)
  const first = k === 'first-time'
  const [only, setOnly] = useState('all')
  const d = q.data
  const rows = d ? d.rows.filter((r) => only === 'all' || (only === 'miss' ? !(first ? r.first_time : r.matched) : (first ? r.first_time : r.matched))) : []
  const r = d && (first ? d.first_time : d.understood)
  return (
    <Shell k={k} back={back} {...q} headline={d && rate(r)} sub={d && `lines in ${new Set(d.rows.map((x) => x.order_id)).size} orders`}>
      {d && (d.rows.length ? <>
        <div className="iq-tools">
          <Segmented label="Show lines" value={only} onChange={setOnly} options={[
            ['all', `All ${d.rows.length}`],
            ['hit', `${first ? 'Without asking' : 'Understood'} ${r.value}`],
            ['miss', `${first ? 'Asked or not understood' : 'Not understood'} ${r.total - r.value}`]]} />
        </div>
        {rows.length ? <div className="scroll"><table className="t iq-t">
          <caption className="sr">Order lines and how each was matched</caption>
          <thead><tr><th>What the shop said</th><th>Matched product</th><th>How it was matched</th><th>{first ? 'Without asking?' : 'Understood?'}</th><th>Order</th><th>Shop</th></tr></thead>
          <tbody>{rows.map((x) => (
            <tr key={x.order_id + x.line}>
              <td>{x.free ? <i>free scheme line</i> : x.phrase ? <>“{x.said || x.phrase}”</> : <i>(no product words)</i>}
                {x.qty != null && <small className="iq-by">{x.qty} {x.unit}</small>}</td>
              <td>{x.product || <span className="chip bad">No product</span>}</td>
              <td><small>{x.how}</small>{x.asked && <> <span className="chip info">asked the shop</span></>}
                {x.staff_fixed && <> <span className="chip warn">checked by staff</span></>}</td>
              <td>{(first ? x.first_time : x.matched) ? <span className="chip ok">Yes</span> : <span className="chip mute">No</span>}</td>
              <td><OrderLink id={x.order_id} /> <small>line {x.line}</small></td>
              <td><ShopLink id={x.retailer_id} name={x.retailer_name} /></td>
            </tr>))}</tbody></table></div>
          : <Empty>No lines in this group.</Empty>}
      </> : <Empty>No order lines yet. Each item a shop asks for becomes a line here, with the product it was matched to and how.</Empty>)}
    </Shell>
  )
}

// ---------- 3. waiting for staff ----------
export function WaitingView({ back, version }) {
  const q = useInsight('/review', version)
  const d = q.data
  return (
    <Shell k="waiting" back={back} {...q} headline={d && `${d.count} order${d.count === 1 ? '' : 's'}`} sub="waiting for staff now, longest first">
      {d && (d.rows.length ? (
        <div className="scroll"><table className="t iq-t">
          <caption className="sr">Orders waiting for staff</caption>
          <thead><tr><th>Order</th><th>Shop</th><th>Why it’s waiting</th><th className="n">Value</th><th className="n">Waiting</th></tr></thead>
          <tbody>{d.rows.map((r) => (
            <tr key={r.id}><td><OrderLink id={r.id} /></td><td><ShopLink id={r.retailer_id} name={r.retailer_name} /></td>
              <td>{r.reason}{r.open_lines > 0 && <small className="iq-by">{r.open_lines} line{r.open_lines > 1 ? 's' : ''} to check</small>}</td>
              <td className="n money">{inr(r.total)}</td>
              <td className="n"><span className={'chip ' + (r.waiting_minutes >= 60 ? 'warn' : 'mute')}>{waited(r.waiting_minutes)}</span>
                <small className="iq-by">since {when(r.created_at)}</small></td></tr>))}</tbody></table></div>
      ) : <Empty>Nothing is waiting. Orders land here when they are over the credit limit, a line isn’t understood, stock changed, or every order is set to be reviewed.</Empty>)}
    </Shell>
  )
}

// ---------- 4. over credit ----------
export function CreditView({ back, version }) {
  const q = useInsight('/credit', version)
  const d = q.data
  return (
    <Shell k="credit" back={back} {...q} headline={d && `${d.count} order${d.count === 1 ? '' : 's'}`} sub="held before going over a shop’s credit limit">
      {d && (d.rows.length ? (
        <div className="scroll"><table className="t iq-t">
          <caption className="sr">Orders over the credit limit</caption>
          <thead><tr><th>Order</th><th>Shop</th><th className="n">Order value</th><th className="n">Dues today</th><th className="n">Other unbilled</th>
            <th className="n">Credit limit</th><th className="n">Over by</th><th>What happened</th></tr></thead>
          <tbody>{d.rows.map((r) => (
            <tr key={r.id}><td><OrderLink id={r.id} /><br /><small>{when(r.created_at)}</small></td><td><ShopLink id={r.retailer_id} name={r.retailer_name} /></td>
              <td className="n money">{inr(r.order_total)}</td><td className="n money">{inr(r.outstanding)}</td><td className="n money">{inr(r.other_open)}</td>
              <td className="n money">{inr(r.limit)}</td>
              <td className="n money">{r.over_by > 0 ? <b className="bad">{inr(r.over_by)}</b> : <small>within limit today</small>}</td>
              <td>{r.outcome}<br /><StatusChip status={r.status} /></td></tr>))}</tbody></table></div>
      ) : <Empty>No order has gone over a credit limit. If one would, it is held here for a manager instead of going to billing.</Empty>)}
    </Shell>
  )
}

// ---------- 5. shop words ----------
export const WORDS_EMPTY = 'No shop words learned yet. When a shop uses its own words for a product and staff pick the right product on the order, those words are saved for that shop. Next time the same words are matched straight away.'

export function WordsTable({ rows, keep }) {
  return (
    <div className="scroll"><table className="t iq-t">
      <caption className="sr">Words shops use for products</caption>
      <thead><tr><th>Shop’s words</th><th>Saved as</th><th>Shop</th><th>Confirmed by</th><th className="n">Used since</th><th /></tr></thead>
      <tbody>{rows.map((w) => (
        <tr key={w.key}>
          <td><a className="iq-ref" href={href('insights', { ...keep, view: 'word', key: w.key })}>“{w.phrase}”</a></td>
          <td>{w.product || w.sku}</td>
          <td><ShopLink id={w.retailer_id} name={w.retailer_name} /></td>
          <td><span className="chip ok">{w.status}</span><small className="iq-by">{w.approved_by || 'not recorded'}{w.saved_at && ` · ${when(w.saved_at)}`}</small></td>
          <td className="n money">{w.uses} order{w.uses === 1 ? '' : 's'}</td>
          <td><a className="button small ghost" href={href('insights', { ...keep, view: 'word', key: w.key })} aria-label={`Details for “${w.phrase}”`}>Details</a></td>
        </tr>))}</tbody></table></div>
  )
}

export function WordsView({ back, keep, version }) {
  const q = useInsight('/words', version)
  const d = q.data
  return (
    <Shell k="words" back={back} {...q} headline={d && `${d.count} word${d.count === 1 ? '' : 's'}`} sub="saved for shops after a staff correction">
      {d && (d.rows.length ? <WordsTable rows={d.rows} keep={keep} /> : <Empty>{WORDS_EMPTY}</Empty>)}
    </Shell>
  )
}

const WORD_DEFS = {
  def: 'One shop’s own words for a product, saved when staff picked the right product on that shop’s order.',
  formula: 'Used = later order lines from this shop, with these exact words, matched by this saved word',
}

export function WordView({ wkey, back, keep, version, canRemove }) {
  // Read from the full list (not a single-item call), so an old link to a removed word is a calm empty state, not an error.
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
export function CallsView({ back, version }) {
  const q = useInsight('/callbacks', version)
  const d = q.data
  return (
    <Shell k="calls" back={back} {...q} headline={d && `${d.open} open`} sub={d && `of ${d.count} request${d.count === 1 ? '' : 's'} so far`}>
      {d && (d.rows.length ? (
        <div className="scroll"><table className="t iq-t">
          <caption className="sr">Shops that asked for a call</caption>
          <thead><tr><th>Shop</th><th>What they said</th><th>Asked at</th><th>Status</th></tr></thead>
          <tbody>{d.rows.map((r) => (
            <tr key={r.id}><td><ShopLink id={r.retailer_id} name={r.retailer_name} /></td><td>“{r.text}”</td><td>{when(r.at)}</td>
              <td>{r.status === 'open' ? <span className="chip warn"><CircleAlert className="icon sm" aria-hidden="true" />Waiting for a call</span>
                : <span className="chip ok">Called back{r.resolved_at && ` · ${when(r.resolved_at)}`}</span>}</td></tr>))}</tbody></table></div>
      ) : <Empty>No shop has asked for a call. If a shop says something like “mujhe kisi se baat karni hai” in the chat, the request shows up here and on the Orders screen.</Empty>)}
      {d && d.open > 0 && <p className="iq-note"><a href={href('orders')}>Go to Orders</a> to call them and mark them called.</p>}
    </Shell>
  )
}

// ---------- estimates ----------
export function TimeView({ back, version }) {
  const q = useInsight('/time', version)
  const d = q.data
  return (
    <Shell k="time" back={back} {...q} headline={d && `About ${Math.round(d.minutes_saved)} min`} sub="estimated desk time saved">
      {d && <>
        <table className="t iq-calc"><tbody>
          <tr><th>Orders without manual help</th><td className="n money">{d.orders}</td><td><small>counted from the orders below</small></td></tr>
          <tr><th>Assumed minutes to decode and type one order by hand</th><td className="n money">× {d.minutes_per_manual_order}</td><td><small>setting {d.setting}</small></td></tr>
          <tr><th>Time staff still spend on orders that needed help</th><td className="n">—</td><td><small>No such setting exists and it isn’t measured, so nothing is subtracted.</small></td></tr>
          <tr className="iq-total"><th>Estimated time saved</th><td className="n money">= {Math.round(d.minutes_saved)} min</td><td /></tr>
        </tbody></table>
        <h3 className="iq-sub">Orders included</h3>
        {d.rows.length ? <ul className="iq-uses">{d.rows.map((r) => (
          <li key={r.id}><OrderLink id={r.id} /> <ShopLink id={r.retailer_id} name={r.retailer_name} /> <small>· {when(r.created_at)} · {r.minutes} min</small></li>))}</ul>
          : <Empty>No order has gone straight through yet, so no time is counted as saved.</Empty>}
      </>}
    </Shell>
  )
}

const qty = (r) => r.kind === 'audio_seconds' ? `${(r.amount / 60).toFixed(1)} min` : r.kind === 'tts_chars' ? `${Math.round(r.amount).toLocaleString('en-IN')} chars` : Math.round(r.amount).toLocaleString('en-IN')

export function CostView({ back, version }) {
  const q = useInsight('/cost', version)
  const d = q.data
  const other = d ? Object.entries(d.uncosted) : []
  return (
    <Shell k="cost" back={back} {...q} headline={d && inr(d.cost_per_order, 2)} sub={d && `per order · ${inr(d.cost_total, 2)} in total over ${d.orders} order${d.orders === 1 ? '' : 's'}`}>
      {d && <>
        <div className="scroll"><table className="t iq-t">
          <caption className="sr">Usage and assumed rates</caption>
          <thead><tr><th>What was used</th><th className="n">Used</th><th>Assumed rate</th><th className="n">Cost</th></tr></thead>
          <tbody>{d.rows.map((r) => (
            <tr key={r.kind}><td>{r.label}</td><td className="n money">{qty(r)}</td>
              <td>{inr(r.rate, 2)} {r.unit}<small className="iq-by">setting {r.setting}</small></td><td className="n money">{inr(r.cost, 2)}</td></tr>))}
            <tr className="iq-total"><th>Total</th><td /><td /><td className="n money">{inr(d.cost_total, 2)}</td></tr>
            <tr><th>÷ orders</th><td /><td><small>all orders, including rejected or cancelled</small></td><td className="n money">{d.orders}</td></tr>
            <tr className="iq-total"><th>Cost per order</th><td /><td /><td className="n money">{inr(d.cost_per_order, 2)}</td></tr>
          </tbody></table></div>
        {other.length > 0 && <p className="iq-note">Also counted but not priced: {other.map(([k, v]) => `${k} ${v}`).join(', ')}.</p>}
        {d.orders === 0 && <Empty>No orders yet, so there is no cost per order to show.</Empty>}
      </>}
    </Shell>
  )
}
