import { CheckCircle2, Lock, RotateCcw, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../../api.js'
import { Panel } from '../../ui.jsx'
import { ConfirmDialog, Notice, Title } from './common.jsx'

// How incoming orders are handled: the review mode (the one setting), and the checks the code always runs.
export default function OrderRules({ status, refreshStatus }) {
  const [r, setR] = useState(null)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [saving, setSaving] = useState('')
  const [reset, setReset] = useState(null)  // null | { busy, error }
  const load = () => api.rules().then(setR).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])

  const pick = async (id) => {
    if (id === r.policy || saving) return
    setSaving(id); setErr(''); setOk('')
    try {
      const next = await api.setMode(id); setR(next); refreshStatus?.()
      setOk(`Saved. New orders now follow "${next.modes.find((m) => m.active).name}". Orders already placed stay as they are.`)
    } catch (e) { setErr(e.message) } finally { setSaving('') }
  }
  const doReset = async () => {
    setReset({ busy: true, error: '' })
    try { await api.resetDemo(); setReset(null); setOk('Demo data is back to the samples. Reloading…'); setTimeout(() => location.reload(), 900) }
    catch (e) { setReset({ busy: false, error: e.message }) }
  }

  if (!r) return <Panel title={<Title Icon={SlidersHorizontal}>Order rules</Title>}>{err ? <Notice err={err} /> : <p className="sub">Loading rules…</p>}</Panel>
  return (
    <>
      <Panel title={<Title Icon={SlidersHorizontal}>How incoming orders are handled</Title>}
        sub="Pick one. It applies to every order placed from now on.">
        <div className="modes" role="radiogroup" aria-label="Order mode">
          {r.modes.map((m) => (
            <button key={m.id} type="button" role="radio" aria-checked={m.active} className={'mode' + (m.active ? ' on' : '')}
              disabled={!!saving} onClick={() => pick(m.id)}>
              <span className="mode-head"><b>{m.name}</b>{m.active ? <span className="chip ok"><CheckCircle2 className="icon sm" aria-hidden="true" />Active</span>
                : saving === m.id ? <span className="chip mute">Saving…</span> : null}</span>
              <span className="mode-about">{m.about}</span>
              <span className="mode-effect">{m.effect}</span>
            </button>))}
        </div>
        <Notice ok={ok} err={err} onClose={() => { setOk(''); setErr('') }} />
      </Panel>

      <Panel title={<Title Icon={ShieldCheck}>Checks on every order</Title>}
        sub="These run on every order. The thresholds are set in the system, so they can't be changed here.">
        <div className="scroll"><table className="t rules-t">
          <thead><tr><th>Rule</th><th>What it does</th><th>Current setting</th><th>State</th></tr></thead>
          <tbody>{r.rules.map((x) => (
            <tr key={x.id}><td><b>{x.name}</b></td>
              <td>{x.about}<br /><small>{x.effect}</small></td>
              <td>{x.config}</td>
              <td>{x.state === 'Always on'
                ? <span className="chip mute" title="Fixed in the system"><Lock className="icon sm" aria-hidden="true" />Always on</span>
                : <span className="chip ok">{x.state}</span>}</td></tr>))}
          </tbody></table></div>
      </Panel>

      {status?.demo_mode && (
        <Panel title={<Title Icon={RotateCcw}>Demo data</Title>} sub="Start the demo again from the sample shops, products and orders.">
          <button type="button" className="ghost-bad" onClick={() => setReset({ busy: false, error: '' })}>
            <RotateCcw className="icon sm" aria-hidden="true" />Reset demo data…</button>
        </Panel>)}
      {reset && (
        <ConfirmDialog title="Reset demo data?" danger confirmLabel="Yes, reset everything" busy={reset.busy} error={reset.error}
          onConfirm={doReset} onCancel={() => setReset(null)}>
          <p>This puts the demo back to its sample state. It can't be undone.</p>
          <ul className="al">
            <li><b>Replaced:</b> all orders, chats, shops' dues and credit, payments, reminders, products and learned words.</li>
            <li><b>Back to default:</b> order mode (auto-ready) and the UPI ID.</li>
            <li><b>Kept:</b> staff accounts and the activity log (the reset is recorded there).</li>
          </ul>
        </ConfirmDialog>)}
    </>
  )
}
