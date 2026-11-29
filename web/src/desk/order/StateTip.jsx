import { useId, useRef, useState } from 'react'
import { stateInfo } from './explain.js'

// Wraps the status chip: hover or focus shows what the status means and what this person can do next.
// It only explains; clicking it does nothing of its own.
export default function StateTip({ o, perms, children }) {
  const [pos, setPos] = useState(null)
  const ref = useRef(null)
  const id = useId()
  const info = stateInfo(o, perms)
  const next = info.next.filter(Boolean)
  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const w = 280
    const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8))
    setPos(window.innerHeight - r.bottom > 170 ? { left, top: r.bottom + 6, width: w } : { left, bottom: window.innerHeight - r.top + 6, width: w })
  }
  const hide = () => setPos(null)
  return (
    <span ref={ref} className="statetip" tabIndex={0} aria-describedby={id} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}
      onKeyDown={(e) => { if (e.key === 'Escape' && pos) { e.stopPropagation(); hide() } }}>
      {children}
      <span id={id} role="tooltip" className={'tip' + (pos ? ' on' : '')} style={pos || undefined}>
        <span className="tip-what">{info.explain}</span>
        {next.length > 0 && <><span className="tip-h">You can</span><span className="tip-next">{next.map((x) => <span key={x}>{x}</span>)}</span></>}
      </span>
    </span>
  )
}
