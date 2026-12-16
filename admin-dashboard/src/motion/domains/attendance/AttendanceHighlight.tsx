// AttendanceHighlight — هايلايتر الحضور: تسجيل الحضور والغياب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { ClipboardCheck } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const AttendanceHighlightPreset: MotionPreset = {
  id: 'attendance-highlight', domain: 'attendance', moment: 'highlight', kind: 'sweep',
  labelAr: 'هايلايتر الحضور', spring: { stiffness: 300, damping: 20, mass: .9 },
  delay: 0.08, accent: '#1D6FF2', sound: 'sweep',
}

export function AttendanceHighlight({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="attendance-highlight" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 300, damping: 20, mass: .9, delay: 0.08 }}>
      <m.span aria-hidden className="motion-sweep" style={{ background: '#E3EEFE' }}
        initial={reduce ? false : { scaleX: 0, opacity: .9 }}
        animate={{ scaleX: 1, opacity: .55 }}
        transition={{ duration: .55, delay: 0.16, ease: [0.22, 1, 0.36, 1] }} />
      {showMark && <ClipboardCheck aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
