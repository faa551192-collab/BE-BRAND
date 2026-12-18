// ListsEmpty — فاضي القوائم: الصفوف والترتيب والتمرير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ListChecks } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ListsEmptyPreset: MotionPreset = {
  id: 'lists-empty', domain: 'lists', moment: 'empty', kind: 'float',
  labelAr: 'فاضي القوائم', spring: { stiffness: 252, damping: 24, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'float',
}

export function ListsEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="lists-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 28 }}
      animate={{ opacity: 1, y: [0, -9, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 252, damping: 24, mass: .9, delay: 0.08, repeat: Infinity, repeatDelay: 2.4 }}>
      {showMark && <ListChecks aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
