// Magnetic — جذب مغناطيسي للزر. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const MagneticPreset: MotionPreset = {
  id: 'primitives-magnetic', domain: 'primitives', moment: 'float', kind: 'float',
  labelAr: 'جذب مغناطيسي للزر', spring: { stiffness: 255, damping: 17, mass: .9 },
  delay: 0.05, accent: 'var(--motion-accent)', sound: 'float',
}

export function Magnetic({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-magnetic" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, y: 13 }}
      animate={{ opacity: 1, y: [0, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 255, damping: 17, mass: .9, delay: 0.05, repeat: Infinity }}>
      {children}
    </m.div>
  )
}
