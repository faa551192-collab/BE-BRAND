// Marker — قلم تحديد يمسح خلف النص. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const MarkerPreset: MotionPreset = {
  id: 'highlighters-marker', domain: 'highlighters', moment: 'sweep', kind: 'sweep',
  labelAr: 'قلم تحديد يمسح خلف النص', spring: { stiffness: 218, damping: 25, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function Marker({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-marker" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 218, damping: 25, mass: .9, delay: 0.08 }}>
      <m.span aria-hidden style={{ position:'absolute', insetInline:0, bottom:2, height:8, borderRadius:999,
        background:'var(--motion-tint)', transformOrigin:'inline-start', zIndex:-1 }}
        initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }}
        transition={{ duration:.5, ease:[0.22,1,0.36,1] }} />
      {children}
    </m.div>
  )
}
