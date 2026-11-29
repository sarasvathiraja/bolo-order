import { useEffect, useState } from 'react'
import { api, getToken } from '../../api.js'

// Who is signed in, for screens that aren't handed it. One request per session pass.
let cache = { token: null, p: null }
export function useMe() {
  const [me, setMe] = useState(null)
  useEffect(() => {
    const t = getToken()
    if (cache.token !== t || !cache.p) cache = { token: t, p: api.me().catch(() => null) }
    let live = true
    cache.p.then((m) => live && setMe(m))
    return () => { live = false }
  }, [])
  return me
}
