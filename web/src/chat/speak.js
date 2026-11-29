import { api } from '../api.js'
import { SPEECH } from '../i18n.js'

let player = null
// Natural voice (Sarvam) when the server has a key; otherwise the browser's own voice in the chat's language.
export async function speak(text, { on, server, rid, lang }) {
  if (!on || !text) return
  if (server) {
    try {
      const { audio } = await api.tts(rid, text)
      player?.pause()
      player = new Audio('data:audio/wav;base64,' + audio)
      return await player.play()
    } catch { /* fall back to the browser voice */ }
  }
  if (!window.speechSynthesis) return
  try {
    speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text.replace(/₹/g, lang === 'ta' ? 'ரூபாய் ' : 'rupaye ').replace(/[✅⏳]/g, ''))
    u.lang = SPEECH[lang] || 'hi-IN'
    speechSynthesis.speak(u)
  } catch { /* speech output is optional */ }
}
