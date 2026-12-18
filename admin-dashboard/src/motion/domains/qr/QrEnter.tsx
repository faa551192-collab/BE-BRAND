// QrEnter — دخول رمز QR: مسح كود الطالب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { QrCode } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const QrEnterPreset: MotionPreset = {
  id: 'qr-enter', domain: 'qr', moment: 'enter', kind: 'rise',
  labelAr: 'دخول رمز QR', spring: { stiffness: 442, damping: 18, mass: .9 },
  delay: 0.02, accent: 'var(--motion-accent)', sound: 'rise',
}

export function QrEnter({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="qr-enter" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, y: 16, scale: .985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 442, damping: 18, mass: .9, delay: 0.02 }}>
      {showMark && <QrCode aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
