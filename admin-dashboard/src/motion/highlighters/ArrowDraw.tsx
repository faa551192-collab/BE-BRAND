// ArrowDraw — سهم يترسم للاتجاه. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const ArrowDrawPreset: MotionPreset = {
  id: 'highlighters-arrowdraw', domain: 'highlighters', moment: 'sweep', kind: 'sweep',
  labelAr: 'سهم يترسم للاتجاه', spring: { stiffness: 447, damping: 29, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function ArrowDraw({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-arrowdraw" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, x: 25 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 447, damping: 29, mass: .9, delay: 0.07 }}>
      {children}
    </m.div>
  )
}
