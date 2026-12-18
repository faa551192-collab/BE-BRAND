// Glow — توهج أزرق ناعم حول النشط. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const GlowPreset: MotionPreset = {
  id: 'highlighters-glow', domain: 'highlighters', moment: 'breathe', kind: 'breathe',
  labelAr: 'توهج أزرق ناعم حول النشط', spring: { stiffness: 399, damping: 26, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function Glow({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="highlighters-glow" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -5, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 399, damping: 26, mass: .9, delay: 0.09, repeat: Infinity }}>
      <m.span aria-hidden style={{ position:'absolute', insetInline:0, bottom:2, height:8, borderRadius:999,
        background:'var(--motion-tint)', transformOrigin:'inline-start', zIndex:-1 }}
        initial={reduce ? false : { scaleX: 0 }} animate={{ scaleX: 1 }}
        transition={{ duration:.5, ease:[0.22,1,0.36,1] }} />
      {children}
    </m.div>
  )
}
