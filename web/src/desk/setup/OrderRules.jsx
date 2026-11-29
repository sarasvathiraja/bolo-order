import {
  AlertTriangle, Boxes, CheckCircle2, Clock, Database, ExternalLink, Hash, Info, Lock, Pencil, Repeat, RotateCcw,
  ShieldCheck, SlidersHorizontal, Tag, UserRound,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { api } from '../../api.js'
import { href } from '../../route.js'
import { ConfirmDialog, Notice } from './common.jsx'

// Order rules: the processing mode and the match threshold (the two real settings), the checks the code always runs,
// and the safeguards built into the system. Changes stay pending until "Save changes".
const MODE_TEXT = {
  auto: ['Orders that pass all checks automatically move to Ready for billing.', 'Orders with any check issue go to Needs review.'],
  review: ['Every incoming order waits for staff approval, even if all checks pass.', 'Use this if you want full control over every order.'],
}
const ICONS = { credit: Database, confidence: Tag, review: UserRound, availability: Boxes, quantity: Hash, substitution: Repeat, cutoff: Clock }
const ABOUT = {
  credit: "Ensures dues + unbilled orders + this order stay within the shop's credit limit.",
  confidence: "Ensures the system is confident about the product and pack size from the shop's words.",
  review: 'Sends an order to Needs review when a check (credit limit or low match confidence) is not met.',
}
const SAFEGUARDS = [
  ['Order audit trail', 'All changes are tracked'],
  ['Access control', 'Only authorised users can approve overrides'],
  ['Data integrity', 'Prevents incorrect or duplicate orders'],
  ['Payment record protection', 'Keeps dues and settlements accurate'],
]

const Head = ({ Icon, title, chip, id }) => (
  <div className="rx-head">
    <Icon className="icon" aria-hidden="true" />
    <h2 id={id}>{title}</h2>
    <span className="rx-chip">{chip}</span>
  </div>
)

function LearnMore({ policy }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus() } }
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  return (
    <span className="rx-pop-wrap" ref={box}>
      <button type="button" className="rx-act" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <Info className="icon sm" aria-hidden="true" />Learn more</button>
      {open && (
        <div className="rx-pop" id={id} role="note">
          <b>When does a person review an order?</b>
          <p>Any check that fails (credit limit, low match confidence, stock found short) sends the order to <b>Needs review</b>.</p>
          <p>{policy === 'review'
            ? 'With "Review every order", every order also waits there, even when all checks pass.'
            : 'With "Auto-ready routine orders", orders that pass every check go straight to Ready for billing.'}</p>
          <p>Only a manager or owner can approve a credit override. Every approval is recorded in the order history.</p>
        </div>)}
    </span>
  )
}

