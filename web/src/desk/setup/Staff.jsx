import { ArrowLeft, Eye, EyeOff, KeyRound, Power, UserPlus, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../../api.js'
import { ROLE_LABEL } from '../../roles.js'
import { navigate } from '../../route.js'
import { Panel } from '../../ui.jsx'
import { ConfirmDialog, Field, Notice, Title, fmtWhen } from './common.jsx'

const RANK = { owner: 0, manager: 1, staff: 2, sales: 3 }
const ROLES = [['sales', 'Sales: own shops, reminders, taking orders by phone'], ['staff', 'Order desk: orders, product matches, calls'],
  ['manager', 'Manager: + credit overrides, rejecting, billing, payments'], ['owner', 'Owner: everything, + settings, products, staff']]
const roleNote = (k) => ROLES.find(([r]) => r === k)[1].split(': ')[1]
const PERM = { remind: 'Reminders', match: 'Fix matches', approve: 'Approve', call: 'Calls', override: 'Credit overrides', reject: 'Reject',
  export: 'Billing', payments: 'Payments', settings: 'Settings' }
const USERNAME = /^[a-z][a-z0-9._-]{2,31}$/

export function passwordProblem(pw, username) {
  if (pw.length < 8) return 'At least 8 characters.'
  if (/^[a-zA-Z]+$/.test(pw) || /^\d+$/.test(pw)) return 'Mix letters with numbers or symbols.'
  if (username && pw.toLowerCase() === username.toLowerCase()) return "Can't be the same as the username."
  return ''
}

function PasswordInput({ value, onChange, a, show, setShow, autoComplete = 'new-password' }) {
  return <span className="pw">
    <input {...a} type={show ? 'text' : 'password'} value={value} onChange={onChange} autoComplete={autoComplete} maxLength={200} />
    <button type="button" className="icon-btn" aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}>
      {show ? <EyeOff className="icon sm" /> : <Eye className="icon sm" />}</button></span>
}

