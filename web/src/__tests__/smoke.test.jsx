// @vitest-environment jsdom
// Smoke tests: the app starts against a stubbed server, and staff login shows errors clearly.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from '../App.jsx'
import Login from '../Login.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
const ROUTES = {
  '/api/status': { ai: false, demo_mode: true, operator_login: false, providers: {}, distributor: { name: 'Agarwal Distributors' } },
  '/api/retailers': [{ id: 'r1', name: 'Sharma Kirana' }],
  '/api/chat/r1': { messages: [], mode: 'idle', lang: 'hinglish' },
}
let root, el

beforeEach(() => {
  el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
  window.innerWidth = 400 // phone width: the retailer chat view
  window.HTMLElement.prototype.scrollIntoView = () => {}
})
afterEach(() => { act(() => root.unmount()); el.remove(); vi.restoreAllMocks() })

const settle = () => act(() => new Promise((r) => setTimeout(r, 50)))

test('app opens on sign-in, and Try as Retailer shows the chat', async () => {
  vi.stubGlobal('fetch', vi.fn((url) => json(ROUTES[url] ?? [])))
  act(() => root.render(<App />))
  await settle()
  expect(el.querySelector('.lb-name').textContent).toBe('Bolo Order')
  expect(el.textContent).toContain('Sign in')  // opens on the sign-in screen
  act(() => [...el.querySelectorAll('.demo-tabs button')][1].click())  // Retailers tab
  await settle()
  act(() => el.querySelector('.try-grid.shops .try').click())  // pick a shop
  await settle()
  expect(el.textContent).toContain('Sharma Kirana')
  expect(fetch).toHaveBeenCalledWith('/api/status', expect.anything())
})

