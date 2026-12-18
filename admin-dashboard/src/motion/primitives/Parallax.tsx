// Parallax — عمق طبقي خفيف. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const ParallaxPreset: MotionPreset = {
  id: 'primitives-parallax', domain: 'primitives', moment: 'grow', kind: 'grow',
  labelAr: 'عمق طبقي خفيف', spring: { stiffness: 321, damping: 23, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'grow',
}

export function Parallax({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="primitives-parallax" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 321, damping: 23, mass: .9, delay: 0.01 }}>
      {children}
    </m.div>
  )
}
