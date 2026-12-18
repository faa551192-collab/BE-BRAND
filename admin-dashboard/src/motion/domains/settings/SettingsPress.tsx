// SettingsPress — ضغطة الإعدادات: تفضيلات التطبيق. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Settings2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SettingsPressPreset: MotionPreset = {
  id: 'settings-press', domain: 'settings', moment: 'press', kind: 'press',
  labelAr: 'ضغطة الإعدادات', spring: { stiffness: 284, damping: 24, mass: .9 },
  delay: 0.00, accent: 'var(--motion-accent)', sound: 'press',
}

export function SettingsPress({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="settings-press" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: 1 }}
      whileTap={reduce ? undefined : { scale: .955 }} whileHover={reduce ? undefined : { scale: 1.02 }}
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 284, damping: 24, mass: .9, delay: 0.00 }}>
      {showMark && <Settings2 aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
