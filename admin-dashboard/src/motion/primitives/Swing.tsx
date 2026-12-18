// Swing — تأرجح لطيف. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const SwingPreset: MotionPreset = {
  id: 'primitives-swing', domain: 'primitives', moment: 'float', kind: 'float',
  labelAr: 'تأرجح لطيف', spring: { stiffness: 216, damping: 23, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'float',
}

export function Swing({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-swing" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: [0, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 216, damping: 23, mass: .9, delay: 0.06, repeat: Infinity }}>
      {children}
    </m.div>
  )
}
