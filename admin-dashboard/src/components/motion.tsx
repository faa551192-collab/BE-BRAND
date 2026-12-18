import { m, useReducedMotion } from '../lib/motion-lite'
import type { ReactNode } from 'react'
import {
  CalendarDays, ClipboardCheck, FilePenLine, GraduationCap, Home,
  NotebookPen, PlayCircle, Sparkles, Trophy, Users, Wallet,
  type LucideIcon,
} from 'lucide-react'
import { SPRINGS } from '../motion/tokens/springs'
import { MOTION_COLORS } from '../motion/tokens/colors'
import { DELAYS } from '../motion/tokens/delays'
import { DISTANCES } from '../motion/tokens/distances'
import { DURATIONS } from '../motion/tokens/durations'
import { EASINGS } from '../motion/tokens/easings'
import { OPACITIES } from '../motion/tokens/opacities'
import { RADII } from '../motion/tokens/radii'
import { ROTATIONS } from '../motion/tokens/rotations'
import { SCALES } from '../motion/tokens/scales'
import { SHADOWS } from '../motion/tokens/shadows'
import { useBatterySaver } from '../motion/hooks/useBatterySaver'
import { useVisibilityPause } from '../motion/hooks/useVisibilityPause'
import { useStaggerDelay } from '../motion/hooks/useStaggerDelay'
import { usePressFeedback } from '../motion/hooks/usePressFeedback'
// Blue/white motion system, springs/colours from the motion-library
// tokens (one source): hero rise, stagger, stamp, ring, press —
// transform+opacity only, damped spring, still under reduced motion,
// Save-Data, or a hidden tab (idle loops pause, final state shown).
export { MOTION_COLORS }
export const SPRING = { type: 'spring', ...SPRINGS.soft, mass: 0.9 } as const
export const SPRING_SMALL = { type: 'spring', ...SPRINGS.small } as const
export type PageKind = 'home'|'students'|'attendance'|'exams'|'finance'|'lessons'|'groups'|'leaderboard'|'homework'|'calendar'|'generic'
export function kindForPath(path: string): PageKind {
  const map: [string, PageKind][] = [['/students','students'],['/attendance','attendance'],['/exams','exams'],['/finance','finance'],['/lessons','lessons'],['/groups','groups'],['/leaderboard','leaderboard'],['/homework','homework'],['/calendar','calendar']]
  return map.find(([p]) => path.startsWith(p))?.[1] ?? (path === '/' ? 'home' : 'generic')
}
const MARK: Record<PageKind, LucideIcon> = { home:Home, students:GraduationCap, attendance:ClipboardCheck, exams:FilePenLine, finance:Wallet, lessons:PlayCircle, groups:Users, leaderboard:Trophy, homework:NotebookPen, calendar:CalendarDays, generic:Sparkles }
/** Function mark inside the royal hero: white face, blue glyph, dashed ring, soft bob. */
export function HeroMark({ kind }: { kind: PageKind }) {
  const reduce = useReducedMotion()
  const saver = useBatterySaver()
  const visible = useVisibilityPause()
  const still = reduce || saver || !visible
  const Icon = MARK[kind]
  return <div aria-hidden data-hero-mark={kind} className="hero-mark">
    <m.div className="hero-mark-ring"
      animate={still ? undefined : { rotate: 360 }}
      transition={{ duration: 28, repeat: Infinity, ease: 'linear' }}/>
    <m.div className="hero-mark-face" style={{ color: MOTION_COLORS.blue, borderRadius: RADII.card }}
      initial={reduce ? false : { scale: SCALES.pop, rotate: ROTATIONS.stamp, opacity: 0 }}
      animate={still ? { scale: 1, rotate: 0, opacity: 1, y: 0 }
        : { scale: 1, rotate: [0, -3, 3, 0], opacity: 1, y: [0, -6, 0] }}
      transition={still ? { duration: 0 }
        : { scale: SPRING, opacity: { duration: .25 },
            rotate: { duration: 3.2, repeat: Infinity, ease: [...EASINGS.standard], delay: DURATIONS.hero / 1000 },
            y: { duration: 3.2, repeat: Infinity, ease: 'easeInOut', delay: .5 } }}>
      <Icon size={40} strokeWidth={1.5} aria-hidden/>
    </m.div>
    {[0,1,2].map(i => <m.span key={i} className="hero-mark-dot"
      style={{ insetInlineStart: `${16 + i * 32}%`, top: `${6 + (i % 2) * 10}%`,
        background: MOTION_COLORS.white }}
      animate={still ? { opacity: OPACITIES.faint, y: 0, scale: 1 } : { y: [0, -10, 0], opacity: [0, .9, 0], scale: [.5, 1, .5] }}
      transition={still ? { duration: 0 }
        : { duration: 1.8, delay: 1 + i * .2, repeat: Infinity, repeatDelay: 2.6 }}/>)}
  </div>
}
export function Rise({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion()
  return <m.div className={className}
    initial={reduce ? false : { opacity: 0, y: DISTANCES.card, scale: .98 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={{ ...SPRING, delay }}>{children}</m.div>
}
export function Stagger({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion()
  const step = useStaggerDelay(1, DELAYS.row / 1000)
  return <m.div initial="hidden" animate="show"
    variants={{ hidden: {}, show: { transition: { staggerChildren: reduce ? 0 : step } } }}>{children}</m.div>
}
export const staggerItem = {
  hidden: { opacity: 0, y: 26, scale: .98 },
  show: { opacity: 1, y: 0, scale: 1, transition: SPRING_SMALL },
}
export function Stamp({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion()
  return <m.span className="stamp" style={{ boxShadow: SHADOWS.card }}
    initial={reduce ? false : { scale: SCALES.stamp, rotate: -24, opacity: 0 }}
    animate={{ scale: 1, rotate: ROTATIONS.stamp, opacity: 1 }}
    transition={{ ...SPRING_SMALL, delay: .35 }}>{children}</m.span>
}
export function Press({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion()
  const feedback = usePressFeedback()
  return <m.span className="inline-block" onPointerDown={feedback}
    whileTap={reduce ? undefined : { scale: SCALES.press }}
    whileHover={reduce ? undefined : { scale: SCALES.hover }}
    transition={SPRING_SMALL}>{children}</m.span>
}
