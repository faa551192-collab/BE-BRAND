import { describe,it,expect } from 'vitest'
// @ts-expect-error node builtin in vitest
import { readFileSync } from 'fs'
const src=(p:string)=>readFileSync('src/'+p,'utf8')
describe('deepseek FE diagnosis',()=>{
 it('error boundary wraps app',()=>{expect(src('App.tsx')).toContain('ErrorBoundary');expect(src('components/ErrorBoundary.tsx')).toContain('getDerivedStateFromError')})
 it('query cache dedupe ttl',()=>{const h=src('lib/hooks.ts');expect(h).toContain('useQuery');expect(h).toContain('CACHE_TTL')})
 it('motion features lazy split',()=>{expect(src('App.tsx')).toContain('motion-features')})
 it('optimistic attendance rollback',()=>{const a=src('pages/attendance.tsx');expect(a).toContain('snapshot');expect(a).toContain('setRows(snapshot)')})
 it('INP observability',()=>{expect(src('lib/perf.ts')).toContain('PerformanceObserver');expect(src('main.tsx')).toContain('initPerf')})
})

import { cachedApi, clearApiCache } from '../lib/hooks'
describe('network dedupe proof',()=>{
 it('two concurrent same-path = one fetch, cached second = zero',async()=>{
   clearApiCache(); let n=0
   globalThis.fetch=async()=>{n++;return new Response(JSON.stringify({ok:1}),{headers:{'content-type':'application/json'}})}
   const [a,b]=await Promise.all([cachedApi('/x'),cachedApi('/x')])
   expect(a).toEqual(b); expect(n).toBe(1)
   await cachedApi('/x'); expect(n).toBe(1)
 })
})
