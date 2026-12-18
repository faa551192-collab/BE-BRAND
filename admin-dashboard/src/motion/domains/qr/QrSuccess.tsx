// QrSuccess — نجاح رمز QR: مسح كود الطالب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { QrCode } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const QrSuccessPreset: MotionPreset = {
  id: 'qr-success', domain: 'qr', moment: 'success', kind: 'pop',
  labelAr: 'نجاح رمز QR', spring: { stiffness: 295, damping: 19, mass: .9 },
  delay: 0.11, accent: 'var(--motion-accent)', sound: 'pop',
}

export function QrSuccess({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="qr-success" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 0, scale: .6, rotate: -3 }}
      animate={{ opacity: 1, scale: 1, rotate: 0 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 295, damping: 19, mass: .9, delay: 0.11 }}>
      {showMark && <QrCode aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
