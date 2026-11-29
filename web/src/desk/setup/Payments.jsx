import { IndianRupee, Info, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, rupee } from '../../api.js'
import { permsOf } from '../../roles.js'
import { href } from '../../route.js'
import { Panel } from '../../ui.jsx'
import { CreditBar, RecordPayment } from '../money-ui.jsx'
import { Field, Notice, Title } from './common.jsx'

const UPI = /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/

// The distributor's UPI ID: what shops pay to. Saving only stores it; it doesn't prove the ID can receive money.
function UpiSettings({ refreshStatus }) {
  const [saved, setSaved] = useState(null)
  const [v, setV] = useState('')
  const [qr, setQr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [ok, setOk] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => { api.upi().then((u) => { setSaved(u); setV(u.upi_id || '') }).catch((e) => setErr(e.message)) }, [])
  const val = v.trim()
  const invalid = val && !UPI.test(val) ? 'Looks like name@bank, e.g. agarwaldist@okaxis.' : !val ? 'Enter your UPI ID.' : ''
  const dirty = saved && val !== (saved.upi_id || '')
  useEffect(() => {  // QR of the ID as typed, once it looks valid
    if (invalid) { setQr(null); return }
    const t = setTimeout(() => api.upiQr(val).then(setQr).catch(() => setQr(null)), 300)
    return () => clearTimeout(t)
  }, [val, invalid])
  const save = async (e) => {
    e.preventDefault(); setOk(''); setErr('')
    if (invalid) { setErr(invalid); return }
    setBusy(true)
    try {
      const r = await api.setUpi(val); setSaved({ ...saved, upi_id: r.upi_id, demo: r.demo }); refreshStatus?.()
      setOk(`Saved. Shops now see ${r.upi_id} on their pay button and QR.`)
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const demo = val.endsWith('@demo')
  return (
    <Panel title={<Title Icon={IndianRupee}>UPI for collecting dues</Title>} sub="Shops see this ID with their balance, as a pay button and a QR code.">
      {!saved ? (err ? <Notice err={err} /> : <p className="sub">Loading…</p>) : <div className="upi">
        <form onSubmit={save} noValidate>
          <Field label="Your UPI ID" error={val ? (UPI.test(val) ? '' : invalid) : dirty ? invalid : ''}
            hint="The ID on your business UPI app, e.g. agarwaldist@okaxis">
            {(a) => <input {...a} value={v} onChange={(e) => { setV(e.target.value); setOk('') }} placeholder="yourname@okaxis" maxLength={330} autoComplete="off" />}
          </Field>
          <p className="upi-state">
            {demo && <span className="chip gold">Demo UPI: can't receive money</span>}
            {dirty ? <span className="chip warn">Unsaved changes</span> : <span className="chip ok">Saved</span>}
          </p>
          <div className="btns"><button className="p" disabled={busy || !dirty || !!invalid}>{busy ? 'Saving…' : 'Save UPI ID'}</button>
            {dirty && <button type="button" onClick={() => { setV(saved.upi_id || ''); setErr('') }} disabled={busy}>Undo</button>}</div>
          <p className="mute-note"><Info className="icon sm" aria-hidden="true" /> Saving does not check that this ID can receive money.
            Scan the QR with your own UPI app and send ₹1 to make sure it reaches your account.</p>
          <Notice ok={ok} err={err} />
        </form>
        <figure className="qr">
          {qr ? <img src={'data:image/svg+xml;utf8,' + encodeURIComponent(qr.svg)} alt={`QR code for UPI ID ${qr.upi_id}`} width={168} height={168} />
            : <div className="qr-empty">{invalid ? 'A QR appears here for a valid UPI ID' : 'Making QR…'}</div>}
          <figcaption>{qr ? <>Preview{dirty ? ' (not saved yet)' : ''}: {qr.upi_id}</> : 'QR preview'}</figcaption>
        </figure>
      </div>}
    </Panel>
  )
}

// Every shop's money position, each figure linking to where it comes from, with payment entry.
function ShopPayments({ me }) {
  const [shops, setShops] = useState(null)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const load = () => api.shops().then((s) => setShops([...s].sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name)))).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  const perms = permsOf(me)
  return (
    <Panel title={<Title Icon={Wallet}>Shop payments</Title>}
      sub={<>Record money received. Each payment gets an ID and the shop gets a receipt. See all payments in <a href={href('money/payments')}>Money › Payments</a>.</>}>
      <Notice ok={ok} err={err} onClose={() => { setOk(''); setErr('') }} />
      {!shops ? (!err && <p className="sub">Loading shops…</p>) : shops.length === 0 ? <p className="empty">No shops yet.</p> :
        <div className="scroll"><table className="t pay-t"><thead><tr><th>Shop</th><th className="n">Dues</th><th className="n">Unbilled</th><th>Credit limit</th><th><span className="sr">Record</span></th></tr></thead>
          <tbody>{shops.map((s) => <tr key={s.id}>
            <td><a className="shop-link" href={href('shop/' + s.id)}><b>{s.name}</b></a>{s.area && <><br /><small>{s.area}</small></>}</td>
            <td className="n money"><a href={href('money/dues')} title="Open the dues list">{rupee(s.outstanding)}</a>{s.overdue > 0 && <><br /><small className="bad">{rupee(s.overdue)} overdue</small></>}</td>
            <td className="n money">{s.open > 0 ? <a href={href('orders', { show: 'all', q: s.name })} title="Orders not billed yet">{rupee(s.open)}</a> : <span className="quiet">—</span>}</td>
            <td><a href={href('money/risk')} className="limit-link" title="Open credit risk">{rupee(s.limit)}</a> <CreditBar pct={s.credit_used_pct} /></td>
            <td className="row-acts">{perms.payments && <RecordPayment rid={s.id} shop={s.name} hint={s.outstanding} label="Record"
              onDone={(m) => { setOk(m); load() }} />}</td></tr>)}</tbody></table></div>}
    </Panel>
  )
}

export default function Payments({ refreshStatus, me }) {
  return <><UpiSettings refreshStatus={refreshStatus} /><ShopPayments me={me} /></>
}
