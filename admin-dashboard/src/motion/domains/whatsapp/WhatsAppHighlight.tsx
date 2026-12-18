// WhatsAppHighlight — هايلايتر واتساب: رسائل ولي الأمر. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { MessageCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const WhatsAppHighlightPreset: MotionPreset = {
  id: 'whatsapp-highlight', domain: 'whatsapp', moment: 'highlight', kind: 'sweep',
  labelAr: 'هايلايتر واتساب', spring: { stiffness: 392, damping: 20, mass: .9 },
  delay: 0.04, accent: 'var(--motion-accent)', sound: 'sweep',
}

export function WhatsAppHighlight({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="whatsapp-highlight" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, x: 26 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 392, damping: 20, mass: .9, delay: 0.04 }}>
      <m.span aria-hidden className="motion-sweep" style={{ background: 'var(--motion-tint)' }}
        initial={reduce ? false : { scaleX: 0, opacity: .9 }}
        animate={{ scaleX: 1, opacity: .55 }}
        transition={{ duration: .55, delay: 0.12, ease: [0.22, 1, 0.36, 1] }} />
      {showMark && <MessageCircle aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