test('login shows the server error and keeps the password out of storage', async () => {
  vi.stubGlobal('fetch', vi.fn(() => json({ detail: 'Wrong password.' }, 401)))
  const done = vi.fn()
  act(() => root.render(<Login onDone={done} />))
  const input = el.querySelector('input[type=password]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  const name = el.querySelector('input[autocomplete=username]')
  act(() => { setValue.call(name, 'vikram'); name.dispatchEvent(new Event('input', { bubbles: true })) })
  act(() => { setValue.call(input, 'nope'); input.dispatchEvent(new Event('input', { bubbles: true })) })
  act(() => el.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  await settle()
  expect(el.querySelector('[role=alert]').textContent).toBe('Wrong password.')
  expect(done).not.toHaveBeenCalled()
  expect(JSON.stringify({ ...sessionStorage })).not.toContain('nope')
})

test('agents tab: next best actions, linked answers, history, and send logs a reminder', async () => {
  const { default: Agents, Copilot } = await import('../desk/Agents.jsx')
  window.sessionStorage.clear()
  window.location.hash = '#/agents'
  const reorder = [{ id: 'r6', shop: 'Murugan Stores', days_since: 8, usual_every_days: 6, overdue_days: 2, reason: 'Usually orders every 6 days.',
    last_order_id: null, last_order_source: 'before_app', suggested_action: 'Send the reminder', lang: 'ta', text: 'வணக்கம் Murugan Stores!', link: 'https://wa.me/?text=x' }]
  const collections = [{ id: 'r2', shop: 'Gupta General Store', dues: 36500, overdue: 14500, credit_used_pct: 91, near_limit: true, category_key: 'overdue',
    category: 'Overdue payment', suggested_action: 'Ask for the ₹14,500 overdue first', last_reminder_at: null, lang: 'hinglish', text: 'Namaste Gupta!', link: 'https://wa.me/?text=y' }]
  const next = [{ kind: 'collections', retailer_id: 'r2', shop: 'Gupta General Store', title: 'Collect ₹14,500 overdue from Gupta General Store',
    why: '₹36,500 due in all.', impact: 14500, button: 'Send payment reminder', lang: 'hinglish', text: 'Namaste Gupta!', link: 'https://wa.me/?text=y' }]
  const R = {
    '/api/agents/board': { reorder, collections, next_actions: next, rules: { reorder: 'r', collections: 'c', next_actions: 'n' } },
    '/api/agents/copilot': { answer: 'Gupta General Store: ₹36,500 due', summary: 'Gupta General Store owes the most: ₹36,500.',
      rows: [{ Shop: 'Gupta General Store', Dues: '₹36,500' }], links: [{ Shop: { shop: 'r2' }, payments: 'r2' }],
      entities: { shops: [{ name: 'Gupta General Store', id: 'r2' }], orders: [] }, steps: [{ tool: 'top_dues', args: {}, rows: 1 }], engine: 'rules' },
    '/api/shops/r2/reminders': { ok: true },
  }
  vi.stubGlobal('fetch', vi.fn((url) => json(R[url] ?? [])))
  act(() => root.render(<><Agents tick={0} /><Copilot /></>))  // Ask Bolo now floats on every screen; render it alongside
  await settle()
  expect(el.textContent).toContain('Murugan Stores')
  expect([...el.querySelectorAll('.ag-tile')].map((t) => [t.getAttribute('href'), t.querySelector('b').textContent]))
    .toEqual([['#/agents?view=reorder', '1'], ['#/agents?view=collections', '1'], ['#/agents?view=actions', '1']])  // counts equal the lists
  expect(el.textContent).toContain('Collections Agent')
  expect(el.querySelector('.nba').textContent).toContain('Collect ₹14,500 overdue')
  expect(el.querySelector('.draft[lang=ta]')).not.toBeNull()
  expect(el.querySelectorAll('a.wa-link').length).toBe(3)
  expect([...el.querySelectorAll('.count-chip')].map((c) => c.textContent)).toEqual(['1 pending', '1 shop', '1 shop'])
  const prev = el.querySelector('.card-row .prev-btn')  // preview opens the drafted message
  expect(el.querySelector('#' + prev.getAttribute('aria-controls')).hidden).toBe(true)
  act(() => prev.click())
  expect(el.querySelector('#' + prev.getAttribute('aria-controls')).hidden).toBe(false)
  expect(fetch.mock.calls.filter(([u]) => u === '/api/agents/board').length).toBe(1)  // one request per refresh
  act(() => [...el.querySelectorAll('.qs button')][0].click())
  await settle()
  expect(el.querySelector('.answer').textContent).toContain('₹36,500')
  expect(el.querySelector('.answer a[href="#/shop/r2"]')).not.toBeNull()
  expect(el.querySelector('.answer a[href="#/money/payments?shop=r2"]')).not.toBeNull()
  expect(el.querySelectorAll('.turn').length).toBe(1)
  act(() => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Clear').click())
  expect(el.querySelectorAll('.turn').length).toBe(0)
  const send = el.querySelector('.nba a.wa-link')
  send.addEventListener('click', (e) => e.preventDefault())  // jsdom can't open WhatsApp
  act(() => send.click())
  await settle()
  expect(fetch).toHaveBeenCalledWith('/api/shops/r2/reminders', expect.objectContaining({ method: 'POST', body: JSON.stringify({ kind: 'collections' }) }))
  await settle()
  act(() => { window.location.hash = '#/agents?view=reorder'; window.dispatchEvent(new Event('hashchange')) })  // full page
  expect(el.querySelectorAll('.ag-table tbody tr:not(.msg-row)').length).toBe(1)
  expect(el.textContent).toContain('before using Bolo Order')
  expect(el.textContent).toContain('Showing 1–1 of 1 shop')
  const menu = el.querySelector('.menu-btn')
  act(() => menu.click())
  expect(el.querySelector('[role=menu]')).not.toBeNull()
  act(() => menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
  expect(el.querySelector('[role=menu]')).toBeNull()
  act(() => { window.location.hash = '#/agents?view=actions'; window.dispatchEvent(new Event('hashchange')) })  // priority actions page
  expect(el.querySelectorAll('.nba-item').length).toBe(1)
  expect(el.querySelector('.back-ln').textContent).toBe('AI Team')
})

test('today: home renders KPIs, sections, empty text and actions from the server', async () => {
  const { default: Home } = await import('../desk/Home.jsx')
  const H = {
    role: 'manager', name: 'Vikram', title: 'Good evening, Vikram', sub: 'Decisions waiting for you and money to collect.',
    kpis: [{ label: 'Waiting for your decision', value: '1', note: null, tone: 'bad' }, { label: 'Overdue dues', value: '₹1,06,000', note: '6 shops', tone: 'warn' }],
    sections: [
      { id: 'decide', title: 'Needs your decision', sub: 'Credit overrides and rejects.', empty: 'Nothing waiting.',
        items: [{ retailer_id: 'r2', title: 'BO-1002 · Gupta General Store', subtitle: 'Credit limit exceeded', chips: [{ text: 'Over by ₹7,300', tone: 'bad' }],
          lines: ['Order ₹10,800 · Available ₹3,500'], draft: null,
          actions: [{ kind: 'open_order', order_id: 'BO-1002', label: 'Open order' }, { kind: 'record_payment', retailer_id: 'r2', label: 'Record payment', amount_hint: 5000 }] }] },
      { id: 'calls', title: 'Call back requested', sub: '', empty: 'No one is waiting for a call.', items: [] },
    ],
  }
  vi.stubGlobal('fetch', vi.fn((url) => json(url === '/api/home' ? H : [])))
  const opened = vi.fn()
  const shopOpened = vi.fn()
  act(() => root.render(<Home tick={0} onOpenOrder={opened} onOpenShop={shopOpened} />))
  await settle()
  expect(el.querySelector('.home-head h3').textContent).toBe('Good evening, Vikram')
  expect([...el.querySelectorAll('.kpi b')].map((b) => b.textContent)).toEqual(['1', '₹1,06,000'])
  expect(el.textContent).toContain('Needs your decision')
  expect(el.textContent).toContain('No one is waiting for a call.')
  act(() => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Record payment').click())  // opens the payment form
  expect(el.querySelector('.pay-form input')).not.toBeNull()
  act(() => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Open order').click())
  expect(opened).toHaveBeenCalledWith('BO-1002')
  // a click on the card itself (not on its buttons) opens the shop
  act(() => el.querySelector('.home-card.clickable p, .home-card.clickable small').click())
  expect(shopOpened).toHaveBeenCalled()
})

test('credit override needs a confirm step and sends the reason', async () => {
  const { default: Review } = await import('../desk/Review.jsx')
  const calls = []
  vi.stubGlobal('fetch', vi.fn((url, opts) => {
    calls.push([url, opts])
    if (url === '/api/retailers/dues') return json([{ id: 'r2', outstanding: 36500, open: 10800, limit: 40000 }])
    return json({ ok: true })
  }))
  const o = { id: 'BO-1002', retailer_id: 'r2', retailer_name: 'Gupta General Store', status: 'Needs review', over_credit: true, total: 10800,
    lines: [{ phrase: 'lifebuoy', qty: 5, unit: 'carton', sku: 'LB125', ok: true }], audit: [], engine: 'rules' }
  const me = { role: 'manager', perms: { approve: true, override: true, reject: true, match: true, export: true, call: true } }
  act(() => root.render(<Review o={o} products={{ LB125: { name: 'Lifebuoy 125 g' } }} refresh={async () => {}} me={me} />))
  await settle()
  expect(el.querySelector('.hero').textContent).toContain('Over by')
  const btn = [...el.querySelectorAll('button')].find((b) => b.textContent.includes('Approve credit override'))
  act(() => btn.click())
  expect(el.querySelector('[aria-label="Confirm credit override"]')).not.toBeNull()
  expect(calls.some(([u]) => u.endsWith('/approve'))).toBe(false)  // nothing approved yet
  const input = el.querySelector('.confirm input')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  act(() => { setValue.call(input, 'Pays on time'); input.dispatchEvent(new Event('input', { bubbles: true })) })
  act(() => [...el.querySelectorAll('button')].find((b) => b.textContent === 'Confirm override').click())
  await settle()
  const approve = calls.find(([u]) => u.endsWith('/approve'))
  expect(JSON.parse(approve[1].body)).toEqual({ reason: 'Pays on time' })
})
