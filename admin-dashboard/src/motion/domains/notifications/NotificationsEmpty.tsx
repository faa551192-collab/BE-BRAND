// NotificationsEmpty — فاضي الإشعارات: التنبيهات والرسائل. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Bell } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NotificationsEmptyPreset: MotionPreset = {
  id: 'notifications-empty', domain: 'notifications', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الإشعارات', spring: { stiffness: 373, damping: 21, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'float',
}

export function NotificationsEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="notifications-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 19 }}
      animate={{ opacity: 1, y: [0, -6, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 373, damping: 21, mass: .9, delay: 0.01, repeat: Infinity, repeatDelay: 2.5 }}>
      {showMark && <Bell aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
