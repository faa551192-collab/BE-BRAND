// QrError — خطأ رمز QR: مسح كود الطالب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { QrCode } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const QrErrorPreset: MotionPreset = {
  id: 'qr-error', domain: 'qr', moment: 'error', kind: 'shake',
  labelAr: 'خطأ رمز QR', spring: { stiffness: 267, damping: 27, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'shake',
}

export function QrError({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="qr-error" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, x: 0 }}
      animate={{ opacity: 1, x: [0, -12, 12, -8, 0] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 267, damping: 27, mass: .9, delay: 0.03 }}>
      {showMark && <QrCode aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
