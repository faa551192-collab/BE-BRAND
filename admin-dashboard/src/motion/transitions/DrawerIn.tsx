// DrawerIn — درج يدخل من الجانب. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const DrawerInPreset: MotionPreset = {
  id: 'transitions-drawerin', domain: 'transitions', moment: 'breathe', kind: 'breathe',
  labelAr: 'درج يدخل من الجانب', spring: { stiffness: 331, damping: 18, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function DrawerIn({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="transitions-drawerin" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -3, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 331, damping: 18, mass: .9, delay: 0.01, repeat: Infinity }}>
      {children}
    </m.div>
  )
}