function AddStaff({ list, onAdded, onCancel }) {
  const [f, setF] = useState({ name: '', username: '', role: 'staff', password: '' })
  const [show, setShow] = useState(false)
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const u = f.username.trim().toLowerCase()
  const errs = {
    name: !f.name.trim() ? 'Name is required.' : '',
    username: !u ? 'Username is required.' : !USERNAME.test(u) ? '3–32 letters, numbers, dot, dash or underscore, starting with a letter.'
      : list.some((x) => x.username === u) ? 'That username is taken. Try another.' : '',
    password: passwordProblem(f.password, u),
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const submit = async (e) => {
    e.preventDefault(); setTried(true); setErr('')
    if (Object.values(errs).some(Boolean)) return
    setBusy(true)
    try { const r = await api.addStaff({ ...f, username: u, name: f.name.trim() }); onAdded(`Added ${r.name}. They can sign in as "${r.username}" now.`) }
    catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const show_ = (k) => (tried || (k === 'username' && u && errs.username.includes('taken')) ? errs[k] : '')
  return (
    <form className="staff-form" onSubmit={submit} noValidate aria-label="Add staff">
      <h3 className="full">Add a person</h3>
      <Field label="Full name" error={show_('name')}>{(a) => <input {...a} value={f.name} onChange={set('name')} maxLength={60} autoFocus />}</Field>
      <Field label="Username" error={show_('username')} hint="They type this to sign in">
        {(a) => <input {...a} value={f.username} onChange={set('username')} maxLength={32} autoComplete="off" autoCapitalize="none" />}</Field>
      <Field label="Role" className="full" hint={roleNote(f.role)}>{(a) => <select {...a} value={f.role} onChange={set('role')}>{ROLES.map(([k]) => <option key={k} value={k}>{ROLE_LABEL[k]}</option>)}</select>}</Field>
      <Field label="Password" className="full" error={show_('password')} hint="8+ characters, letters and numbers. Share it with them in person.">
        {(a) => <PasswordInput a={a} value={f.password} onChange={set('password')} show={show} setShow={setShow} />}</Field>
      <div className="full"><Notice err={err} /></div>
      <div className="btns full"><button className="p" disabled={busy}><UserPlus className="icon sm" aria-hidden="true" />{busy ? 'Adding…' : 'Add staff'}</button>
        <button type="button" onClick={onCancel} disabled={busy}>Cancel</button></div>
    </form>
  )
}

// One person: change name or role, reset password, turn off or on, and their history.
function StaffDetails({ username, me, list, onChanged }) {
  const [u, setU] = useState(null)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState('')
  const [confirm, setConfirm] = useState(null)  // { kind, busy, error }
  const load = () => api.staffMember(username).then((x) => { setU(x); setName(x.name); setRole(x.role) }).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [username])
  const back = () => navigate('setup', { tab: 'staff' })
  if (!u) return <Panel title={<Title Icon={Users}>Staff</Title>} actions={<button type="button" className="small" onClick={back}><ArrowLeft className="icon sm" aria-hidden="true" />All staff</button>}>
    {err ? <Notice err={err} /> : <p className="sub">Loading…</p>}</Panel>
  const self = u.username === me?.username
  const owners = list.filter((x) => x.role === 'owner' && x.active)
  const lastOwner = u.role === 'owner' && u.active && owners.length === 1 && owners[0].username === u.username
  const done = async (msg) => { setOk(msg); setErr(''); await load(); onChanged() }
  const run = async (key, fn, msg) => {
    setBusy(key); setOk(''); setErr('')
    try { await fn(); await done(msg); return true } catch (x) { setErr(x.message); return false } finally { setBusy('') }
  }
  const pwErr = pw ? passwordProblem(pw, u.username) : ''
  const lower = RANK[role] > RANK[u.role]
  const doConfirm = async () => {
    setConfirm({ ...confirm, busy: true })
    try {
      if (confirm.kind === 'role') await api.editStaff(u.username, { role })
      else await api.setStaffActive(u.username, !u.active)
      const msg = confirm.kind === 'role' ? `${u.name} is now ${ROLE_LABEL[role]}. It applies from their next action.`
        : u.active ? `${u.name} is turned off. They can't sign in, and any open session stops working.` : `${u.name} can sign in again.`
      setConfirm(null); await done(msg)
    } catch (x) { setConfirm({ ...confirm, busy: false, error: x.message }) }
  }
  return (
    <Panel title={<Title Icon={Users}>{u.name}</Title>} actions={<button type="button" className="small" onClick={back}><ArrowLeft className="icon sm" aria-hidden="true" />All staff</button>}>
      <p className="shop-meta"><span>Username <b>{u.username}</b></span><span className={'role r-' + u.role}>{ROLE_LABEL[u.role]}</span>
        <span className={'chip ' + (u.active ? 'ok' : 'mute')}>{u.active ? 'Active' : 'Turned off'}</span>
        {u.demo && <span className="chip mute">sample account</span>}{self && <span className="chip info">You</span>}</p>
      <p className="sub">Can: {u.can}.</p>
      <p className="perm-list">{u.perms.map((p) => <span key={p} className="chip mute">{PERM[p] || p}</span>)}</p>
      <Notice ok={ok} err={err} onClose={() => { setOk(''); setErr('') }} />

      <div className="staff-edit">
        <form onSubmit={(e) => { e.preventDefault(); if (name.trim() && name.trim() !== u.name) run('name', () => api.editStaff(u.username, { name: name.trim() }), 'Name saved.') }}>
          <Field label="Name" error={!name.trim() ? 'Name is required.' : ''}>{(a) => <input {...a} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />}</Field>
          <button className="small" disabled={busy === 'name' || !name.trim() || name.trim() === u.name}>{busy === 'name' ? 'Saving…' : 'Save name'}</button>
        </form>
        <form onSubmit={(e) => { e.preventDefault(); if (role !== u.role) setConfirm({ kind: 'role' }) }}>
          <Field label="Role" hint={self ? "You can't change your own role." : lastOwner ? 'The only active owner keeps the owner role.'
            : role !== u.role ? roleNote(role) + '. Applies from their next action.' : 'Applies from their next action'}>
            {(a) => <select {...a} value={role} onChange={(e) => setRole(e.target.value)} disabled={self || lastOwner}>
              {ROLES.map(([k]) => <option key={k} value={k}>{ROLE_LABEL[k]}</option>)}</select>}</Field>
          <button className="small" disabled={self || lastOwner || role === u.role}>Change role</button>
        </form>
        <form onSubmit={(e) => { e.preventDefault(); if (pw && !pwErr) run('pw', () => api.resetStaffPassword(u.username, pw), `New password set for ${u.name}. Their old password no longer works.`).then((good) => good && setPw('')) }}>
          <Field label="New password" error={pwErr} hint="Share it with them in person">
            {(a) => <PasswordInput a={a} value={pw} onChange={(e) => setPw(e.target.value)} show={show} setShow={setShow} />}</Field>
          <button className="small" disabled={busy === 'pw' || !pw || !!pwErr}><KeyRound className="icon sm" aria-hidden="true" />{busy === 'pw' ? 'Saving…' : 'Reset password'}</button>
        </form>
        <div>
          <span className="fld-label">Access</span>
          {self ? <p className="sub">You can't turn off your own account.</p> : lastOwner && u.active ? <p className="sub">The only active owner can't be turned off. Make someone else an owner first.</p>
            : <button type="button" className={u.active ? 'ghost-bad' : 'p'} onClick={() => setConfirm({ kind: 'active' })}>
              <Power className="icon sm" aria-hidden="true" />{u.active ? 'Turn off account' : 'Turn on account'}</button>}
        </div>
      </div>

      <h3>Changes to this account</h3>
      {u.history.length === 0 ? <p className="sub">No changes recorded yet.</p>
        : <ul className="timeline wide">{u.history.map((a, i) => <li key={i}><time>{fmtWhen(a.at)}</time><span>{a.text}</span><b className="by">{a.by}</b></li>)}</ul>}
      <h3>What {u.name} changed</h3>
      {u.activity.length === 0 ? <p className="sub">Nothing in the activity log yet. Order actions are in each order's own history.</p>
        : <ul className="timeline wide">{u.activity.map((a, i) => <li key={i}><time>{fmtWhen(a.at)}</time><span>{a.text}</span><b className="by">{a.kind}</b></li>)}</ul>}

      {confirm?.kind === 'role' && <ConfirmDialog title={`Make ${u.name} ${ROLE_LABEL[role]}?`} danger={lower} confirmLabel={`Yes, make ${ROLE_LABEL[role]}`}
        busy={confirm.busy} error={confirm.error} onConfirm={doConfirm} onCancel={() => setConfirm(null)}>
        <p>{ROLE_LABEL[u.role]} → <b>{ROLE_LABEL[role]}</b>. {roleNote(role)}.</p>
        <p className="sub">It applies from their next action; they don't need to sign in again.</p></ConfirmDialog>}
      {confirm?.kind === 'active' && <ConfirmDialog title={u.active ? `Turn off ${u.name}?` : `Turn on ${u.name}?`} danger={u.active}
        confirmLabel={u.active ? 'Turn off' : 'Turn on'} busy={confirm.busy} error={confirm.error} onConfirm={doConfirm} onCancel={() => setConfirm(null)}>
        {u.active ? <p>{u.name} won't be able to sign in, and a session they have open stops working at once. Their past actions stay in the records.
          You can turn the account on again later.</p> : <p>{u.name} can sign in again with their current password.</p>}</ConfirmDialog>}
    </Panel>
  )
}

export default function Staff({ me, user }) {
  const [list, setList] = useState(null)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState('')
  const [adding, setAdding] = useState(false)
  const load = () => api.staff().then(setList).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  if (user) return <StaffDetails username={user} me={me} list={list || []} onChanged={load} />
  const open = (u) => navigate('setup', { tab: 'staff', user: u.username })
  return (
    <Panel title={<Title Icon={Users}>Staff</Title>} sub="Each person signs in with their own account. The records name who did what."
      actions={!adding && <button type="button" className="p" onClick={() => { setOk(''); setAdding(true) }}><UserPlus className="icon sm" aria-hidden="true" />Add staff</button>}>
      <Notice ok={ok} err={err} onClose={() => { setOk(''); setErr('') }} />
      {adding && <AddStaff list={list || []} onCancel={() => setAdding(false)} onAdded={(m) => { setAdding(false); setOk(m); load() }} />}
      {!list ? (!err && <p className="sub">Loading staff…</p>) :
        <div className="scroll"><table className="t staff-t"><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Can do</th><th>Status</th></tr></thead>
          <tbody>{[...list].sort((a, b) => (b.active - a.active) || RANK[a.role] - RANK[b.role] || a.name.localeCompare(b.name)).map((u) => (
            <tr key={u.username} className={u.active ? '' : 'off'}>
              <td><button type="button" className="link" onClick={() => open(u)}>{u.name}</button>{u.demo && <> <span className="chip mute">sample</span></>}
                {u.username === me?.username && <> <span className="chip info">You</span></>}</td>
              <td>{u.username}</td><td><span className={'role r-' + u.role}>{ROLE_LABEL[u.role] || u.role}</span></td>
              <td><small>{u.can}</small></td>
              <td><span className={'chip ' + (u.active ? 'ok' : 'mute')}>{u.active ? 'Active' : 'Turned off'}</span></td>
            </tr>))}
          </tbody></table></div>}
    </Panel>
  )
}
