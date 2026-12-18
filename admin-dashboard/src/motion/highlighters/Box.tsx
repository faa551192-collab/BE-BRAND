// Box — إطار حول العنصر المختار. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const BoxPreset: MotionPreset = {
  id: 'highlighters-box', domain: 'highlighters', moment: 'sweep', kind: 'sweep',
  labelAr: 'إطار حول العنصر المختار', spring: { stiffness: 309, damping: 26, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function Box({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-box" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, x: 27 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 309, damping: 26, mass: .9, delay: 0.09 }}>
      {children}
    </m.div>
  )
}
