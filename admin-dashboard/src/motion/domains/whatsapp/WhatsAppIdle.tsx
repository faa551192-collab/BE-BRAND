// WhatsAppIdle — خمول حي واتساب: رسائل ولي الأمر. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { MessageCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const WhatsAppIdlePreset: MotionPreset = {
  id: 'whatsapp-idle', domain: 'whatsapp', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي واتساب', spring: { stiffness: 252, damping: 16, mass: .9 },
  delay: 0.08, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function WhatsAppIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="whatsapp-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 252, damping: 16, mass: .9, delay: 0.08, repeat: Infinity, repeatDelay: 2.4 }}>
      {showMark && <MessageCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
