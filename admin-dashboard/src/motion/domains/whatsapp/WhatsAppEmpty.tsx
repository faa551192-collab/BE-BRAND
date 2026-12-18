// WhatsAppEmpty — فاضي واتساب: رسائل ولي الأمر. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { MessageCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const WhatsAppEmptyPreset: MotionPreset = {
  id: 'whatsapp-empty', domain: 'whatsapp', moment: 'empty', kind: 'float',
  labelAr: 'فاضي واتساب', spring: { stiffness: 344, damping: 24, mass: .9 },
  delay: 0.04, accent: 'var(--motion-accent)', sound: 'float',
}

export function WhatsAppEmpty({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="whatsapp-empty" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 22 }}
      animate={{ opacity: 1, y: [0, -7, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 344, damping: 24, mass: .9, delay: 0.04, repeat: Infinity, repeatDelay: 1.6 }}>
      {showMark && <MessageCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
