// IdentityHighlight — هايلايتر الهوية: شعار وألوان المنظمة. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from 'motion/react'
import { Palette } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const IdentityHighlightPreset: MotionPreset = {
  id: 'identity-highlight', domain: 'identity', moment: 'highlight', kind: 'sweep',
  labelAr: 'هايلايتر الهوية', spring: { stiffness: 363, damping: 19, mass: .9 },
  delay: 0.11, accent: '#1D6FF2', sound: 'sweep',
}

export function IdentityHighlight({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="identity-highlight" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, x: 13 }}
      animate={{ opacity: 1, x: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 363, damping: 19, mass: .9, delay: 0.11 }}>
      <m.span aria-hidden className="motion-sweep" style={{ background: '#E3EEFE' }}
        initial={reduce ? false : { scaleX: 0, opacity: .9 }}
        animate={{ scaleX: 1, opacity: .55 }}
        transition={{ duration: .55, delay: 0.19, ease: [0.22, 1, 0.36, 1] }} />
      {showMark && <Palette aria-hidden size={18} color="#0B4FBE" />}
      {children}
    </m.div>
  )
}
