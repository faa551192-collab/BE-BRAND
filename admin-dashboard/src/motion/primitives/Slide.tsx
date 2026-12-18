// Slide — انزلاق من الجانب. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const SlidePreset: MotionPreset = {
  id: 'primitives-slide', domain: 'primitives', moment: 'sweep', kind: 'sweep',
  labelAr: 'انزلاق من الجانب', spring: { stiffness: 435, damping: 17, mass: .9 },
  delay: 0.05, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function Slide({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-slide" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, x: 13 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 435, damping: 17, mass: .9, delay: 0.05 }}>
      {children}
    </m.div>
  )
}
