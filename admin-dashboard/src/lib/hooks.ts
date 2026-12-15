import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
export function useApi<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T|null>(null)
  const [error, setError] = useState<string|null>(null)
  const [loading, setLoading] = useState(true)
  const run = useCallback(async () => {
    if (!path) { setLoading(false); return }
    setLoading(true); setError(null)
    try { setData(await api<T>(path)) }
    catch (e) { setError(e instanceof Error ? e.message : 'error') }
    finally { setLoading(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps])
  useEffect(() => { void run() }, [run])
  return { data, error, loading, reload: run, setData }
}
export function useOnline() {
  const [on, setOn] = useState(navigator.onLine)
  useEffect(() => {
    const f = () => setOn(navigator.onLine)
    addEventListener('online', f); addEventListener('offline', f)
    return () => { removeEventListener('online', f); removeEventListener('offline', f) }
  }, [])
  return on
}
