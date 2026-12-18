// أنواع مكتبة الحركة — عقد واحد لكل ملف في المكتبة.
export type MotionKind = 'rise'|'press'|'sweep'|'pop'|'shake'|'pulse'|'float'|'fall'|'breathe'|'grow'
export interface MotionPreset {
  id: string; domain: string; moment: string; kind: MotionKind; labelAr: string
  spring: { stiffness: number; damping: number; mass: number }
  delay: number; accent: string; sound: MotionKind
}
export const MOTION_BLUE = 'var(--motion-accent)'
export const MOTION_DEEP = 'var(--motion-deep)'
export const MOTION_TINT = 'var(--motion-tint)'
export const MOTION_INK = 'var(--motion-ink)'
