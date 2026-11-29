// Order-screen calls that the shared api.js doesn't have yet: item edits, the order's WhatsApp update and its chat.
// Same session pass and plain error wording as api.js.
import { getToken } from '../../api.js'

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
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()
  if (!r.ok) {
    if (typeof data?.detail === 'string') throw new Error(data.detail)
    if (Array.isArray(data?.detail)) throw new Error('Please check the value and try again.')
    throw new Error(r.status === 403 ? 'Your role cannot do this. Ask the owner or a manager.' : 'Something went wrong. Please try again.')
  }
  return data
}

const line = (oid, i, what) => `/api/orders/${encodeURIComponent(oid)}/lines/${i}/${what}`
export const orderApi = {
  setQty: (oid, i, qty) => call(line(oid, i, 'qty'), { qty }),
  removeLine: (oid, i) => call(line(oid, i, 'remove'), {}),
  flagLine: (oid, i, flag, note = '') => call(line(oid, i, 'flag'), { flag, note }),
  changeLine: (oid, i, sku) => call(line(oid, i, 'change'), { sku }),
  whatsapp: (oid) => call(`/api/orders/${encodeURIComponent(oid)}/whatsapp`, {}),
  transcript: (oid) => call(`/api/orders/${encodeURIComponent(oid)}/transcript`),
  learned: () => call('/api/aliases'),
}
