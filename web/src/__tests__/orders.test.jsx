// @vitest-environment jsdom
// Orders screen: the item ⋯ menu opens, closes with Escape, never selects the row behind it,
// and its actions open the right panel; the history reads oldest first with friendly labels.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Review from '../desk/Review.jsx'
import { historyOf } from '../desk/order/explain.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
const products = {
  LB125: { sku: 'LB125', name: 'Lifebuoy 125 g', price: 30, per_carton: 72, stock: 4000, aliases: ['laal sabun', 'lifebuoy'], brand: 'lifebuoy', cat: 'soap' },
  LX100: { sku: 'LX100', name: 'Lux 100 g', price: 34, per_carton: 72, stock: 900, aliases: ['lux'], brand: 'lux', cat: 'soap' },
}
const order = {
  id: 'BO-1001', retailer_id: 'r1', retailer_name: 'Sharma Kirana', status: 'Ready for billing', total: 4320, over_credit: false,
  created_at: '2026-11-30T05:00:00Z', delivery_date: '2026-12-01', engine: 'rules', raw_model_output: null,
  lines: [
    { phrase: 'laal wala sabun', sku: 'LB125', qty: 2, unit: 'carton', ok: true, src: 'catalogue alias', cat_chk: 'Matched in catalogue', eng: 'rules', cp: 0.93, ck: 0.93 },
    { phrase: 'lux', sku: 'LX100', qty: 1, unit: 'carton', ok: true, src: 'catalogue alias', cat_chk: 'Matched in catalogue', eng: 'rules', cp: 0.93, ck: 0.93 },
  ],
  audit: [
    { at: '2026-11-30T05:00:00Z', event: 'Retailer confirmed ("haan"). Idempotency key abc123. Status: Ready for billing' },
    { at: '2026-11-30T05:05:00Z', event: 'WhatsApp update opened for the retailer', by: 'Ravi (staff)' },
  ],
}
const me = { name: 'Ravi', role: 'staff', perms: { match: true, approve: true, call: true, remind: true } }
let root, el

beforeEach(() => {
  el = document.createElement('div')
  document.body.appendChild(el)
  root = createRoot(el)
  window.HTMLElement.prototype.scrollIntoView = () => {}
  vi.stubGlobal('fetch', vi.fn(() => json([])))
})
afterEach(() => { act(() => root.unmount()); el.remove(); vi.restoreAllMocks() })

const settle = () => act(() => new Promise((r) => setTimeout(r, 20)))
const key = (node, k) => act(() => node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })))

test('item menu: opens, Escape closes, clicks never reach the row, actions open panels', async () => {
  const rowClick = vi.fn()
  act(() => root.render(<div onClick={rowClick}><Review o={order} products={products} refresh={async () => {}} me={me} /></div>))
  const dots = el.querySelector('button[aria-label="Actions for Lifebuoy 125 g"]')
  expect(dots.getAttribute('aria-haspopup')).toBe('menu')
  act(() => dots.click())
  const menu = el.querySelector('[role=menu]')
  expect(menu).not.toBeNull()
  const labels = [...menu.querySelectorAll('[role=menuitem]')].map((b) => b.textContent)
  expect(labels).toEqual(['View product details', 'Change matched product', 'Edit quantity', 'Mark out of stock', 'Flag for review', 'Remove item'])
  key(menu, 'Escape')
  expect(el.querySelector('[role=menu]')).toBeNull()
  expect(document.activeElement).toBe(dots)

  act(() => dots.click())
  act(() => [...el.querySelectorAll('[role=menuitem]')].find((b) => b.textContent === 'View product details').click())
  await settle()
  expect(el.querySelector('.pcard').textContent).toContain('LB125')
  expect(el.querySelector('.pcard').textContent).toContain('laal sabun')

  act(() => dots.click())
  act(() => [...el.querySelectorAll('[role=menuitem]')].find((b) => b.textContent === 'Remove item').click())
  expect(el.textContent).toContain('Remove Lifebuoy 125 g (2 carton) from this order?')
  expect(rowClick).not.toHaveBeenCalled()
})

test('billed orders: item changes are shown as unavailable, with the reason', () => {
  act(() => root.render(<Review o={{ ...order, status: 'Exported to billing' }} products={products} refresh={async () => {}} me={me} />))
  act(() => el.querySelector('button[aria-label="Actions for Lux 100 g"]').click())
  const qty = [...el.querySelectorAll('[role=menuitem]')].find((b) => b.textContent.startsWith('Edit quantity'))
  expect(qty.getAttribute('aria-disabled')).toBe('true')
  expect(qty.textContent).toContain("Billed orders can't be changed")
})

test('history: oldest first, friendly labels, no idempotency key', () => {
  const h = historyOf(order, products)
  expect(h.map((x) => x.label)).toEqual(['Order received', 'Matching completed', 'Retailer confirmed', 'WhatsApp update'])
  expect(JSON.stringify(h)).not.toContain('abc123')
})
