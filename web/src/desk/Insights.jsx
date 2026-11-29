import { BookOpen, CheckCheck, Clock, IndianRupee, Info, PhoneCall, ShieldAlert, Target, Zap } from 'lucide-react'
import { Panel } from '../ui.jsx'
import './ops.css'

// One figure: icon, big number, short label; the definition sits behind an info icon.
function Kpi({ Icon, value, label, def, est }) {
  return (
    <div className={'ikpi' + (est ? ' ikpi-est' : '')}>
      <Icon className="icon" aria-hidden="true" />
      <b className="money">{value}</b>
      <span>{label}{est && <span className="chip mute">estimate</span>}
        {def && <span className="info-tip" title={def} aria-label={def}><Info className="icon sm" /></span>}</span>
    </div>
  )
}

function Metrics({ m }) {
  if (!m) return null
  const ns = m.north_star
  return (
    <>
      <div className="ns">
        <Target className="icon lg" aria-hidden="true" />
        <div><small>Main goal</small><b className="money">{ns.value} <em>of {ns.total}</em></b></div>
        <div className="ns-label">{ns.label}<span className="chip ok">{ns.share}%</span>
          {ns.definition && <span className="info-tip" title={ns.definition} aria-label={ns.definition}><Info className="icon sm" /></span>}</div>
      </div>
      <h3 className="grp">From real orders</h3>
      <div className="ikpis">
        <Kpi Icon={CheckCheck} value={m.line_accuracy + '%'} label="Items understood" def="Order lines matched to a product, including after a question or a staff correction" />
        <Kpi Icon={Zap} value={m.first_time_right + '%'} label="Understood without asking" def="Lines matched straight away, with no question to the retailer" />
        <Kpi Icon={Clock} value={m.needs_review} label="Orders waiting for staff" def="Waiting for staff now: credit limit, an unclear line, or the review-every-order policy" />
        <Kpi Icon={ShieldAlert} value={m.credit_flags} label="Over-credit orders stopped" def="Orders stopped for review before going over the credit limit" />
        <Kpi Icon={BookOpen} value={m.learned_aliases} label="Shop words learned" def="A shop's own words for a product, saved after staff approved a correction" />
        <Kpi Icon={PhoneCall} value={m.open_callbacks} label="Shops asking for a call" def="Retailers who asked to talk to a person" />
      </div>
      <h3 className="grp">Estimates</h3>
      <div className="ikpis">
        <Kpi Icon={Clock} est value={Math.round(m.minutes_saved) + ' min'} label="Desk time saved" def={`Orders placed without manual help × ${m.minutes_per_manual_order} min to decode and retype one`} />
        <Kpi Icon={IndianRupee} est value={'₹' + (m.cost_per_order || 0).toFixed(2)} label="Cost per order" def="Speech, AI and messages at assumed rates (set in configuration)" />
      </div>
    </>
  )
}

export default function Insights({ metrics, aliases, products, retailers }) {
  return (
    <Panel>
      <Metrics m={metrics} />
      <h3 className="grp">Shop words learned</h3>
      {aliases.length ? <ul className="al">{aliases.map((a, i) => <li key={i}><b>{retailers.find((r) => r.id === a.retailer_id)?.name}</b>: "{a.phrase}" → {products[a.sku]?.name}</li>)}</ul>
        : <p className="empty">None yet.</p>}
    </Panel>
  )
}
