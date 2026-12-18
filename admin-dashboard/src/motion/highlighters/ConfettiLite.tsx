// ConfettiLite — قصاصات خفيفة للاحتفال. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const ConfettiLitePreset: MotionPreset = {
  id: 'highlighters-confettilite', domain: 'highlighters', moment: 'float', kind: 'float',
  labelAr: 'قصاصات خفيفة للاحتفال', spring: { stiffness: 333, damping: 20, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'float',
}

export function ConfettiLite({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-confettilite" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, y: 11 }}
      animate={{ opacity: 1, y: [0, -3, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 333, damping: 20, mass: .9, delay: 0.03, repeat: Infinity }}>
      {children}
    </m.div>
  )
}
