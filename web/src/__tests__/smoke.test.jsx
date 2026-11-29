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

test('app starts and shows the retailer chat', async () => {
  vi.stubGlobal('fetch', vi.fn((url) => json(ROUTES[url] ?? [])))
  act(() => root.render(<App />))
  await settle()
  expect(el.querySelector('h1').textContent).toBe('Bolo Order')
  expect(el.textContent).toContain('Sharma Kirana')
  expect(fetch).toHaveBeenCalledWith('/api/status', expect.anything())
})

test('login shows the server error and keeps the password out of storage', async () => {
  vi.stubGlobal('fetch', vi.fn(() => json({ detail: 'Wrong password.' }, 401)))
  const done = vi.fn()
  act(() => root.render(<Login onDone={done} />))
  const input = el.querySelector('input[type=password]')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  act(() => { setValue.call(input, 'nope'); input.dispatchEvent(new Event('input', { bubbles: true })) })
  act(() => el.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  await settle()
  expect(el.querySelector('[role=alert]').textContent).toBe('Wrong password.')
  expect(done).not.toHaveBeenCalled()
  expect(JSON.stringify({ ...sessionStorage })).not.toContain('nope')
})
