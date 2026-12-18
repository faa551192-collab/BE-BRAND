// ListsSuccess — نجاح القوائم: الصفوف والترتيب والتمرير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ListChecks } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ListsSuccessPreset: MotionPreset = {
  id: 'lists-success', domain: 'lists', moment: 'success', kind: 'pop',
  labelAr: 'نجاح القوائم', spring: { stiffness: 453, damping: 25, mass: .9 },
  delay: 0.09, accent: 'var(--motion-accent)', sound: 'pop',
}

export function ListsSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="lists-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -5 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 453, damping: 25, mass: .9, delay: 0.09 }}>
      {showMark && <ListChecks aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
