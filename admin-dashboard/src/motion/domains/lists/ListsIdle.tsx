// ListsIdle — خمول حي القوائم: الصفوف والترتيب والتمرير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ListChecks } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ListsIdlePreset: MotionPreset = {
  id: 'lists-idle', domain: 'lists', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي القوائم', spring: { stiffness: 431, damping: 23, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function ListsIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="lists-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -3, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 431, damping: 23, mass: .9, delay: 0.03, repeat: Infinity, repeatDelay: 2.3 }}>
      {showMark && <ListChecks aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
