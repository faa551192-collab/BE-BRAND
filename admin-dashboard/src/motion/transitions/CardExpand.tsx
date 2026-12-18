// CardExpand — كارت يتمدد لتفاصيله. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const CardExpandPreset: MotionPreset = {
  id: 'transitions-cardexpand', domain: 'transitions', moment: 'rise', kind: 'rise',
  labelAr: 'كارت يتمدد لتفاصيله', spring: { stiffness: 274, damping: 21, mass: .9 },
  delay: 0.04, accent: 'var(--motion-accent)', sound: 'rise',
}

export function CardExpand({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="transitions-cardexpand" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, y: 12, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 274, damping: 21, mass: .9, delay: 0.04 }}>
      {children}
    </m.div>
  )
}
