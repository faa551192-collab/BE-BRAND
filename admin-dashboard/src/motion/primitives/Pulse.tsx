// Pulse — نبض تحميل. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const PulsePreset: MotionPreset = {
  id: 'primitives-pulse', domain: 'primitives', moment: 'press', kind: 'press',
  labelAr: 'نبض تحميل', spring: { stiffness: 309, damping: 26, mass: .9 },
  delay: 0.09, accent: '#1D6FF2', sound: 'press',
}

export function Pulse({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-pulse" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 309, damping: 26, mass: .9, delay: 0.09 }}>
      {children}
    </m.div>
  )
}
