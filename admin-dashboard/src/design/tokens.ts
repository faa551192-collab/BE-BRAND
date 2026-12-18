// Batch F Wave 1 design tokens (TS mirror of tokens.css for tests
// and the few places that need a literal value, e.g. the identity
// colour picker default). Colour literals live ONLY here and in
// tokens.css — palette.test.ts enforces that.
export type World = 'parent' | 'student' | 'staff' | 'super'

/** 7 roles -> 4 visual worlds (Option A, Dec 16 2026). Staff family
 *  shares Green Mono; differentiation is badge + dock + scope. */
export function worldForRole(role: string | null, isSuper: boolean): World {
  if (role === 'PARENT') return 'parent'
  if (role === 'STUDENT') return 'student'
  if (role === 'ORGANIZATION_OWNER' || role === 'ADMIN' ||
      role === 'ASSISTANT' || role === 'TEACHER') return 'staff'
  if (isSuper) return 'super'
  return 'staff'
}

/** Glass is allowed ONLY on search, and only for these roles. */
export function glassSearchAllowed(role: string | null, isSuper: boolean): boolean {
  return role === 'TEACHER' || role === 'ORGANIZATION_OWNER' || isSuper
}

export const PALETTES: Record<World, string[]> = {
  parent: ['#06141B', '#122A38', '#2C4A5A', '#5B7A8A', '#9DB4BC', '#CCD0CF'],
  student: ['#190019', '#38103F', '#5E2468', '#9B5FA6', '#D9B8C9', '#FBE4D8'],
  staff: ['#051F20', '#0C3538', '#16605A', '#3E8E7E', '#9CC5B5', '#DAF1DE'],
  super: ['#021024', '#0A2547', '#123B6D', '#2E6DA4', '#7FB3D9', '#C1E8FF'],
}
export const SEMANTIC = {
  success: '#047857', warning: '#B45309', error: '#DC2626', info: '#0369A1',
} as const
/** Identity-editor defaults (staff world) — white-label start point. */
export const IDENTITY_DEFAULTS = { primary: '#16605A', accent: '#3E8E7E' } as const

/** Text/background pairs actually used, with WCAG contrast ratios
 *  (computed from the hex values; asserted >= 4.5 in tests). */
export const CONTRAST_PAIRS: [string, string, string, number][] = [
  // [foreground, background, use, ratio]
  ['#06141B', '#F2F5F5', 'parent text on bg', 17.05],
  ['#2C4A5A', '#FFFFFF', 'parent primary on surface', 9.40],
  ['#5B7A8A', '#FFFFFF', 'parent muted on surface', 4.57],
  ['#FFFFFF', '#122A38', 'parent hero text', 14.85],
  ['#190019', '#FFF6EE', 'student text on bg', 18.64],
  ['#5E2468', '#FFFFFF', 'student primary on surface', 10.89],
  ['#9B5FA6', '#FFFFFF', 'student muted on surface', 4.58],
  ['#FFFFFF', '#38103F', 'student hero text', 15.98],
  ['#051F20', '#F3F8F4', 'staff text on bg', 15.98],
  ['#16605A', '#FFFFFF', 'staff primary on surface', 7.36],
  ['#2F7264', '#FFFFFF', 'staff muted on surface', 5.66],
  ['#FFFFFF', '#0C3538', 'staff hero text', 13.27],
  ['#C1E8FF', '#04101F', 'super text on bg', 14.79],
  ['#7FB3D9', '#0A1E38', 'super muted on card', 7.45],
  ['#FFFFFF', '#123B6D', 'super hero text', 11.22],
  ['#047857', '#ECFDF5', 'success on tint', 5.21],
  ['#92400E', '#FEF3C7', 'warning-strong on tint', 6.37],
  ['#B91C1C', '#FEF2F2', 'error-strong on tint', 5.91],
  ['#0369A1', '#EFF6FF', 'info on tint', 5.45],
  ['#FFFFFF', '#047857', 'white on success', 5.48],
  ['#FFFFFF', '#B45309', 'white on warning', 5.02],
  ['#FFFFFF', '#DC2626', 'white on error', 4.83],
  ['#FFFFFF', '#0369A1', 'white on info', 5.93],
  // C4 closure: icon-on-tile pairs (icon colour on badge surface)
  ['#122A38', '#CCD0CF', 'parent icon on tile', 9.54],
  ['#5E2468', '#FBE4D8', 'student icon on tile', 8.92],
  ['#0C3538', '#DAF1DE', 'staff icon on tile', 11.14],
  ['#C1E8FF', '#123B6D', 'super icon on tile', 8.68],
  // C4 closure: focus-ring / border-on-surface pairs (>= 3:1 UI)
  ['#2C4A5A', '#F2F5F5', 'parent focus on bg', 8.57],
  ['#5E2468', '#FFF6EE', 'student focus on bg', 10.20],
  ['#16605A', '#F3F8F4', 'staff focus on bg', 6.85],
  ['#7FB3D9', '#04101F', 'super focus on bg', 8.51],
]
