// StarBurst — نجوم تنفجر عند الإنجاز. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const StarBurstPreset: MotionPreset = {
  id: 'highlighters-starburst', domain: 'highlighters', moment: 'sweep', kind: 'sweep',
  labelAr: 'نجوم تنفجر عند الإنجاز', spring: { stiffness: 237, damping: 29, mass: .9 },
  delay: 0.07, accent: '#1D6FF2', sound: 'sweep',
}

export function StarBurst({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-starburst" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, x: 15 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 237, damping: 29, mass: .9, delay: 0.07 }}>
      {children}
    </m.div>
  )
}
