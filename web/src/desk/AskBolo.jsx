import { Mic, Sparkles, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Copilot } from './Agents.jsx'

// "Ask Bolo": the business assistant as a chat button at the bottom right of every desk screen.
export default function AskBolo() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const show = () => setOpen(true)
    const hide = () => setOpen(false)
    window.addEventListener('hashchange', hide)
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('bolo:ask', show)
    window.addEventListener('keydown', esc)
    return () => { window.removeEventListener('hashchange', hide); window.removeEventListener('bolo:ask', show); window.removeEventListener('keydown', esc) }
  }, [])
  return (
    <>
      {open && <div className="bolo-panel" role="dialog" aria-label="Ask Bolo"><Copilot onClose={() => setOpen(false)} /></div>}
      <button type="button" className={'bolo-fab' + (open ? ' on' : '')} onClick={() => setOpen(!open)}
        aria-expanded={open} aria-label={open ? 'Close Ask Bolo' : 'Ask Bolo: ask anything about your business'}>
        {open ? <X className="icon" aria-hidden="true" /> : <><Sparkles className="icon" aria-hidden="true" /><span className="fab-mic" aria-hidden="true"><Mic className="icon sm" /></span></>}
        {!open && <span className="fab-label">Ask Bolo</span>}
      </button>
    </>
  )
}
