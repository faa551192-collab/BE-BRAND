// Lite motion entry (Fix Round 3.1, P0 offline white screen).
//
// `m` comes from motion/react-m — the minimal component factory with
// NO animation engine attached. Importing { m } from 'motion/react'
// pulled the full entry chunk (~171 kB), which static-imported the
// features-animation chunk (~90 kB) that the PWA precache excluded,
// so the whole import chain died offline and the shell never
// rendered. With the lite entry, precached chunks only depend on
// precached code; the animation features load asynchronously via
// LazyMotion (see App.tsx) and their failure is non-fatal — m
// components render as plain elements until features arrive.
import * as mNamespace from 'motion/react-m'
import type { m as FullM } from 'motion/react'
import { useEffect, useState } from 'react'
// react-m exports the element factories as named exports (div, span,
// main, ...); the namespace object is the same shape as `m`. The
// type-only import keeps existing prop typings exact and is erased
// at build time — no runtime pull of the full entry.
export const m = mNamespace as unknown as typeof FullM

const QUERY = '(prefers-reduced-motion: reduce)'
/** Same contract as motion's useReducedMotion, without importing the
 * full entry: true when the OS asks for reduced motion, live-updated. */
export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState<boolean>(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia(QUERY).matches)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(QUERY)
    const onChange = () => setReduce(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return reduce
}
