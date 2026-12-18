// NotificationsLoading — تحميل الإشعارات: التنبيهات والرسائل. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Bell } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const NotificationsLoadingPreset: MotionPreset = {
  id: 'notifications-loading', domain: 'notifications', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل الإشعارات', spring: { stiffness: 342, damping: 26, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function NotificationsLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="notifications-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 342, damping: 26, mass: .9, delay: 0.02, repeat: Infinity, repeatDelay: 1.4 }}>
      {showMark && <Bell aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
