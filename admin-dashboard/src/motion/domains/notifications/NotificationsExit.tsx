// NotificationsExit — خروج الإشعارات: التنبيهات والرسائل. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Bell } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NotificationsExitPreset: MotionPreset = {
  id: 'notifications-exit', domain: 'notifications', moment: 'exit', kind: 'fall',
  labelAr: 'خروج الإشعارات', spring: { stiffness: 348, damping: 16, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'fall',
}

export function NotificationsExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="notifications-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 24, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 348, damping: 16, mass: .9, delay: 0.08 }}>
      {showMark && <Bell aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
