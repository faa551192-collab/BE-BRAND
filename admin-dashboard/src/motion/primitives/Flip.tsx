// Flip — قلبة خفيفة. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const FlipPreset: MotionPreset = {
  id: 'primitives-flip', domain: 'primitives', moment: 'pulse', kind: 'pulse',
  labelAr: 'قلبة خفيفة', spring: { stiffness: 243, damping: 20, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function Flip({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-flip" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 243, damping: 20, mass: .9, delay: 0.03, repeat: Infinity }}>
      {children}
    </m.div>
  )
}
