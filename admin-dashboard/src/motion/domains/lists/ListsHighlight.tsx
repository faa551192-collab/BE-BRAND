// ListsHighlight — هايلايتر القوائم: الصفوف والترتيب والتمرير. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { ListChecks } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const ListsHighlightPreset: MotionPreset = {
  id: 'lists-highlight', domain: 'lists', moment: 'highlight', kind: 'sweep',
  labelAr: 'هايلايتر القوائم', spring: { stiffness: 347, damping: 23, mass: .9 },
  delay: 0.07, accent: '#1D6FF2', sound: 'sweep',
}

export function ListsHighlight({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="lists-highlight" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, x: 13 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 347, damping: 23, mass: .9, delay: 0.07 }}>
      <m.span aria-hidden className="motion-sweep" style={{ background: '#E3EEFE' }}
        initial={reduce ? false : { scaleX: 0, opacity: .9 }}
        animate={{ scaleX: 1, opacity: .55 }}
        transition={{ duration: .55, delay: 0.15, ease: [0.22, 1, 0.36, 1] }} />
      {showMark && <ListChecks aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
