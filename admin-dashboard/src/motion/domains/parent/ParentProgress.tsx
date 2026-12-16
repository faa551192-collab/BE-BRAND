// ParentProgress — تقدم ولي الأمر: متابعة الأبناء. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { HeartHandshake } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ParentProgressPreset: MotionPreset = {
  id: 'parent-progress', domain: 'parent', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم ولي الأمر', spring: { stiffness: 411, damping: 23, mass: .9 },
  delay: 0.11, accent: '#1D6FF2', sound: 'grow',
}

export function ParentProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="parent-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 411, damping: 23, mass: .9, delay: 0.11 }}>
      {showMark && <HeartHandshake aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
