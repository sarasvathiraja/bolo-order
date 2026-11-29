import { MoreHorizontal } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

// The ⋯ menu on one item. Keyboard: Enter/Space or ↓ opens, ↑/↓ move, Escape or Tab closes.
// Clicks stay inside the menu, so the order row behind it is never selected by accident.
export default function ItemMenu({ label, items }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const btn = useRef(null)
  const menu = useRef(null)
  const id = useId()
  const stop = (e) => e.stopPropagation()

  const place = () => {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    const w = 250
    const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8))
    const below = window.innerHeight - r.bottom > 260 || r.top < 260
    setPos(below ? { left, top: r.bottom + 4, width: w } : { left, bottom: window.innerHeight - r.top + 4, width: w })
  }
  const close = (focus = true) => { setOpen(false); if (focus) btn.current?.focus() }
  const toggle = () => { if (!open) place(); setOpen(!open) }  // placed before it shows, so focus can move into it
  useEffect(() => {
    if (!open) return
    const first = menu.current?.querySelector('[role=menuitem]:not([aria-disabled=true])')
    first?.focus()
    const away = (e) => { if (!menu.current?.contains(e.target) && !btn.current?.contains(e.target)) close(false) }
    const moved = () => close(false)
    document.addEventListener('mousedown', away)
    window.addEventListener('resize', moved)
    window.addEventListener('scroll', moved, true)
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('resize', moved); window.removeEventListener('scroll', moved, true) }
  }, [open])

  const keys = (e) => {
    e.stopPropagation()
    const all = [...(menu.current?.querySelectorAll('[role=menuitem]') || [])]
    const at = all.indexOf(document.activeElement)
    if (e.key === 'Escape') { e.preventDefault(); close() }
    else if (e.key === 'Tab') close(false)
    else if (e.key === 'ArrowDown') { e.preventDefault(); all[(at + 1) % all.length]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); all[(at - 1 + all.length) % all.length]?.focus() }
    else if (e.key === 'Home') { e.preventDefault(); all[0]?.focus() }
    else if (e.key === 'End') { e.preventDefault(); all[all.length - 1]?.focus() }
  }
  const pick = (it) => { if (it.disabled) return; close(); it.onSelect() }

  return (
    <span className="imenu" onClick={stop} onKeyDown={stop}>
      <button ref={btn} type="button" className="icon-btn dots" aria-label={label} aria-haspopup="menu" aria-expanded={open}
        aria-controls={open ? id : undefined} onClick={toggle}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); toggle() } }}>
        <MoreHorizontal className="icon" aria-hidden="true" /></button>
      {open && (
        <ul ref={menu} id={id} role="menu" aria-label={label} className="imenu-list" style={pos || { visibility: 'hidden' }} onKeyDown={keys}>
          {items.map((it) => (
            <li key={it.key} role="none">
              <button type="button" role="menuitem" tabIndex={-1} className={it.danger ? 'danger' : ''} aria-disabled={it.disabled || undefined}
                title={it.disabled ? it.hint : undefined} onClick={() => pick(it)}>
                {it.Icon && <it.Icon className="icon sm" aria-hidden="true" />}
                <span>{it.label}{it.disabled && it.hint && <small>{it.hint}</small>}</span>
              </button>
            </li>))}
        </ul>)}
    </span>
  )
}
