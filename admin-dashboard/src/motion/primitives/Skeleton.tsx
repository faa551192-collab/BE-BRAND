// Skeleton — هيكل انتظار. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const SkeletonPreset: MotionPreset = {
  id: 'primitives-skeleton', domain: 'primitives', moment: 'shake', kind: 'shake',
  labelAr: 'هيكل انتظار', spring: { stiffness: 301, damping: 18, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'shake',
}

export function Skeleton({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-skeleton" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -9, 9, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 301, damping: 18, mass: .9, delay: 0.01 }}>
      {children}
    </m.div>
  )
}
