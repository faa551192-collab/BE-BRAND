// PageSlide — انتقال صفحة بالانزلاق. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const PageSlidePreset: MotionPreset = {
  id: 'transitions-pageslide', domain: 'transitions', moment: 'shake', kind: 'shake',
  labelAr: 'انتقال صفحة بالانزلاق', spring: { stiffness: 338, damping: 25, mass: .9 },
  delay: 0.08, accent: '#1D6FF2', sound: 'shake',
}

export function PageSlide({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="transitions-pageslide" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -8, 8, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 338, damping: 25, mass: .9, delay: 0.08 }}>
      {children}
    </m.div>
  )
}
