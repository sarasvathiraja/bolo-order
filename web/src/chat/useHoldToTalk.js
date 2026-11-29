import { useRef, useState } from 'react'
import { api } from '../api.js'
import { SPEECH } from '../i18n.js'

// Hold the mic to record; release sends, sliding off cancels.
// Uses server speech-to-text (Sarvam/Groq) when available, else the browser's speech recognition.
export function useHoldToTalk({ rid, lang, serverSpeech, onText, onNote }) {
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const rec = useRef(null), cancelled = useRef(false), timer = useRef(null)

  const tick = (on) => {
    clearInterval(timer.current)
    if (on) { setSeconds(0); timer.current = setInterval(() => setSeconds((s) => s + 1), 1000) }
  }

  const recordOnServer = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const mr = new MediaRecorder(stream), chunks = [], t0 = Date.now()
    mr.ondataavailable = (e) => chunks.push(e.data)
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop())
      if (cancelled.current) return
      const secs = (Date.now() - t0) / 1000
      // A tap, not a hold: nothing useful to send, so say how to use the mic instead of showing an error.
      if (secs < 0.8) { onNote('Hold the mic button while you speak, then let go.'); return }
      const type = mr.mimeType || 'audio/webm'
      const name = type.includes('mp4') ? 'note.mp4' : type.includes('ogg') ? 'note.ogg' : 'note.webm'
      try { onText(await api.transcribe(rid, new Blob(chunks, { type }), secs, name)) }
      catch (e) { onNote(e.message) }
    }
    mr.start()
    return mr
  }

  const recordInBrowser = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SR) throw new Error("Microphone isn't available here. Use a sample voice note or type; the same flow runs.")
    const r = new SR()
    r.lang = SPEECH[lang] || 'hi-IN'
    r.onresult = (e) => { if (!cancelled.current) onText(e.results[0][0].transcript) }
    r.onerror = () => onNote("Couldn't hear that. Try again, use a sample voice note, or type.")
    r.onend = () => { setRecording(false); tick(false) }
    r.start()
    return r
  }

  const start = async (e) => {
    e.preventDefault()
    if (recording) return
    onNote(''); cancelled.current = false
    try {
      const canServer = serverSpeech && navigator.mediaDevices && window.MediaRecorder
      rec.current = canServer ? await recordOnServer().catch(recordInBrowser) : recordInBrowser()
      setRecording(true); tick(true)
    } catch (err) { onNote(err.message) }
  }

  const stop = (cancel = false) => {
    if (!recording) return
    cancelled.current = cancel
    try { rec.current?.stop() } catch { /* already stopped */ }
    setRecording(false); tick(false)
    if (cancel) onNote('Recording cancelled.')
  }

  return { recording, seconds, start, stop }
}
