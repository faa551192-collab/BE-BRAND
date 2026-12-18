// CrossDraw — علامة خطأ تترسم. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const CrossDrawPreset: MotionPreset = {
  id: 'highlighters-crossdraw', domain: 'highlighters', moment: 'rise', kind: 'rise',
  labelAr: 'علامة خطأ تترسم', spring: { stiffness: 219, damping: 26, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'rise',
}

export function CrossDraw({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-crossdraw" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, y: 17, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 219, damping: 26, mass: .9, delay: 0.09 }}>
      {children}
    </m.div>
  )
}
