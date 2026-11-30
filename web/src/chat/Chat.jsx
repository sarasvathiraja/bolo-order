import { ChevronDown, ChevronUp, Mic, SendHorizontal, Sparkles, Store, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'
import { LANGS, langTag, ui as labels } from '../i18n.js'
import { Segmented } from '../ui.jsx'
import Message from './Message.jsx'
import { SAMPLES } from './samples.js'
import { speak } from './speak.js'
import { useHoldToTalk } from './useHoldToTalk.js'
import './chat.css'

export default function Chat({ retailers, rid, setRid, status, onChange, fixed = false }) {
  const [msgs, setMsgs] = useState([])
  const [lang, setLang] = useState('hinglish')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [voiceOut, setVoiceOut] = useState(true)
  const [menu, setMenu] = useState(false)
  const box = useRef(null), seen = useRef(0), input = useRef(null), sending = useRef(false)
  const t = labels(lang)
  const voice = (s, l) => speak(s, { on: voiceOut, server: status?.voice_server, rid, lang: l })

  const load = async () => {
    const h = await api.history(rid)
    setMsgs(h.messages); setLang(h.lang || 'hinglish')
    return h.messages
  }

  useEffect(() => { seen.current = 0; load().then((m) => { seen.current = m.length }).catch(() => {}) }, [rid])
  useEffect(() => {  // pick up messages the distributor sends (approvals, substitutes, reminders)
    const id = setInterval(async () => {
      if (sending.current) return  // our own reply is on its way: it is spoken once, by send()
      const m = await load().catch(() => null)
      if (!m || sending.current) return
      m.slice(seen.current).filter((x) => x.who === 'bot' && x.notice).forEach((x) => voice(x.speech || x.text, x.lang))
      seen.current = m.length
    }, 3000)
    return () => clearInterval(id)
  }, [rid, voiceOut, status])
  useEffect(() => { box.current && (box.current.scrollTop = 1e6) }, [msgs])

  const send = async (s, isVoice = false) => {
    s = (s || '').trim()
    if (!s || busy) return
    setBusy(true); setText(''); setMenu(false); sending.current = true
    setMsgs((m) => [...m, { who: 'retailer', text: s, voice: isVoice, at: new Date().toISOString() }, { who: 'bot', text: t.thinking, pending: true }])
    try {
      const r = await api.send(rid, s, isVoice)
      seen.current = (await load()).length  // mark these replies as seen before speaking, so the poll never repeats them
      voice(r.replies.map((x) => x.speech || x.text).join(' '), r.replies[0]?.lang)
      onChange()
    } catch (e) { setNote(e.message); load().catch(() => {}) } finally { setBusy(false); sending.current = false }
  }

  const mic = useHoldToTalk({ rid, lang, serverSpeech: status?.speech_server, onText: (s) => send(s, true), onNote: setNote })
  const changeLang = async (l) => { setLang(l); await api.setLang(rid, l); load() }
  const pick = async (s) => { if (busy) return; if (s.fresh) await api.resetChat(rid); send(s.text, true) }
  const last = msgs[msgs.length - 1]

  return (
    <section className="phone" aria-label="Retailer voice chat">
      <header className="ph-top">
        <span className="av" aria-hidden="true"><Store className="icon" /></span>
        <span className="ph-name"><b>{status?.distributor?.name || 'Distributor'}</b><small>{t.replies}</small></span>
        <button type="button" className="tts-btn" aria-label="Speak replies aloud" aria-pressed={voiceOut} title="Speak replies aloud"
          onClick={() => setVoiceOut(!voiceOut)}>{voiceOut ? <Volume2 className="icon" aria-hidden="true" /> : <VolumeX className="icon" aria-hidden="true" />}</button>
      </header>
      <div className="who">
        {fixed ? <span className="as-shop">As <b>{retailers.find((r) => r.id === rid)?.name}</b></span> : <label>As
          <select value={rid} onChange={(e) => setRid(e.target.value)} aria-label="Chatting as shop" title={retailers.find((r) => r.id === rid)?.name}>
            {retailers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>}
        <Segmented className="seg" options={LANGS} value={lang} onChange={changeLang} label="Reply language" />
      </div>
      <div className="chat" ref={box} aria-live="polite">
        {msgs.length === 0 && <div className="msg b" lang={langTag(t.hello, lang)}>{t.hello}</div>}
        {msgs.map((m, i) => <Message key={i} m={m} rid={rid} chatLang={lang} showButtons={m === last} onButton={send}
          onEdit={(s) => { setText(s); input.current?.focus() }} />)}
      </div>
      {note && <div className="note">{note}</div>}
      <div className="samples">
        <button className="samples-toggle" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <Sparkles className="icon sm" aria-hidden="true" />{t.sample}{menu ? <ChevronUp className="icon sm" aria-hidden="true" /> : <ChevronDown className="icon sm" aria-hidden="true" />}</button>
        {menu && <div className="sample-menu">{SAMPLES.map((g) => (
          <div key={g.group}><small>{g.group}</small>
            <div className="sample-row">{g.items.map((s) => <button key={s.label} onClick={() => pick(s)}>{s.label}</button>)}</div></div>))}
        </div>}
      </div>
      <form className="bar" onSubmit={(e) => { e.preventDefault(); send(text) }}>
        <input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={mic.recording ? t.listening : t.type} aria-label="Message" />
        {text.trim()
          ? <button className="p send" type="submit" disabled={busy} aria-label="Send"><SendHorizontal className="icon lg" aria-hidden="true" /></button>
          : <button type="button" className={'mic' + (mic.recording ? ' on' : '')} aria-label={t.hold} title={t.hold} style={{ touchAction: 'none' }}
              onPointerDown={mic.start} onPointerUp={() => mic.stop(false)} onPointerLeave={() => mic.stop(true)}>
              {mic.recording ? <span className="rec-t">0:{String(mic.seconds).padStart(2, '0')}</span> : <Mic className="icon lg" aria-hidden="true" />}
            </button>}
      </form>
      <div className="hint">{mic.recording ? t.listening : t.hold}</div>
    </section>
  )
}
