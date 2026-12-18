// CheckDraw — علامة صح تترسم. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const CheckDrawPreset: MotionPreset = {
  id: 'highlighters-checkdraw', domain: 'highlighters', moment: 'sweep', kind: 'sweep',
  labelAr: 'علامة صح تترسم', spring: { stiffness: 285, damping: 17, mass: .9 },
  delay: 0.05, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function CheckDraw({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-checkdraw" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, x: 23 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 285, damping: 17, mass: .9, delay: 0.05 }}>
      {children}
    </m.div>
  )
}
