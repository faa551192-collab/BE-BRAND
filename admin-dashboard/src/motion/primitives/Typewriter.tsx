// Typewriter — كتابة حرف حرف. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const TypewriterPreset: MotionPreset = {
  id: 'primitives-typewriter', domain: 'primitives', moment: 'fall', kind: 'fall',
  labelAr: 'كتابة حرف حرف', spring: { stiffness: 299, damping: 31, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'fall',
}

export function Typewriter({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-typewriter" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 17, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 299, damping: 31, mass: .9, delay: 0.09 }}>
      {children}
    </m.div>
  )
}
