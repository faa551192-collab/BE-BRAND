// NumberTicker — رقم يعدّ لهدفه. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const NumberTickerPreset: MotionPreset = {
  id: 'highlighters-numberticker', domain: 'highlighters', moment: 'pulse', kind: 'pulse',
  labelAr: 'رقم يعدّ لهدفه', spring: { stiffness: 310, damping: 27, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function NumberTicker({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-numberticker" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 310, damping: 27, mass: .9, delay: 0.00, repeat: Infinity }}>
      {children}
    </m.div>
  )
}
