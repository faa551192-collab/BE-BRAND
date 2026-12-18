// SettingsEmpty — فاضي الإعدادات: تفضيلات التطبيق. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Settings2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SettingsEmptyPreset: MotionPreset = {
  id: 'settings-empty', domain: 'settings', moment: 'empty', kind: 'float',
  labelAr: 'فاضي الإعدادات', spring: { stiffness: 442, damping: 18, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'float',
}

export function SettingsEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="settings-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: [0, -4, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 442, damping: 18, mass: .9, delay: 0.02, repeat: Infinity, repeatDelay: 1.4 }}>
      {showMark && <Settings2 aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
