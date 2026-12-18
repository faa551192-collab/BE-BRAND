// ParentExit — خروج ولي الأمر: متابعة الأبناء. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { HeartHandshake } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ParentExitPreset: MotionPreset = {
  id: 'parent-exit', domain: 'parent', moment: 'exit', kind: 'fall',
  labelAr: 'خروج ولي الأمر', spring: { stiffness: 227, damping: 19, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'fall',
}

export function ParentExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="parent-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 29, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 227, damping: 19, mass: .9, delay: 0.03 }}>
      {showMark && <HeartHandshake aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
