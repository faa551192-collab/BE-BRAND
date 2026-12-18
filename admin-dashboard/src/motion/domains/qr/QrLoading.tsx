// QrLoading — تحميل رمز QR: مسح كود الطالب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { QrCode } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const QrLoadingPreset: MotionPreset = {
  id: 'qr-loading', domain: 'qr', moment: 'loading', kind: 'pulse',
  labelAr: 'تحميل رمز QR', spring: { stiffness: 314, damping: 18, mass: .9 },
  delay: 0.06, accent: 'var(--motion-accent)', sound: 'pulse',
}

export function QrLoading({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="qr-loading" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: .45, scale: .97 }}
      animate={{ opacity: [0.45, 1, 0.45], scale: [0.97, 1, 0.97] }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 314, damping: 18, mass: .9, delay: 0.06, repeat: Infinity, repeatDelay: 2.6 }}>
      {showMark && <QrCode aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
