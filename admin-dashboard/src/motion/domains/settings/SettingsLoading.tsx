// SettingsLoading — تحميل الإعدادات: تفضيلات التطبيق. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { Settings2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const SettingsLoadingPreset: MotionPreset = {
  id: 'settings-loading', domain: 'settings', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل الإعدادات', spring: { stiffness: 204, damping: 20, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function SettingsLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="settings-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 204, damping: 20, mass: .9, delay: 0.08, repeat: Infinity, repeatDelay: 1.6 }}>
      {showMark && <Settings2 aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
