// DialogPop — نافذة تقفز للمركز. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const DialogPopPreset: MotionPreset = {
  id: 'transitions-dialogpop', domain: 'transitions', moment: 'float', kind: 'float',
  labelAr: 'نافذة تقفز للمركز', spring: { stiffness: 381, damping: 23, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'float',
}

export function DialogPop({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="transitions-dialogpop" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, y: 19 }}
      animate={{ opacity: 1, y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 381, damping: 23, mass: .9, delay: 0.01, repeat: Infinity }}>
      {children}
    </m.div>
  )
}
