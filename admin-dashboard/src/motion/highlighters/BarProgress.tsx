// BarProgress — شريط تقدم يمتلئ. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const BarProgressPreset: MotionPreset = {
  id: 'highlighters-barprogress', domain: 'highlighters', moment: 'shake', kind: 'shake',
  labelAr: 'شريط تقدم يمتلئ', spring: { stiffness: 413, damping: 25, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'shake',
}

export function BarProgress({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-barprogress" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -5, 5, -3, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 413, damping: 25, mass: .9, delay: 0.03 }}>
      {children}
    </m.div>
  )
}
