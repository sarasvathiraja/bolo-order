// One place for every server call. Staff log in once; the server returns a session pass (12 hours),
// kept only for this browser tab. The password itself is never stored.
const KEY = 'boloSession'
const store = window.sessionStorage
export const getToken = () => { try { return store.getItem(KEY) || '' } catch { return '' } }
const setToken = (t) => { try { t ? store.setItem(KEY, t) : store.removeItem(KEY) } catch { /* private mode */ } }

const authHeader = () => (getToken() ? { 'X-Operator-Token': getToken() } : {})

async function request(path, { json, form, method = json || form ? "POST" : "GET" } = {}) {
  const r = await fetch(path, {
    method,
    headers: { ...authHeader(), ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: json ? JSON.stringify(json) : form,
  })
  if (r.status === 401 && path !== '/api/login') {
    setToken('')
    window.dispatchEvent(new Event('bolo:login'))  // App shows the login screen
  }
  if (r.status === 429) throw new Error('Too many requests. Please wait a moment.')
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()
  if (!r.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : 'Something went wrong. Please try again.')
  return data
}

const post = (path, json) => request(path, { json: json || {} })
const upload = (path, fields) => {
  const f = new FormData()
  Object.entries(fields).forEach(([k, v]) => (Array.isArray(v) ? f.append(k, ...v) : f.append(k, v)))
  return request(path, { form: f })
}

export const api = {
  // session
  login: async (username, password) => { const d = await post('/api/login', { username, password }); setToken(d.token); return d },
  logout: () => setToken(''),
  me: () => request('/api/me'),
  staff: () => request('/api/staff'),
  addStaff: (s) => post('/api/staff', s),
  setStaffActive: (username, active) => post(`/api/staff/${username}/active`, { active }),
  status: () => request('/api/status'),
  // retailer chat
  retailers: () => request('/api/retailers'),
  history: (rid) => request(`/api/chat/${rid}`),
  send: (rid, text, voice = false) => post('/api/chat', { retailer_id: rid, text, voice }),
  setLang: (rid, lang) => post(`/api/chat/${rid}/lang`, { lang }),
  resetChat: (rid) => post(`/api/chat/${rid}/reset`),
  tts: (rid, text) => post('/api/tts', { retailer_id: rid, text }),
  transcribe: async (rid, blob, seconds) =>
    (await upload('/api/chat/audio', { retailer_id: rid, seconds, audio: [blob, 'note.webm'] })).transcript,
  // order desk
  orders: () => request('/api/orders'),
  approveLine: (oid, i, sku) => post(`/api/orders/${oid}/lines/${i}/approve`, { sku }),
  substitutes: (oid, i) => request(`/api/orders/${oid}/lines/${i}/substitutes`),
  substitute: (oid, i, sku) => post(`/api/orders/${oid}/lines/${i}/substitute`, { sku }),
  exportCsv: (oid) => request(`/api/orders/${oid}/export.csv`),
  callRetailer: (oid) => post(`/api/orders/${oid}/call`),
  approve: (oid, reason) => post(`/api/orders/${oid}/approve`, reason ? { reason } : {}),
  reject: (oid) => post(`/api/orders/${oid}/reject`),
  handoffs: () => request('/api/handoffs'),
  resolveHandoff: (id) => post(`/api/handoffs/${id}/resolve`),
  // insights and settings
  aliases: () => request('/api/aliases'),
  metrics: () => request('/api/metrics'),
  setPolicy: (policy) => post('/api/policy', { policy }),
  demoReset: () => post('/api/demo/reset'),
  // catalogue
  products: () => request('/api/products'),
  importProducts: (file) => upload('/api/products/import', { file }),
  // retailers: dues, UPI, WhatsApp
  dues: () => request('/api/retailers/dues'),
  setUpi: (upi_id) => post('/api/settings/upi', { upi_id }),
  recordPayment: (rid, amount) => post(`/api/retailers/${rid}/payment`, { amount }),
  whatsapp: (rid) => request(`/api/retailers/${rid}/whatsapp`),
  nudge: (rid) => post(`/api/retailers/${rid}/nudge`),
  // each person's own home ("Today"), built around their role
  home: () => request('/api/home'),
  // agents (read-only; drafts open in the distributor's own WhatsApp)
  ask: (question) => post('/api/agents/copilot', { question }),
  reorderDue: () => request('/api/agents/reorder'),
  collectionsDue: () => request('/api/agents/collections'),
}

export const rupee = (n) => '₹' + Math.round(n || 0).toLocaleString('en-IN')
