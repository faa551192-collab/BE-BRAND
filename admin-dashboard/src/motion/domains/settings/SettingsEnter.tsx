// SettingsEnter — دخول الإعدادات: تفضيلات التطبيق. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Settings2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SettingsEnterPreset: MotionPreset = {
  id: 'settings-enter', domain: 'settings', moment: 'enter', kind: 'rise',
  labelAr: 'دخول الإعدادات', spring: { stiffness: 382, damping: 26, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'rise',
}

export function SettingsEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="settings-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 26, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 382, damping: 26, mass: .9, delay: 0.06 }}>
      {showMark && <Settings2 aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
