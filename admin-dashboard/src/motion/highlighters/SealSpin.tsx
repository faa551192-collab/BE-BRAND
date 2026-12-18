// SealSpin — ختم يدور بهدوء. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const SealSpinPreset: MotionPreset = {
  id: 'highlighters-sealspin', domain: 'highlighters', moment: 'fall', kind: 'fall',
  labelAr: 'ختم يدور بهدوء', spring: { stiffness: 210, damping: 17, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'fall',
}

export function SealSpin({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-sealspin" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 8, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 210, damping: 17, mass: .9, delay: 0.00 }}>
      {children}
    </m.div>
  )
}
