// QrIdle — خمول حي رمز QR: مسح كود الطالب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { QrCode } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const QrIdlePreset: MotionPreset = {
  id: 'qr-idle', domain: 'qr', moment: 'idle', kind: 'breathe',
  labelAr: 'خمول حي رمز QR', spring: { stiffness: 315, damping: 31, mass: .9 },
  delay: 0.07, accent: 'var(--motion-accent)', sound: 'breathe',
}

export function QrIdle({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="qr-idle" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, scale: 1 }}
      animate={{ opacity: 1, scale: [1, 1.025, 1], y: [0, -10, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 315, damping: 31, mass: .9, delay: 0.07, repeat: Infinity, repeatDelay: 2.7 }}>
      {showMark && <QrCode aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
