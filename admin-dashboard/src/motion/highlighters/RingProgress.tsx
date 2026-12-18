// RingProgress — حلقة تقدم دائرية. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const RingProgressPreset: MotionPreset = {
  id: 'highlighters-ringprogress', domain: 'highlighters', moment: 'sweep', kind: 'sweep',
  labelAr: 'حلقة تقدم دائرية', spring: { stiffness: 229, damping: 21, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function RingProgress({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-ringprogress" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, x: 27 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 229, damping: 21, mass: .9, delay: 0.09 }}>
      {children}
    </m.div>
  )
}
