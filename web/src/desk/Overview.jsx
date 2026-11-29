import { Bot, ClipboardList, Gauge, IndianRupee, MessageCircle, PackagePlus, ReceiptText, Sparkles, Wallet, Zap } from 'lucide-react'
import { rupee } from '../api.js'
import { href } from '../route.js'
import { CreditBar, when } from './money-ui.jsx'

// Below the KPIs on the owner's and manager's Today: the next layer of detail, each block linking to where you act.
const STATUS_LINK = { 'Needs review': 'action', 'Waiting for retailer': 'action', 'Ready for billing': 'ready', 'Exported to billing': 'billed',
  Rejected: 'closed', 'Cancelled by retailer': 'closed' }
const STATUS_NAME = { 'Needs review': 'Needs review', 'Waiting for retailer': 'Retailer reply', 'Ready for billing': 'Ready',
  'Exported to billing': 'Billed', Rejected: 'Rejected', 'Cancelled by retailer': 'Cancelled' }

function Block({ Icon, title, to, toLabel, children }) {
  return (
    <section className="ov-block card" aria-label={title}>
      <div className="ov-head"><Icon className="icon" aria-hidden="true" /><h4>{title}</h4>
        {to && <a className="ov-more" href={to}>{toLabel}</a>}</div>
      {children}
    </section>
  )
}

export default function Overview({ more, onOpenShop, perms }) {
  const { activity: a, collections: c, risk: r, recent_payments: pays, agents: ag } = more
  const quick = [
    ['Open order queue', ClipboardList, href('orders', { show: 'action' }), true],
    ['Record a payment', Wallet, href('money/dues'), perms.payments],
    ['Send payment reminders', MessageCircle, href('agents'), true],
    ['Ask Bolo', Sparkles, null, true],
    ['Add a product', PackagePlus, href('setup', { tab: 'products' }), perms.settings],
  ].filter((x) => x[3])
  return (
    <div className="overview">
      <h3 className="ov-title">More on today</h3>
      <div className="ov-grid">
        <Block Icon={ReceiptText} title="Today's order activity" to={href('orders', { when: 'today', show: 'all' })} toLabel="All of today">
          <p className="ov-big"><b className="money">{a.orders}</b> orders · <b className="money">{rupee(a.value)}</b></p>
          {a.by_status.length === 0 ? <p className="sub">No orders yet today. They appear here the moment a shop says "haan".</p>
            : <div className="ov-chips">{a.by_status.map((x) => (
              <a key={x.status} className="chip-link" href={href('orders', { when: 'today', show: STATUS_LINK[x.status] || 'all' })}>
                {STATUS_NAME[x.status] || x.status} <b>{x.count}</b></a>))}</div>}
        </Block>

        <Block Icon={IndianRupee} title="Collection performance" to={href('money/payments', { hours: 168 })} toLabel="Payments">
          <dl className="ov-stats">
            <div><dt>Collected (24 h)</dt><dd className="money">{rupee(c.collected_24h)}</dd></div>
            <div><dt>Collected (7 days)</dt><dd className="money">{rupee(c.collected_7d)}</dd></div>
            <div><dt>Still due</dt><dd className="money"><a href={href('money/dues')}>{rupee(c.dues)}</a></dd></div>
            <div><dt>Overdue</dt><dd className={'money' + (c.overdue ? ' bad' : '')}>{rupee(c.overdue)}</dd></div>
          </dl>
        </Block>

        <Block Icon={Gauge} title="Credit risk" to={href('money/risk')} toLabel="All shops">
          <div className="ov-bands">
            <span className="band t-bad"><b>{r.high}</b> 80%+ used</span><span className="band t-warn"><b>{r.watch}</b> 50–79%</span>
            <span className="band t-ok"><b>{r.ok}</b> under 50%</span></div>
          <ul className="ov-list">{r.top.map((s) => (
            <li key={s.id}><button type="button" className="row-link" onClick={() => onOpenShop(s.id)}>{s.name}</button><CreditBar pct={s.credit_used_pct} /></li>))}</ul>
        </Block>

        <Block Icon={Wallet} title="Recent payments" to={href('money/payments')} toLabel="History">
          {pays.length === 0 ? <p className="sub">No payments recorded in the last 7 days.</p>
            : <ul className="ov-list">{pays.map((p, i) => (
              <li key={i}><button type="button" className="row-link" onClick={() => onOpenShop(p.retailer_id)}>{p.shop}</button>
                <span className="money">{rupee(p.amount)}</span><small>{when(p.at)}</small></li>))}</ul>}
        </Block>

        <Block Icon={Bot} title="Agent activity" to={href('agents')} toLabel="Open agents">
          <dl className="ov-stats">
            <div><dt>Shops due to reorder</dt><dd>{ag.reorder_due}</dd></div>
            <div><dt>Shops with dues</dt><dd>{ag.collections_due}</dd></div>
            <div><dt>Reminders sent (24 h)</dt><dd>{ag.reminders_24h}</dd></div>
          </dl>
          <p className="sub">Agents draft the messages; a person presses send.</p>
        </Block>

        <Block Icon={Zap} title="Quick actions">
          <div className="ov-quick">{quick.map(([label, Icon, to]) => (
            to ? <a key={label} className="button small" href={to}><Icon className="icon sm" aria-hidden="true" />{label}</a>
            : <button key={label} type="button" className="small" onClick={() => window.dispatchEvent(new Event('bolo:ask'))}><Icon className="icon sm" aria-hidden="true" />{label}</button>))}</div>
        </Block>
      </div>
    </div>
  )
}
