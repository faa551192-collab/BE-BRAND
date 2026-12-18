// NotificationsEnter — دخول الإشعارات: التنبيهات والرسائل. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Bell } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NotificationsEnterPreset: MotionPreset = {
  id: 'notifications-enter', domain: 'notifications', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الإشعارات', spring: { stiffness: 406, damping: 30, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'rise',
}

export function NotificationsEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="notifications-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 22, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 406, damping: 30, mass: .9, delay: 0.02 }}>
      {showMark && <Bell aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