export default function OrderRules({ status, refreshStatus }) {
  const [r, setR] = useState(null)
  const [mode, setMode] = useState(null)        // pending mode (null = unchanged)
  const [thr, setThr] = useState(null)          // pending threshold text (null = unchanged)
  const [editing, setEditing] = useState(false)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [saving, setSaving] = useState(false)
  const [reset, setReset] = useState(null)      // null | { busy, error }
  const thrInput = useRef(null)
  const load = () => api.rules().then(setR).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  useEffect(() => { if (editing) thrInput.current?.focus() }, [editing])

  if (!r) return <section className="panel">{err ? <Notice err={err} /> : <p className="sub">Loading rules…</p>}</section>

  const [lo, hi] = r.threshold_range || [60, 95]
  const policy = mode ?? r.policy
  const thrText = thr ?? String(r.match_threshold)
  const thrNum = Number(thrText)
  const thrErr = thr !== null && (!/^\d+$/.test(thrText.trim()) || thrNum < lo || thrNum > hi) ? `Enter a whole number from ${lo} to ${hi}.` : ''
  const modeDirty = mode !== null && mode !== r.policy
  const thrDirty = thr !== null && thrNum !== r.match_threshold
  const dirty = modeDirty || thrDirty
  const shownThr = thrErr ? r.match_threshold : thrNum

  const cancel = () => { setMode(null); setThr(null); setEditing(false); setErr(''); setOk('') }
  const save = async () => {
    if (!dirty || thrErr || saving) return
    setSaving(true); setErr(''); setOk('')
    try {
      let next = r
      if (modeDirty) next = await api.setMode(mode)
      if (thrDirty) next = await api.setThreshold(thrNum)
      setR(next); setMode(null); setThr(null); setEditing(false); refreshStatus?.()
      setOk('Changes saved. They apply to new orders; orders already placed stay as they are.')
    } catch (e) { setErr(e.message); load() } finally { setSaving(false) }
  }
  const doReset = async () => {
    setReset({ busy: true, error: '' })
    try { await api.resetDemo(); setReset(null); setOk('Demo data is back to the samples. Reloading…'); setTimeout(() => location.reload(), 900) }
    catch (e) { setReset({ busy: false, error: e.message }) }
  }
  const pickKey = (e, id) => {
    const ids = r.modes.map((m) => m.id)
    const i = ids.indexOf(id)
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const n = ids[(i + step + ids.length) % ids.length]
    setMode(n); e.currentTarget.parentElement.querySelector(`[data-mode="${n}"]`)?.focus()
  }

  const setting = (x) => {
    if (x.id === 'credit') return <>Shop-specific credit limits<br />(edited under <a href={href('setup', { tab: 'payments' })}>Payments</a>)</>
    if (x.id === 'review') return <>Triggered when any check flags the order<br />(works with the selected processing mode)</>
    if (x.id !== 'confidence') return x.config
    if (!editing) return <span className="rx-thr"><span>Product threshold: <b>{shownThr}%</b></span><span>Pack size threshold: <b>{shownThr}%</b></span></span>
    return (
      <div className={'rx-thr-edit' + (thrErr ? ' has-err' : '')}>
        <label htmlFor="thr-n">Product and pack size threshold</label>
        <div className="rx-thr-row">
          <input type="range" min={lo} max={hi} step={1} value={thrErr ? r.match_threshold : thrNum} aria-label="Threshold slider"
            onChange={(e) => setThr(e.target.value)} />
          <span className="rx-num"><input id="thr-n" ref={thrInput} type="number" inputMode="numeric" min={lo} max={hi} step={1} value={thrText}
            aria-invalid={thrErr ? true : undefined} aria-describedby="thr-msg"
            onChange={(e) => setThr(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !thrErr) setEditing(false) }} />%</span>
        </div>
        <small id="thr-msg" className={thrErr ? 'err' : 'hint'}>{thrErr || `Allowed ${lo}–${hi}%. Default ${r.threshold_default}%. Below it, the shop is asked to confirm.`}</small>
      </div>)
  }
  const action = (x) => {
    if (x.id === 'credit') return <a className="rx-act" href={href('setup', { tab: 'payments' })}>View in Payments<ExternalLink className="icon sm" aria-hidden="true" /></a>
    if (x.id === 'review') return <LearnMore policy={policy} />
    if (x.id === 'confidence') return editing
      ? <button type="button" className="rx-act" disabled={!!thrErr} onClick={() => setEditing(false)}><CheckCircle2 className="icon sm" aria-hidden="true" />Done</button>
      : <button type="button" className="rx-act" onClick={() => setEditing(true)} aria-label="Edit match confidence threshold"><Pencil className="icon sm" aria-hidden="true" />Edit</button>
    return null
  }
  const editable = new Set(['credit', 'confidence', 'review'])
  const rows = [...r.rules.filter((x) => editable.has(x.id)), ...r.rules.filter((x) => !editable.has(x.id))]

  return (
    <div className="rx">
      <header className="rx-title">
        <h1>Order rules</h1>
        <p>Control how incoming orders are processed and which checks are applied.</p>
      </header>

      <section className="panel rx-card" aria-labelledby="rx-mode">
        <Head Icon={SlidersHorizontal} id="rx-mode" title="Order processing mode" chip="Choose how orders move to billing" />
        <div className="rx-modes" role="radiogroup" aria-labelledby="rx-mode">
          {r.modes.map((m) => {
            const on = policy === m.id
            return (
              <button key={m.id} type="button" role="radio" aria-checked={on} data-mode={m.id} tabIndex={on ? 0 : -1}
                className={'rx-mode' + (on ? ' on' : '')} disabled={saving} onClick={() => setMode(m.id)} onKeyDown={(e) => pickKey(e, m.id)}>
                <span className="rx-radio" aria-hidden="true" />
                <span className="rx-mode-body">
                  <span className="rx-mode-head"><b>{m.name}</b>
                    {m.active && <span className="chip ok">Active</span>}
                    {on && !m.active && <span className="chip gold">Selected – not saved</span>}</span>
                  {(MODE_TEXT[m.id] || [m.about]).map((t) => <span key={t} className="rx-mode-about">{t}</span>)}
                </span>
              </button>)
          })}
        </div>
      </section>

      <section className="panel rx-card" aria-labelledby="rx-checks">
        <Head Icon={ShieldCheck} id="rx-checks" title="Checks on every order" chip="Rules that run automatically on all incoming orders" />
        <div className="scroll rx-scroll" tabIndex={0} aria-label="Checks table, scrolls sideways on small screens"><table className="t rx-t">
          <thead><tr><th>Rule</th><th>What it does</th><th>Current setting</th><th>Status</th><th><span className="sr">Action</span></th></tr></thead>
          <tbody>{rows.map((x) => {
            const Icon = ICONS[x.id] || ShieldCheck
            const on = editable.has(x.id)
            return (
              <tr key={x.id} className={on ? '' : 'fixed'}>
                <th scope="row"><span className="rx-rule"><Icon className="icon" aria-hidden="true" />{x.name}</span></th>
                <td>{ABOUT[x.id] || x.about}{!on && <><br /><small>{x.effect}</small></>}</td>
                <td>{setting(x)}</td>
                <td>{on
                  ? <span className="chip ok"><CheckCircle2 className="icon sm" aria-hidden="true" />Enabled</span>
                  : <span className="chip mute" title="Fixed in the system"><Lock className="icon sm" aria-hidden="true" />Always on</span>}</td>
                <td className="rx-act-cell">{action(x)}</td>
              </tr>)
          })}</tbody></table></div>
      </section>

      <section className="panel rx-card" aria-labelledby="rx-safe">
        <Head Icon={Lock} id="rx-safe" title="System safeguards" chip="Always on to keep your data and business safe" />
        <ul className="rx-safe">
          {SAFEGUARDS.map(([t, d]) => (
            <li key={t}><CheckCircle2 className="icon" aria-hidden="true" /><span><b>{t}</b><span>{d}</span></span></li>))}
        </ul>
      </section>

      <div className="rx-foot" role="region" aria-label="Save changes">
        <div className="rx-foot-msg" aria-live="polite">
          {dirty && !saving && <span className="chip gold"><AlertTriangle className="icon sm" aria-hidden="true" />You have unsaved changes</span>}
          <Notice ok={ok} err={err} onClose={() => { setOk(''); setErr('') }} />
        </div>
        <div className="rx-foot-btns">
          <button type="button" className="ghost" disabled={!dirty || saving} onClick={cancel}>Cancel</button>
          <button type="button" className="p" disabled={!dirty || saving || !!thrErr} onClick={save} aria-busy={saving}>
            {saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </div>

      {status?.demo_mode && (
        <section className="rx-demo" aria-labelledby="rx-demo">
          <div><h2 id="rx-demo">Demo data</h2><p>Start the demo again from the sample shops, products and orders.</p></div>
          <button type="button" className="ghost-bad small" onClick={() => setReset({ busy: false, error: '' })}>
            <RotateCcw className="icon sm" aria-hidden="true" />Reset demo data…</button>
        </section>)}
      {reset && (
        <ConfirmDialog title="Reset demo data?" danger confirmLabel="Yes, reset everything" busy={reset.busy} error={reset.error}
          onConfirm={doReset} onCancel={() => setReset(null)}>
          <p>This puts the demo back to its sample state. It can't be undone.</p>
          <ul className="al">
            <li><b>Replaced:</b> all orders, chats, shops' dues and credit, payments, reminders, products and learned words.</li>
            <li><b>Back to default:</b> order mode (auto-ready), match threshold (80%) and the UPI ID.</li>
            <li><b>Kept:</b> staff accounts and the activity log (the reset is recorded there).</li>
          </ul>
        </ConfirmDialog>)}
    </div>
  )
}
