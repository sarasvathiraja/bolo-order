// One place for every server call. Staff log in once; the server returns a session pass (12 hours),
// kept only for this browser tab. The password itself is never stored.
const KEY = 'boloSession'
const store = window.sessionStorage
export const getToken = () => { try { return store.getItem(KEY) || '' } catch { return '' } }
const setToken = (t) => { try { t ? store.setItem(KEY, t) : store.removeItem(KEY) } catch { /* private mode */ } }

const authHeader = () => (getToken() ? { 'X-Operator-Token': getToken() } : {})

// Plain-language errors: the server's own sentence, or the field that needs fixing.
const FIELD = { name: 'Name', price: 'Price', stock: 'Stock', aliases: 'Words shops say', sku: 'SKU', password: 'Password',
  username: 'Username', amount: 'Amount', reason: 'Reason', pack_rank: 'Pack size order', per_carton: 'Units per carton' }
function message(status, data) {
  if (typeof data?.detail === 'string') return data.detail
  if (Array.isArray(data?.detail) && data.detail.length) {
    return data.detail.slice(0, 3).map((e) => {
      const f = FIELD[e.loc?.[e.loc.length - 1]] || 'A field'
      const t = e.type || ''
      if (t.includes('missing') || t.includes('too_short')) return `${f} is required.`
      if (t.includes('too_long')) return `${f} is too long.`
      if (t.includes('greater_than') || t.includes('less_than')) return `${f} is out of range.`
      if (t.includes('parsing') || t.includes('type')) return `${f} must be a number.`
      return `${f}: ${e.msg}`
    }).join(' ')
  }
  if (status === 403) return 'Your role cannot do this. Ask the owner or a manager.'
  if (status === 404) return 'Not found. It may have been removed.'
  if (status === 413) return 'The file is too large.'
  if (status >= 500) return 'The server had a problem. Please try again in a moment.'
  return 'Something went wrong. Please try again.'
}

async function request(path, { json, form, method = json || form ? "POST" : "GET" } = {}) {
  let r
  try {
    r = await fetch(path, {
      method,
      headers: { ...authHeader(), ...(json ? { 'Content-Type': 'application/json' } : {}) },
      body: json ? JSON.stringify(json) : form,
    })
  } catch {
    throw new Error("Can't reach the server. Check your connection and try again.")
  }
  if (r.status === 401 && path !== '/api/login') {
    setToken('')
    window.dispatchEvent(new Event('bolo:login'))  // App shows the login screen
  }
  if (r.status === 429) throw new Error('Too many requests. Please wait a moment.')
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text()
  if (!r.ok) throw new Error(message(r.status, data))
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
  transcribe: async (rid, blob, seconds, name = 'note.webm') =>
    (await upload('/api/chat/audio', { retailer_id: rid, seconds, audio: [blob, name] })).transcript,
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
  saveProduct: (sku, p) => request(`/api/products/${encodeURIComponent(sku)}`, { json: p, method: 'PUT' }),
  removeProduct: (sku) => request(`/api/products/${encodeURIComponent(sku)}`, { method: 'DELETE' }),
  restoreProduct: (sku) => post(`/api/products/${encodeURIComponent(sku)}/restore`),
  importProducts: (file) => upload('/api/products/import', { file }),
  // retailers: dues, UPI, WhatsApp
  dues: () => request('/api/retailers/dues'),
  setUpi: (upi_id) => post('/api/settings/upi', { upi_id }),
  shops: () => request('/api/shops'),
  shop: (rid) => request(`/api/shops/${encodeURIComponent(rid)}`),
  payments: (hours) => request('/api/payments' + (hours ? `?hours=${hours}` : '')),
  // fire-and-forget: the shop's history shows reminders opened from the desk
  logReminder: (rid, kind) => post(`/api/shops/${encodeURIComponent(rid)}/reminders`, { kind }).catch(() => {}),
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

// ---------- Setup: order rules, products and words, import preview, payments, staff, activity, diagnostics ----------
const enc = encodeURIComponent
const qs = (params) => {
  const q = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString()
  return q ? '?' + q : ''
}
Object.assign(api, {
  rules: () => request('/api/setup/rules'),
  setMode: (policy) => post('/api/setup/policy', { policy }),
  setThreshold: (percent) => post('/api/setup/threshold', { percent }),
  resetDemo: () => post('/api/setup/reset'),
  activity: (kind) => request('/api/activity' + qs({ kind })),
  diagnostics: () => request('/api/diagnostics'),
  addProduct: (sku, p) => request(`/api/products/${enc(sku)}`, { json: { ...p, create: true }, method: 'PUT' }),
  editProduct: (sku, p) => request(`/api/products/${enc(sku)}`, { json: { ...p, create: false }, method: 'PUT' }),
  productUsage: (sku) => request(`/api/products/${enc(sku)}/usage`),
  vocabulary: () => request('/api/products/vocabulary'),
  addWord: (sku, word) => post(`/api/products/${enc(sku)}/aliases`, { word }),
  editWord: (sku, old, word) => request(`/api/products/${enc(sku)}/aliases/${enc(old)}`, { json: { word }, method: 'PUT' }),
  removeWord: (sku, word) => request(`/api/products/${enc(sku)}/aliases/${enc(word)}`, { method: 'DELETE' }),
  forgetLearned: (retailer_id, phrase) => post('/api/products/learned/remove', { retailer_id, phrase }),
  previewImport: (file) => upload('/api/products/import/preview', { file }),
  upi: () => request('/api/settings/upi'),
  upiQr: (upi_id) => request('/api/settings/upi-qr' + qs({ upi_id })),
  payPayment: (rid, body) => post(`/api/retailers/${enc(rid)}/payment`, body),
  paymentList: (params) => request('/api/payments' + qs(params)),
  payment: (pid) => request(`/api/payments/${enc(pid)}`),
  staffMember: (username) => request(`/api/staff/${enc(username)}`),
  editStaff: (username, body) => request(`/api/staff/${enc(username)}`, { json: body, method: 'PATCH' }),
  resetStaffPassword: (username, password) => post(`/api/staff/${enc(username)}/password`, { password }),
})
