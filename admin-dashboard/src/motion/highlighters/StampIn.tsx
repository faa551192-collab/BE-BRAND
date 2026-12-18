// StampIn — ختم يضرب مكانه. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const StampInPreset: MotionPreset = {
  id: 'highlighters-stampin', domain: 'highlighters', moment: 'sweep', kind: 'sweep',
  labelAr: 'ختم يضرب مكانه', spring: { stiffness: 213, damping: 20, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function StampIn({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-stampin" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, x: 11 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 213, damping: 20, mass: .9, delay: 0.03 }}>
      {children}
    </m.div>
  )
}
