// SettingsIdle — خمول حي الإعدادات: تفضيلات التطبيق. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Settings2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SettingsIdlePreset: MotionPreset = {
  id: 'settings-idle', domain: 'settings', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي الإعدادات', spring: { stiffness: 220, damping: 24, mass: .9 },
  delay: 0.04, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function SettingsIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="settings-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 220, damping: 24, mass: .9, delay: 0.04, repeat: Infinity, repeatDelay: 1.2 }}>
      {showMark && <Settings2 aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
