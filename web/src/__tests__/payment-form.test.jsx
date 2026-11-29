// @vitest-environment jsdom
// The payment form: inline validation, and one request (with an idempotency key) however often Save is pressed.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { RecordPayment } from '../desk/money-ui.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let root, el
beforeEach(() => { el = document.createElement('div'); document.body.appendChild(el); root = createRoot(el) })
afterEach(() => { act(() => root.unmount()); el.remove(); vi.restoreAllMocks() })
const settle = () => act(() => new Promise((r) => setTimeout(r, 30)))
const type = (input, v) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
const submit = () => act(() => el.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))

test('validates, then records once with a key and shows the receipt link', async () => {
  let release
  const fetch = vi.fn(() => new Promise((r) => { release = () => r(new Response(JSON.stringify(
    { outstanding: 500, duplicate: false, payment: { id: 'PAY-0007' } }), { status: 200, headers: { 'content-type': 'application/json' } })) }))
  vi.stubGlobal('fetch', fetch)
  const done = vi.fn()
  act(() => root.render(<RecordPayment rid="r2" shop="Gupta General Store" hint={1000} onDone={done} />))
  act(() => el.querySelector('button').click())
  submit()
  expect(el.textContent).toContain('Enter the amount received')
  expect(fetch).not.toHaveBeenCalled()
  type(el.querySelector('input[type=number]'), '500')
  act(() => [...el.querySelectorAll('[role=radio]')].find((b) => b.textContent === 'Cheque').click())
  submit()
  expect(el.textContent).toContain('Add the cheque number')
  type(el.querySelector('input[placeholder="Required for a cheque"]'), '004512')
  submit(); submit()  // pressed twice while the first is still saving
  expect(fetch).toHaveBeenCalledTimes(1)
  const body = JSON.parse(fetch.mock.calls[0][1].body)
  expect(body).toMatchObject({ amount: 500, mode: 'cheque', reference: '004512' })
  expect(body.idempotency_key.length).toBeGreaterThan(8)
  await act(async () => { release() })
  await settle()
  expect(done).toHaveBeenCalledWith(expect.stringContaining('PAY-0007'))
  expect(el.querySelector('a').getAttribute('href')).toBe('#/money/payments?id=PAY-0007')
})
