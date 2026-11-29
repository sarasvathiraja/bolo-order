import { AlertTriangle, CheckCircle2, X } from 'lucide-react'
import { useEffect, useId, useRef } from 'react'

// Small pieces shared by the Setup screens.

// Section heading: icon + short title.
export const Title = ({ Icon, children }) => <span className="ttl"><Icon className="icon" aria-hidden="true" />{children}</span>

// A labelled input with its own inline error and hint, wired up for screen readers.
export function Field({ label, error, hint, className = '', children }) {
  const id = useId()
  const child = typeof children === 'function' ? children({ id, 'aria-invalid': error ? true : undefined,
    'aria-describedby': error || hint ? id + '-msg' : undefined }) : children
  return (
    <div className={'fld ' + className + (error ? ' has-err' : '')}>
      <label htmlFor={id}>{label}</label>
      {child}
      {(error || hint) && <small id={id + '-msg'} className={error ? 'err' : 'hint'}>{error || hint}</small>}
    </div>
  )
}

// Success or error line after an action. Errors are announced at once; success politely.
export function Notice({ ok, err, onClose }) {
  if (!ok && !err) return null
  return (
    <p className={'notice ' + (err ? 'n-bad' : 'n-ok')} role={err ? 'alert' : 'status'}>
      {err ? <AlertTriangle className="icon sm" aria-hidden="true" /> : <CheckCircle2 className="icon sm" aria-hidden="true" />}
      <span>{err || ok}</span>
      {onClose && <button type="button" className="icon-btn" aria-label="Dismiss" onClick={onClose}><X className="icon sm" /></button>}
    </p>
  )
}

// Confirmation before anything that can't be undone easily. Esc or Cancel closes; Tab stays inside.
export function ConfirmDialog({ title, children, confirmLabel = 'Confirm', danger = false, busy = false, error = '', onConfirm, onCancel,
  confirmDisabled = false }) {
  const box = useRef(null)
  const cancel = useRef(null)
  const id = useId()
  useEffect(() => {
    const before = document.activeElement
    cancel.current?.focus()
    return () => before?.focus?.()
  }, [])
  const keys = (e) => {
    if (e.key === 'Escape' && !busy) { e.stopPropagation(); onCancel() }
    if (e.key !== 'Tab') return
    const f = [...box.current.querySelectorAll('button:not([disabled]), input:not([disabled]), select, a[href]')]
    if (!f.length) return
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus() }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus() }
  }
  return (
    <div className="dlg-back" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel() }}>
      <div className="dlg" role="dialog" aria-modal="true" aria-labelledby={id} ref={box} onKeyDown={keys}>
        <h3 id={id}>{danger && <AlertTriangle className="icon" aria-hidden="true" />}{title}</h3>
        <div className="dlg-body">{children}</div>
        {error && <p className="notice n-bad" role="alert"><AlertTriangle className="icon sm" aria-hidden="true" /><span>{error}</span></p>}
        <div className="btns">
          <button type="button" className={danger ? 'danger-btn' : 'p'} disabled={busy || confirmDisabled} onClick={onConfirm}>
            {busy ? 'Working…' : confirmLabel}</button>
          <button type="button" ref={cancel} onClick={onCancel} disabled={busy}>Cancel</button>
        </div>
      </div>
    </div>
  )
}

export const fmtWhen = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}
