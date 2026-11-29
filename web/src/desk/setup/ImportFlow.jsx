import { ArrowRight, Download, FileUp, RotateCcw } from 'lucide-react'
import { useRef, useState } from 'react'
import { api, rupee } from '../../api.js'
import { Notice } from './common.jsx'

const show = (v) => (Array.isArray(v) ? v.join(', ') || 'none' : v === '' || v === null || v === undefined ? 'blank' : String(v))

// Upload → check → preview every change → confirm → summary. Nothing is saved until "Import".
export default function ImportFlow({ onImported }) {
  const [file, setFile] = useState(null)
  const [pv, setPv] = useState(null)
  const [step, setStep] = useState('pick')  // pick | checking | preview | importing | done
  const [res, setRes] = useState(null)
  const [err, setErr] = useState('')
  const input = useRef(null)
  const choose = async (f) => {
    if (!f) return
    setErr(''); setRes(null); setPv(null)
    if (!/\.(csv|xlsx)$/i.test(f.name)) { setErr('Please choose a .csv or .xlsx file.'); return }
    if (f.size > 2 * 1024 * 1024) { setErr('The file is larger than 2 MB. Split it into smaller files.'); return }
    setFile(f); setStep('checking')
    try { setPv(await api.previewImport(f)); setStep('preview') } catch (x) { setErr(x.message); setStep('pick') }
  }
  const run = async () => {
    setStep('importing'); setErr('')
    try { const r = await api.importProducts(file); setRes(r); setStep('done'); onImported?.() } catch (x) { setErr(x.message); setStep('preview') }
  }
  const restart = () => { setFile(null); setPv(null); setRes(null); setErr(''); setStep('pick') }
  const changes = pv ? pv.counts.new + pv.counts.update : 0

  return (
    <div className="import">
      <ol className="steps" aria-label="Import steps">
        {[['pick', 'Choose file'], ['preview', 'Check changes'], ['done', 'Done']].map(([k, l], i) => (
          <li key={k} className={(step === k || (k === 'pick' && step === 'checking') || (k === 'preview' && step === 'importing')) ? 'on' : ''}>{i + 1}. {l}</li>))}
      </ol>
      {(step === 'pick' || step === 'checking') && <>
        <p className="sub">Columns: <b>sku, name, price, stock</b> (required), and category, brand, pack_rank, per_carton, aliases, description.
          Existing SKUs are updated; a blank cell keeps the current value. You see every change before anything is saved.</p>
        <div className="btns">
          <button type="button" className="p" disabled={step === 'checking'} onClick={() => input.current.click()}>
            <FileUp className="icon sm" aria-hidden="true" />{step === 'checking' ? 'Checking the file…' : 'Choose CSV or Excel file'}</button>
          <input ref={input} type="file" accept=".csv,.xlsx" hidden onChange={(e) => { choose(e.target.files[0]); e.target.value = '' }} aria-label="Product file" />
          <a className="button" href="/api/products/template.csv" download><Download className="icon sm" aria-hidden="true" />Download template</a>
        </div>
      </>}
      <Notice err={err} />
      {pv && (step === 'preview' || step === 'importing') && <>
        <p className="sub">File <b>{file.name}</b>. Nothing has been saved yet.</p>
        <div className="pv-counts">
          <span className="chip ok">{pv.counts.new} new</span><span className="chip gold">{pv.counts.update} will change</span>
          <span className="chip mute">{pv.counts.unchanged} unchanged</span>
          <span className={'chip ' + (pv.invalid_count ? 'bad' : 'mute')}>{pv.invalid_count} can't be used</span>
        </div>
        {pv.duplicates.length > 0 && <p className="notice n-warn">The file lists {pv.duplicates.join(', ')} more than once. Only the first row of each is used.</p>}
        {pv.counts.update > 0 && <><h4>Existing products that will change</h4>
          <div className="scroll"><table className="t"><thead><tr><th>SKU</th><th>Product</th><th>Change</th></tr></thead>
            <tbody>{pv.rows.filter((r) => r.status === 'update').map((r) => <tr key={r.sku}><td><small>{r.sku}</small></td><td>{r.name}{r.was_removed && <> <span className="chip gold">removed: comes back</span></>}</td>
              <td>{r.changes.map((c) => <div key={c.field} className="chg"><b>{c.label}</b> <s>{show(c.from)}</s> <ArrowRight className="icon sm" aria-hidden="true" /> {show(c.to)}</div>)}</td></tr>)}</tbody></table></div></>}
        {pv.counts.new > 0 && <><h4>New products</h4>
          <div className="scroll"><table className="t"><thead><tr><th>SKU</th><th>Product</th><th className="n">Price</th><th className="n">Stock</th></tr></thead>
            <tbody>{pv.rows.filter((r) => r.status === 'new').map((r) => <tr key={r.sku}><td><small>{r.sku}</small></td><td>{r.name}</td>
              <td className="n money">{rupee(r.price)}</td><td className="n">{r.stock}</td></tr>)}</tbody></table></div></>}
        {pv.invalid_count > 0 && <><h4>Rows that can't be used</h4>
          <ul className="al">{pv.invalid.map((x) => <li key={x.row}>Row {x.row}{x.sku ? ` (${x.sku})` : ''}: {x.reason}</li>)}</ul>
          {pv.invalid_count > pv.invalid.length && <p className="sub">…and {pv.invalid_count - pv.invalid.length} more.</p>}</>}
        <div className="btns">
          <button type="button" className="p" disabled={!changes || step === 'importing'} onClick={run}>
            {step === 'importing' ? 'Importing…' : changes ? `Import ${changes} product${changes > 1 ? 's' : ''}` : 'Nothing to import'}</button>
          <button type="button" onClick={restart} disabled={step === 'importing'}>Choose another file</button>
        </div>
      </>}
      {step === 'done' && res && <>
        <Notice ok={`Imported. ${res.added} added, ${res.updated} updated, ${res.unchanged ?? 0} unchanged${res.skipped_count ? `, ${res.skipped_count} rows skipped` : ''}. You now have ${res.total_products} products.`} />
        {res.skipped_count > 0 && <ul className="al">{res.skipped.map((x) => <li key={x.row}>Row {x.row}: {x.reason}</li>)}</ul>}
        <div className="btns"><button type="button" onClick={restart}><RotateCcw className="icon sm" aria-hidden="true" />Import another file</button></div>
      </>}
    </div>
  )
}
