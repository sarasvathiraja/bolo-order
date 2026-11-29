// Insights calls (read-only lists behind each figure) and small formatters.
import { useEffect, useState } from 'react'
import { getToken } from '../../api.js'

async function call(path, json) {
  const r = await fetch('/api/insights' + path, {
    method: json ? 'POST' : 'GET',
    headers: { ...(getToken() ? { 'X-Operator-Token': getToken() } : {}), ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: json ? JSON.stringify(json) : undefined,
  }).catch(() => { throw new Error("Can't reach the server. Check your connection and try again.") })
  if (r.status === 401) window.dispatchEvent(new Event('bolo:login'))
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : null
  if (!r.ok) throw new Error(typeof data?.detail === 'string' ? data.detail : r.status === 403 ? 'Your role cannot do this.' : 'Something went wrong. Please try again.')
  return data
}

export const insightsApi = {
  get: (path) => call(path),
  removeWord: (retailer_id, phrase) => call('/words/remove', { retailer_id, phrase }),
}

// Load a list; reload when `version` changes (the figures on screen changed) or on demand.
export function useInsight(path, version) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (path == null) return undefined
    let live = true
    setState((s) => ({ ...s, loading: true }))
    insightsApi.get(path).then((data) => live && setState({ data, error: null, loading: false }))
      .catch((e) => live && setState((s) => ({ ...s, error: e.message, loading: false })))
    return () => { live = false }
  }, [path, version, n])
  return { ...state, reload: () => setN((x) => x + 1) }
}

export const when = (iso) => (iso ? new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')

export function waited(min) {
  if (min < 1) return 'under a minute'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  if (h < 48) return `${h} h ${min % 60} min`
  return `${Math.floor(h / 24)} days`
}

export const pct = (n, d) => (d ? Math.round((100 * n) / d) : 0)
export const rate = (r) => (r ? `${r.value} of ${r.total} · ${r.share}%` : '—')
export const inr = (n, dp = 0) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp })

export function periodText(p) {
  if (!p) return ''
  if (!p.from) return `${p.label} · no orders yet`
  const a = when(p.from), b = when(p.to)
  return `${p.label} · ${p.orders} order${p.orders === 1 ? '' : 's'}, ${a === b ? a : `${a} to ${b}`}`
}

// Reporting period (#/insights?period=7): Today, last 7 or 30 days, or all time (no param).
export const PERIODS = [['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['', 'All time']]
export const periodDays = (p) => (['1', '7', '30'].includes(p) ? Number(p) : null)
export const withDays = (path, days) => (days ? `${path}${path.includes('?') ? '&' : '?'}days=${days}` : path)
export const periodName = (days) => PERIODS.find(([k]) => k === String(days || ''))[1]

export function hm(min) {
  const m = Math.round(min || 0)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}`
}
export const shortDay = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString([], { day: 'numeric', month: 'short' })
