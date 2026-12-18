// NotificationsHighlight — هايلايتر الإشعارات: التنبيهات والرسائل. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Bell } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NotificationsHighlightPreset: MotionPreset = {
  id: 'notifications-highlight', domain: 'notifications', moment: 'highlight', kind: 'sweep',
  labelAr: 'هايلايتر الإشعارات', spring: { stiffness: 330, damping: 30, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function NotificationsHighlight({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="notifications-highlight" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 330, damping: 30, mass: .9, delay: 0.02 }}>
      <m.span aria-hidden className="motion-sweep" style={{ background: 'var(--motion-tint)' }}
        initial={reduce ? false : { scaleX: 0, opacity: .9 }}
        animate={{ scaleX: 1, opacity: .55 }}
        transition={{ duration: .55, delay: 0.10, ease: [0.22, 1, 0.36, 1] }} />
      {showMark && <Bell aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
