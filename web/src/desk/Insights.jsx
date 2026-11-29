import { api } from '../api.js'
import { Panel, Segmented } from '../ui.jsx'

const POLICIES = [['auto', 'Auto-ready routine orders'], ['review', 'Review every order']]

function Metrics({ m }) {
  if (!m) return null
  const kpi = (v, label) => <div key={label}><b>{v}</b><span>{label}</span></div>
  return (
    <>
      <div className="northstar"><span>North star</span><b>{m.north_star.value}</b>
        <p>{m.north_star.label} <em>({m.north_star.share}% of orders)</em></p></div>
      <div className="kpis">{[
        kpi(m.line_accuracy + '%', 'Lines matched (after clarification)'), kpi(m.first_time_right + '%', 'First-time-right lines'),
        kpi(m.needs_review, 'Orders needing review'), kpi(m.learned_aliases, 'Phrases learned'), kpi(m.open_callbacks, 'Retailers waiting for a call'),
      ]}</div>
      <div className="roi">{[
        kpi(Math.round(m.minutes_saved) + ' min', `Order-desk time saved (est. ${m.minutes_per_manual_order} min per retyped order)`),
        kpi(m.credit_flags, 'Credit-limit breaches caught before dispatch'),
        kpi('₹' + (m.cost_per_order || 0).toFixed(2), 'Cost per order (speech + AI + messages, assumed rates)'),
      ]}</div>
    </>
  )
}

export default function Insights({ status, metrics, aliases, products, retailers, refreshStatus }) {
  const p = status?.providers
  const reset = async () => { if (confirm('Reset all demo data?')) { await api.demoReset(); location.reload() } }
  return (
    <Panel>
      {p && <p className="sub">Interpretation: <b>{p.interpretation}</b> · Translation: <b>{p.translation}</b> · Speech to text: <b>{p.speech_to_text}</b> · Voice: <b>{p.voice}</b></p>}
      {status?.message && <p className="keynote">{status.message}</p>}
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
