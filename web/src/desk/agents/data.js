// Server calls and small helpers for the Agents screen. Uses the same session pass as api.js.
import { getToken } from '../../api.js'
import { href } from '../../route.js'

async function call(path, json) {
  let r
  try {
    r = await fetch(path, {
      method: json ? 'POST' : 'GET',
      headers: { ...(getToken() ? { 'X-Operator-Token': getToken() } : {}), ...(json ? { 'Content-Type': 'application/json' } : {}) },
      body: json ? JSON.stringify(json) : undefined,
    })
  } catch {
    throw new Error("Can't reach the server. Check your connection and try again.")
  }
  if (r.status === 401) window.dispatchEvent(new Event('bolo:login'))
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : null
  if (!r.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : 'Something went wrong. Please try again.')
  return data
}

export const agentsApi = {
  board: () => call('/api/agents/board'),
  logReminder: (rid, kind) => call(`/api/shops/${encodeURIComponent(rid)}/reminders`, { kind }),
}

// Where things live in the app.
export const to = {
  shop: (id) => href('shop/' + id),
  order: (id) => href('orders', { show: 'all', id }),
  dues: (rid) => href('money/dues', { rid }),
  risk: () => href('money/risk'),
  payments: (rid) => href('money/payments', { rid }),
  view: (view) => href('agents', view ? { view } : {}),
}

const RECENT_MS = 24 * 3600 * 1000
const time = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
export const shortDate = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

export const isRecent = (iso) => !!iso && Date.now() - new Date(iso).getTime() < RECENT_MS

// "Sent today at 14:05", "Sent yesterday at 09:10", or null when nothing went out in the last 24 hours.
export function sentNote(iso) {
  if (!isRecent(iso)) return null
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return `Sent ${today ? 'today' : 'yesterday'} at ${time(d)}`
}
