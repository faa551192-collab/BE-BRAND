// WhatsAppEnter — دخول واتساب: رسائل ولي الأمر. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { MessageCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const WhatsAppEnterPreset: MotionPreset = {
  id: 'whatsapp-enter', domain: 'whatsapp', moment: 'enter', kind: 'rise',
  labelAr: 'دخول واتساب', spring: { stiffness: 289, damping: 25, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'rise',
}

export function WhatsAppEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="whatsapp-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 11, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 289, damping: 25, mass: .9, delay: 0.01 }}>
      {showMark && <MessageCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
