import { Check, Info, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { api } from '../../api.js'
import { ConfirmDialog, Notice, fmtWhen } from './common.jsx'

const SOURCE = { brand: ['Brand', 'info'], catalogue: ['Catalogue', 'ok'], learned: ['Learned', 'gold'] }
export const SourceChip = ({ s }) => <span className={'chip ' + SOURCE[s][1]}>{SOURCE[s][0]}</span>

export const AiNote = () => (
  <p className="mute-note"><Info className="icon sm" aria-hidden="true" /> Words come from two places: the <b>catalogue</b> (entered here or
    imported) and <b>learned</b> (saved when staff correct a line in an order, for that one shop). The AI model only suggests matches while
    reading an order; its guesses are never saved as words.</p>
)

// One catalogue word: shown as a chip, edited in place.
function WordChip({ sku, w, onChanged, onError, owner }) {
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  if (w.source === 'brand') return <span className="wchip brand" title="The brand always matches this product">{w.word}<SourceChip s="brand" /></span>
  const save = async (e) => {
    e.preventDefault()
    if (!edit.trim() || edit.trim().toLowerCase() === w.word) { setEdit(null); return }
    setBusy(true)
    try { const r = await api.editWord(sku, w.word, edit); setEdit(null); onChanged(`Changed "${w.word}" to "${edit.trim().toLowerCase()}".`, r.also_used_by) }
    catch (x) { onError(x.message) } finally { setBusy(false) }
  }
  const remove = async () => {
    setBusy(true)
    try { await api.removeWord(sku, w.word); setConfirm(false); onChanged(`Removed "${w.word}".`) } catch (x) { onError(x.message); setConfirm(false) } finally { setBusy(false) }
  }
  if (edit !== null) {
    return <form className="wchip editing" onSubmit={save}>
      <input autoFocus value={edit} onChange={(e) => setEdit(e.target.value)} maxLength={60} aria-label={`Change "${w.word}"`}
        onKeyDown={(e) => { if (e.key === 'Escape') setEdit(null) }} />
      <button className="icon-btn" aria-label="Save word" disabled={busy}><Check className="icon sm" /></button>
      <button type="button" className="icon-btn" aria-label="Cancel" onClick={() => setEdit(null)}><X className="icon sm" /></button></form>
  }
  return <><span className="wchip">{w.word}
    {owner && <><button type="button" className="icon-btn" aria-label={`Edit "${w.word}"`} title="Edit" onClick={() => setEdit(w.word)}><Pencil className="icon sm" /></button>
      <button type="button" className="icon-btn danger" aria-label={`Remove "${w.word}"`} title="Remove" onClick={() => setConfirm(true)}><Trash2 className="icon sm" /></button></>}</span>
    {confirm && <ConfirmDialog title={`Remove "${w.word}"?`} danger confirmLabel="Remove word" busy={busy} onConfirm={remove} onCancel={() => setConfirm(false)}>
      <p>Shops saying "{w.word}" will no longer be matched to this product directly. Past orders don't change.</p></ConfirmDialog>}
  </>
}

// All words for one product, by source, with add / edit / remove (owner).
export function WordsEditor({ entry, onChanged, owner = true }) {
  const [word, setWord] = useState('')
  const [busy, setBusy] = useState(false)
  const [ok, setOk] = useState('')
  const [err, setErr] = useState('')
  const [forget, setForget] = useState(null)
  const changed = (msg, also) => { setErr(''); setOk(msg + (also?.length ? ` Also a word for ${also.join(', ')}: shops saying it will be asked which one.` : '')); onChanged() }
  const add = async (e) => {
    e.preventDefault(); setErr(''); setOk('')
    const w = word.trim().toLowerCase()
    if (!w) { setErr('Type the word or phrase a shop says.'); return }
    if (entry.words.some((x) => x.word === w)) { setErr(`"${w}" is already a word for this product.`); return }
    setBusy(true)
    try { const r = await api.addWord(entry.sku, w); setWord(''); changed(`Added "${w}".`, r.also_used_by) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const doForget = async () => {
    setForget({ ...forget, busy: true })
    try { await api.forgetLearned(forget.retailer_id, forget.phrase); setForget(null); changed(`Forgot "${forget.phrase}" for ${forget.shop}.`) }
    catch (x) { setForget({ ...forget, busy: false, error: x.message }) }
  }
  return (
    <div className="words">
      <h4>From the catalogue</h4>
      <div className="wchips">{entry.words.map((w) => <WordChip key={w.word} sku={entry.sku} w={w} owner={owner} onChanged={changed} onError={setErr} />)}</div>
      {owner && <form className="word-add" onSubmit={add}>
        <input value={word} onChange={(e) => setWord(e.target.value)} placeholder="Add a word shops say, e.g. laal sabun" maxLength={60} aria-label={`New word for ${entry.name}`} />
        <button className="small p" disabled={busy}><Plus className="icon sm" aria-hidden="true" />{busy ? 'Adding…' : 'Add word'}</button></form>}
      <h4>Learned from staff corrections</h4>
      {entry.learned.length === 0 ? <p className="sub">None yet. When staff correct a line to this product, the shop's words are saved here.</p>
        : <ul className="learned">{entry.learned.map((l) => <li key={l.retailer_id + l.phrase}>
          <span>"{l.phrase}"</span><small>{l.shop} · {l.at ? fmtWhen(l.at) : ''}</small>
          {owner && <button type="button" className="small ghost" onClick={() => setForget({ ...l })}>Forget</button>}</li>)}</ul>}
      <Notice ok={ok} err={err} onClose={() => { setOk(''); setErr('') }} />
      {forget && <ConfirmDialog title={`Forget "${forget.phrase}"?`} danger confirmLabel="Forget word" busy={forget.busy} error={forget.error}
        onConfirm={doForget} onCancel={() => setForget(null)}>
        <p>{forget.shop} said "{forget.phrase}" and staff matched it to {entry.name}. After this, the next time they say it, the system reads it fresh
          and may ask them.</p></ConfirmDialog>}
    </div>
  )
}

// Every word and the product it points to, to see the whole mapping at once.
export function WordsTable({ vocab, onEdit }) {
  const [q, setQ] = useState('')
  const [src, setSrc] = useState('')
  const rows = vocab.filter((p) => p.active).flatMap((p) => [
    ...p.words.map((w) => ({ key: p.sku + w.word, word: w.word, source: w.source, p, who: '' })),
    ...p.learned.map((l) => ({ key: p.sku + l.retailer_id + l.phrase, word: l.phrase, source: 'learned', p, who: l.shop })),
  ]).filter((r) => (!src || r.source === src) && (!q || (r.word + ' ' + r.p.name + ' ' + r.p.sku).toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => a.word.localeCompare(b.word))
  const [n, setN] = useState(30)
  return (
    <>
      <div className="filters">
        <select value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Where the word came from">
          <option value="">All sources</option><option value="catalogue">Catalogue</option><option value="brand">Brand</option><option value="learned">Learned</option></select>
        <input className="grow" value={q} onChange={(e) => { setQ(e.target.value); setN(30) }} placeholder="Search a word or product" aria-label="Search words" />
        <span className="sub">{rows.length} words</span>
      </div>
      {rows.length === 0 ? <p className="empty">No words match. Try another search or source.</p> : <>
        <div className="scroll"><table className="t"><thead><tr><th>Shops say</th><th>Matches</th><th>Source</th><th /></tr></thead>
          <tbody>{rows.slice(0, n).map((r) => <tr key={r.key}><td><b>{r.word}</b></td><td>{r.p.name} <small>{r.p.sku}</small></td>
            <td><SourceChip s={r.source} />{r.who && <small> {r.who}</small>}</td>
            <td className="row-acts"><button type="button" className="small" onClick={() => onEdit(r.p.sku)}>Manage words</button></td></tr>)}</tbody></table></div>
        {rows.length > n && <div className="btns"><button type="button" className="small" onClick={() => setN(n + 50)}>Show 50 more</button>
          <button type="button" className="small ghost" onClick={() => setN(rows.length)}>Show all {rows.length}</button></div>}
      </>}
      <AiNote />
    </>
  )
}
