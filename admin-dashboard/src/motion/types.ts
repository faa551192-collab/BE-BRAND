// أنواع مكتبة الحركة — عقد واحد لكل ملف في المكتبة.
export type MotionKind = 'rise'|'press'|'sweep'|'pop'|'shake'|'pulse'|'float'|'fall'|'breathe'|'grow'
export interface MotionPreset {
  id: string; domain: string; moment: string; kind: MotionKind; labelAr: string
  spring: { stiffness: number; damping: number; mass: number }
  delay: number; accent: string; sound: MotionKind
}
export const MOTION_BLUE = '#1D6FF2'
export const MOTION_DEEP = '#0B4FBE'
export const MOTION_TINT = '#E3EEFE'
export const MOTION_INK = '#0B1B33'
