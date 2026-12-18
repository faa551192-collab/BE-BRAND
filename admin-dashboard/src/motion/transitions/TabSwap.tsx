// TabSwap — تبديل تبويب بانزلاق. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const TabSwapPreset: MotionPreset = {
  id: 'transitions-tabswap', domain: 'transitions', moment: 'press', kind: 'press',
  labelAr: 'تبديل تبويب بانزلاق', spring: { stiffness: 415, damping: 27, mass: .9 },
  delay: 0.05, accent: 'var(--motion-accent)', sound: 'press',
}

export function TabSwap({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="transitions-tabswap" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 415, damping: 27, mass: .9, delay: 0.05 }}>
      {children}
    </m.div>
  )
}
