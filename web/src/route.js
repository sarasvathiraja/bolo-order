// App navigation in the address bar (#/orders?show=action&id=BO-1001), so links, refresh and
// browser back/forward all work. One small hook instead of a router library.
import { useEffect, useState } from 'react'

export function parse(hash = window.location.hash) {
  const raw = hash.replace(/^#\/?/, '')
  const [path, query = ''] = raw.split('?')
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent)
  return { parts, params: Object.fromEntries(new URLSearchParams(query)) }
}

export function href(path, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString()
  return '#/' + path.replace(/^\//, '') + (q ? '?' + q : '')
}

// navigate('orders', { show: 'action' }) or navigate('money/payments?hours=24')
export function navigate(path, params, { replace = false } = {}) {
  const [p, q] = path.split('?')
  const target = href(p, { ...Object.fromEntries(new URLSearchParams(q || '')), ...(params || {}) })
  if (target === window.location.hash) return
  if (replace) window.history.replaceState(null, '', target)
  else window.history.pushState(null, '', target)
  window.dispatchEvent(new Event('bolo:route'))
}

export function useRoute() {
  const [r, setR] = useState(() => parse())
  useEffect(() => {
    const on = () => setR(parse())
    window.addEventListener('popstate', on)
    window.addEventListener('hashchange', on)
    window.addEventListener('bolo:route', on)
    return () => { window.removeEventListener('popstate', on); window.removeEventListener('hashchange', on); window.removeEventListener('bolo:route', on) }
  }, [])
  return r
}
