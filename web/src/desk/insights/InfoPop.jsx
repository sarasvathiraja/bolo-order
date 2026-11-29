import { Info, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { DEFS } from './defs.js'

// One info popover for every figure: definition, formula, time period, actual or estimate, limits.
// Opens on click or Enter/Space, closes on Escape, the close button or a click outside; focus goes in and comes back.
export default function InfoPop({ k, light = false }) {
  const d = DEFS[k]
  const [open, setOpen] = useState(false)
  const btn = useRef(null)
  const box = useRef(null)
  const id = useId()
  const close = (refocus = true) => { setOpen(false); if (refocus) btn.current?.focus() }

  useEffect(() => {
    if (!open) return
    box.current?.focus()
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
    const onDown = (e) => { if (!box.current?.contains(e.target) && !btn.current?.contains(e.target)) close(false) }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown) }
  }, [open])

  if (!d) return null
  return (
    <span className={'ipop-wrap' + (light ? ' on-dark' : '')}>
      <button ref={btn} type="button" className="ipop-btn" aria-label={`About “${d.title}”`} aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }}>
        <Info className="icon sm" aria-hidden="true" />
      </button>
      {open && (
        <div ref={box} id={id} className="ipop" role="dialog" aria-label={`About ${d.title}`} tabIndex={-1}
          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== btn.current) setOpen(false) }}>
          <div className="ipop-head">
            <b>{d.title}</b>
            <span className={'chip ' + (d.kind === 'estimate' ? 'warn' : 'ok')}>{d.kind === 'estimate' ? 'Estimate' : 'Actual count'}</span>
            <button type="button" className="ipop-x" aria-label="Close" onClick={() => close()}><X className="icon sm" aria-hidden="true" /></button>
          </div>
          <dl>
            <dt>What it means</dt><dd>{d.def}</dd>
            <dt>How it’s worked out</dt><dd>{d.formula}</dd>
            <dt>Time period</dt><dd>{d.period}</dd>
            <dt>Good to know</dt><dd>{d.limits}</dd>
          </dl>
        </div>)}
    </span>
  )
}
