// HeroMorph — بطل يتحول بين الشاشات. بدائية حركة قابلة لإعادة الاستخدام في كل الشاشات.
// transform/opacity فقط، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../lib/motion-lite'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../types'

export const HeroMorphPreset: MotionPreset = {
  id: 'transitions-heromorph', domain: 'transitions', moment: 'sweep', kind: 'sweep',
  labelAr: 'بطل يتحول بين الشاشات', spring: { stiffness: 383, damping: 25, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function HeroMorph({ children, className, active = true }:
  { children?: ReactNode; className?: string; active?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="transitions-heromorph" className={className}
      style={{ position: 'relative', transformOrigin: 'center' }}
      initial={reduce || !active ? false : { opacity: 0, x: 21 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 383, damping: 25, mass: .9, delay: 0.03 }}>
      {children}
    </m.div>
  )
}
