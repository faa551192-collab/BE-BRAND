// Circle — دائرة حول الرقم المهم. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const CirclePreset: MotionPreset = {
  id: 'highlighters-circle', domain: 'highlighters', moment: 'pop', kind: 'pop',
  labelAr: 'دائرة حول الرقم المهم', spring: { stiffness: 365, damping: 22, mass: .9 },
  delay: 0.05, accent: 'var(--motion-accent)', sound: 'pop',
}

export function Circle({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-circle" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, scale: .6, rotate: -6 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 365, damping: 22, mass: .9, delay: 0.05 }}>
      {children}
    </m.div>
  )
}
