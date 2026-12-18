// NotificationsProgress — تقدم الإشعارات: التنبيهات والرسائل. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Bell } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NotificationsProgressPreset: MotionPreset = {
  id: 'notifications-progress', domain: 'notifications', moment: 'progress', kind: 'grow',
  labelAr: 'تقدم الإشعارات', spring: { stiffness: 356, damping: 24, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'grow',
}

export function NotificationsProgress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="notifications-progress" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scaleX: .2, scaleY: .9 }}
      animate={{ opacity: 1, scaleX: 1, scaleY: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 356, damping: 24, mass: .9, delay: 0.00 }}>
      {showMark && <Bell aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
