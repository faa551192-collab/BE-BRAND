// WhatsAppLoading — تحميل واتساب: رسائل ولي الأمر. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { MessageCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const WhatsAppLoadingPreset: MotionPreset = {
  id: 'whatsapp-loading', domain: 'whatsapp', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل واتساب', spring: { stiffness: 277, damping: 29, mass: .9 },
  delay: 0.01, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function WhatsAppLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="whatsapp-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 277, damping: 29, mass: .9, delay: 0.01, repeat: Infinity, repeatDelay: 2.9 }}>
      {showMark && <MessageCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
