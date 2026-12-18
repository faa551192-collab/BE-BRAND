// ParentPress — ضغطة ولي الأمر: متابعة الأبناء. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { HeartHandshake } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ParentPressPreset: MotionPreset = {
  id: 'parent-press', domain: 'parent', moment: 'press', kind: 'press',
  labelAr: 'ضغطة ولي الأمر', spring: { stiffness: 279, damping: 23, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'press',
}

export function ParentPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="parent-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 279, damping: 23, mass: .9, delay: 0.11 }}>
      {showMark && <HeartHandshake aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
