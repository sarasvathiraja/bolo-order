// @vitest-environment jsdom
// Insights: figures open their records by address, and the info popover opens, closes on Escape and gives focus back.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Insights from '../Insights.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const json = (body) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }))
const PERIOD = { label: 'All orders so far', from: '2026-11-30T05:00:00Z', to: '2026-11-30T06:00:00Z', orders: 2 }
const METRICS = { north_star: { label: 'Orders placed without manual help', value: 1, total: 2, share: 50 }, orders: 2, needs_review: 1,
  line_accuracy: 75, first_time_right: 50, credit_flags: 1, learned_aliases: 0, open_callbacks: 0, minutes_saved: 4,
  minutes_per_manual_order: 4, cost_total: 0.24, cost_per_order: 0.12, usage: {}, rates: {} }
const ROUTES = {
  '/api/me': { role: 'owner', perms: { override: true } },
  '/api/insights': { period: PERIOD, north_star: { value: 1, total: 2, share: 50 }, lines: { understood: { value: 3, total: 4 }, first_time: { value: 2, total: 4 } },
    line_accuracy: 75, learned_aliases: 0, calls_total: 0 },
  '/api/insights/words': { period: PERIOD, count: 0, rows: [] },
  '/api/insights/orders': { period: PERIOD, orders: 2, counted: 2, excluded: 0, hands_free: { value: 1, total: 2, share: 50 }, rows: [
    { id: 'BO-1001', retailer_id: 'r1', retailer_name: 'Sharma Kirana', created_at: PERIOD.from, items_understood: 2, items_total: 2,
      asked_question: false, staff_intervention: false, staff_steps: [], status: 'Ready for billing', counted: true, hands_free: true, why_not: [] }] },
}
let root, el
beforeEach(() => {
  el = document.createElement('div'); document.body.appendChild(el); root = createRoot(el)
  window.location.hash = '#/insights'
  vi.stubGlobal('fetch', vi.fn((url) => json(ROUTES[url] ?? {})))
})
afterEach(() => { act(() => root.unmount()); el.remove(); vi.restoreAllMocks() })
const settle = () => act(() => new Promise((r) => setTimeout(r, 30)))
const render = () => act(() => root.render(<Insights metrics={METRICS} aliases={[]} products={{}} retailers={[]} />))

test('overview asks the three questions and every figure links to its records', async () => {
  render(); await settle()
  const qs = [...el.querySelectorAll('h2.iq-q')].map((h) => h.textContent)
  expect(qs).toEqual(['How much work is Bolo Order handling on its own?', 'How well is it understanding my retailers?', 'How much time and money is it saving?'])
  const links = [...el.querySelectorAll('[data-k] > a')].map((a) => a.getAttribute('href'))
  expect(links).toEqual(['#/insights?view=goal', '#/insights?view=waiting', '#/insights?view=credit', '#/insights?view=calls',
    '#/insights?view=understood', '#/insights?view=first-time', '#/insights?view=words', '#/insights?view=time', '#/insights?view=cost'])
  expect(el.textContent).toContain('3 of 4 lines')
  expect(el.textContent).toContain('No shop words learned yet')
})

test('info popover: opens, explains, closes on Escape and returns focus', async () => {
  render(); await settle()
  const btn = el.querySelector('button[aria-label="About “Items understood”"]')
  act(() => btn.click())
  const dlg = el.querySelector('[role=dialog]')
  expect(dlg.textContent).toContain('How it’s worked out')
  expect(dlg.textContent).toContain('Time period')
  expect(document.activeElement).toBe(dlg)
  act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
  expect(el.querySelector('[role=dialog]')).toBeNull()
  expect(document.activeElement).toBe(btn)
})

test('a drill-down shows the real rows with links to the order and the shop, and goes back', async () => {
  window.location.hash = '#/insights?view=goal'
  render(); await settle()
  expect(el.querySelector('.iq-drill-title').textContent).toBe('Orders placed without manual help')
  expect(el.querySelector('a[href="#/orders?show=all&id=BO-1001"]')).not.toBeNull()
  expect(el.querySelector('a[href="#/shop/r1"]').textContent).toBe('Sharma Kirana')
  expect(el.querySelector('.iq-back').getAttribute('href')).toBe('#/insights')
})
