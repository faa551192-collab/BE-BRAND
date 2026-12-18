// ListsProgress — تقدم القوائم: الصفوف والترتيب والتمرير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ListChecks } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ListsProgressPreset: MotionPreset = {
  id: 'lists-progress', domain: 'lists', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم القوائم', spring: { stiffness: 354, damping: 30, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'grow',
}

export function ListsProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="lists-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 354, damping: 30, mass: .9, delay: 0.06 }}>
      {showMark && <ListChecks aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
