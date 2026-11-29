import { api } from '../api.js'
import { Panel, Segmented } from '../ui.jsx'

const POLICIES = [['auto', 'Auto-ready routine orders'], ['review', 'Review every order']]

function Metrics({ m }) {
  if (!m) return null
  const ns = m.north_star
  // Each figure says what it counts, so nobody has to guess the denominator.
  const kpi = (v, label, def, est) => (
    <div key={label}><b>{v}</b><span>{label}{est && <span className="est">estimate</span>}</span>
      {def && <small className="kpi-def">{def}</small>}</div>)
  return (
    <>
      <div className="northstar"><span>North star</span><b>{ns.value} <em>of {ns.total}</em></b>
        <p>{ns.label} <em>({ns.share}% of orders)</em><small className="kpi-def">{ns.definition}</small></p></div>
      <div className="kpis">{[
        kpi(m.line_accuracy + '%', 'Lines matched', 'Order lines matched to a product, including after a question or a staff correction'),
        kpi(m.first_time_right + '%', 'First-time-right lines', 'Lines matched straight away, with no question to the retailer'),
        kpi(m.needs_review, 'Orders needing review', 'Waiting for staff now: credit limit, an unclear line, or the review-every-order policy'),
        kpi(m.learned_aliases, 'Phrases learned', "Shop's own words for a product, saved after staff approved a correction"),
        kpi(m.open_callbacks, 'Retailers waiting for a call', 'Retailers who asked to talk to a person'),
      ]}</div>
      <div className="roi">{[
        kpi(Math.round(m.minutes_saved) + ' min', 'Order-desk time saved', `Orders placed without manual help × ${m.minutes_per_manual_order} min to decode and retype one`, true),
        kpi(m.credit_flags, 'Credit-limit breaches caught', 'Orders that would have gone over the credit limit, stopped for review before dispatch'),
        kpi('₹' + (m.cost_per_order || 0).toFixed(2), 'Cost per order', 'Speech, AI and messages at assumed rates (set in configuration)', true),
      ]}</div>
      <p className="sub">Figures are calculated from the orders in this demo.</p>
    </>
  )
}

export default function Insights({ status, metrics, aliases, products, retailers, refreshStatus }) {
  const reset = async () => { if (confirm('Reset all demo data?')) { await api.demoReset(); location.reload() } }
  return (
    <Panel>
      <Metrics m={metrics} />
      <div className="toggle">Approval policy:
        <Segmented className="inline" options={POLICIES} value={status?.distributor?.policy} label="Approval policy"
          onChange={async (v) => { await api.setPolicy(v); refreshStatus() }} />
        {status?.demo_mode && <button className="ghost" onClick={reset}>Reset demo data</button>}
      </div>
      <h3>Learned phrases</h3><p className="sub">Saved only after an operator corrects a match and approves it.</p>
      {aliases.length ? <ul className="al">{aliases.map((a, i) => <li key={i}><b>{retailers.find((r) => r.id === a.retailer_id)?.name}</b>: "{a.phrase}" → {products[a.sku]?.name}</li>)}</ul>
        : <p className="empty">None yet. Try the "Local name" sample, then correct it in the order.</p>}
    </Panel>
  )
}
