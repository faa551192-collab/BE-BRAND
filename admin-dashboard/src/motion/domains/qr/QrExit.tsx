// QrExit — خروج رمز QR: مسح كود الطالب. لحظة صغيرة بروح، من وظيفة الشاشة نفسها.
// transform/opacity فقط، Spring مخمّد، وحالة نهائية ثابتة مع تقليل الحركة.
import { m, useReducedMotion } from '../../../lib/motion-lite'
import { QrCode } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MotionPreset } from '../../types'

export const QrExitPreset: MotionPreset = {
  id: 'qr-exit', domain: 'qr', moment: 'exit', kind: 'fall',
  labelAr: 'خروج رمز QR', spring: { stiffness: 331, damping: 23, mass: .9 },
  delay: 0.03, accent: 'var(--motion-accent)', sound: 'fall',
}

export function QrExit({ children, className, showMark = false }:
  { children: ReactNode; className?: string; showMark?: boolean }) {
  const reduce = useReducedMotion()
  return (
    <m.div data-motion="qr-exit" className={className}
      style={{ position: 'relative' }}
      initial={reduce ? false : { opacity: 1, y: 0 }}
      animate={{ opacity: 0, y: 31, scale: .98 }}
      
      transition={reduce ? { duration: 0 }
        : { type: 'spring', stiffness: 331, damping: 23, mass: .9, delay: 0.03 }}>
      {showMark && <QrCode aria-hidden size={18} color="var(--motion-deep)" />}
      {children}
    </m.div>
  )
}
