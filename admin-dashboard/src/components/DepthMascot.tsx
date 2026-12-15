import { useId } from 'react'
import { cn } from '../lib/utils'
import type { RoleIdentityKey } from '../lib/roleIdentity'

/**
 * Depth mascot (charter §3, owner Dec 15): the 3D soul of the
 * reference videos, in every screen — as a lightweight layered
 * SVG (gradients + ground shadow + float/tilt in index.css,
 * transform/opacity only). No 3D library, no model files: it
 * must stay smooth on a cheap Android. Colors come from the
 * role-identity tokens (--depth-a/--depth-b/--peach), so the
 * same companion wears each role world's palette; the glyph
 * inside changes per role. Decorative only: aria-hidden,
 * pointer-events none, reduced-motion freezes it (index.css).
 */
export type DepthVariant = RoleIdentityKey | 'orb'

const GLYPHS: Record<DepthVariant, string> = {
  // Simple bold paths drawn in a 48 box, centered ~24,24.
  owner: 'M15 14h18v4a9 9 0 0 1-18 0z M15 16H9a6 6 0 0 0 7 6 M33 16h6a6 6 0 0 1-7 6 M24 27v5 M17 36h14', // trophy
  teacher: 'M12 13c4-2 8-2 12 1 4-3 8-3 12-1v20c-4-2-8-2-12 1-4-3-8-3-12-1z M24 14v20', // open book
  student: 'M24 8c5 5 7 11 6 18l-6 4-6-4c-1-7 1-13 6-18z M18 30l-4 7 7-3 M30 30l4 7-7-3', // rocket
  parent: 'M24 36S11 27 11 18a7 7 0 0 1 13-3 7 7 0 0 1 13 3c0 9-13 18-13 18z', // heart
  assistant: 'M14 25l7 7L35 16', // done check
  admin: 'M24 9l13 7v16l-13 7-13-7V16z M11 16l13 7 13-7 M24 23v16', // cube
  platform: 'M24 10v28 M10 24h28 M14 14l20 20 M34 14L14 34', // support spark
  orb: 'M17 24h.01 M31 24h.01 M17 31c2 3 12 3 14 0', // smile face
}

export function DepthMascot({
  variant = 'orb',
  className = 'h-16 w-16',
}: {
  variant?: DepthVariant
  className?: string
}) {
  const gradientId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  return (
    <span
      className={cn('bb-depth-mascot', className)}
      data-depth-variant={variant}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" className="bb-depth-svg" focusable="false">
        <defs>
          <radialGradient id={gradientId} cx="32%" cy="26%" r="85%">
            <stop offset="0%" stopColor="var(--depth-hi)" />
            <stop offset="38%" stopColor="var(--depth-a)" />
            <stop offset="100%" stopColor="var(--depth-b)" />
          </radialGradient>
        </defs>
        <ellipse className="bb-depth-shadow" cx="32" cy="57" rx="17" ry="4" />
        <g className="bb-depth-body">
          <circle cx="32" cy="30" r="23" fill={`url(#${gradientId})`} />
          <ellipse cx="23" cy="18" rx="9" ry="5.5" fill="var(--hero-text)" opacity="0.45" transform="rotate(-24 23 18)" />
          <circle cx="52" cy="16" r="5" fill="var(--peach)" />
          <circle cx="11" cy="42" r="3.5" fill="var(--depth-a)" opacity="0.75" />
          <g transform="translate(8 8)" fill="none" stroke="var(--hero-text)" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
            <path d={GLYPHS[variant]} />
          </g>
        </g>
      </svg>
    </span>
  )
}

/** Ambient depth layer behind every screen (orbs + ring), role-tinted. */
export function DepthAmbient() {
  return (
    <div className="bb-depth-ambient" aria-hidden="true">
      <span className="bb-depth-orb bb-depth-orb-a" />
      <span className="bb-depth-orb bb-depth-orb-b" />
      <span className="bb-depth-ring" />
    </div>
  )
}
