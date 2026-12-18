// Sparkle — لمعات صغيرة حول النجاح. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const SparklePreset: MotionPreset = {
  id: 'highlighters-sparkle', domain: 'highlighters', moment: 'press', kind: 'press',
  labelAr: 'لمعات صغيرة حول النجاح', spring: { stiffness: 239, damping: 31, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'press',
}

export function Sparkle({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-sparkle" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 239, damping: 31, mass: .9, delay: 0.09 }}>
      {children}
    </m.div>
  )
}
