// ListsLoading — تحميل القوائم: الصفوف والترتيب والتمرير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { ListChecks } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ListsLoadingPreset: MotionPreset = {
  id: 'lists-loading', domain: 'lists', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل القوائم', spring: { stiffness: 410, damping: 18, mass: .9 },
  delay: 0.10, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function ListsLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="lists-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 410, damping: 18, mass: .9, delay: 0.10, repeat: Infinity, repeatDelay: 2.2 }}>
      {showMark && <ListChecks aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
