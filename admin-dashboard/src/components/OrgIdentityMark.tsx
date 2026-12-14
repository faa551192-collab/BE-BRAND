/**
 * The current org's disc mark (identity-leak fix, Dec 14) — one
 * component for every place a teacher/org face appears:
 * - variant "hero" (student/parent heroes): the brand org keeps
 *   Mostafa's teacher photo exactly; another org shows its own
 *   logo, or a neutral initial disc when it never uploaded one.
 * - variant "logo" (QR cards, shell): only the org's uploaded
 *   logo or its initial — the teacher photo never appears here,
 *   not even for the brand org (its card/shell looked like this
 *   before the fix and stays that way).
 * Unknown identity renders a neutral graduation-cap disc, so a
 * slow/failed identity read never breaks the screen and never
 * flashes the platform brand as the teacher.
 */
import { GraduationCap } from 'lucide-react'
import {
  logoSrc,
  orgColors,
  orgHeroIdentity,
  readableTextOn,
  type PublicIdentity,
} from '../lib/whiteLabel'
import { cn } from '../lib/utils'

export function OrgMark({
  identity,
  variant = 'hero',
  className,
  initialClassName,
}: {
  identity: PublicIdentity | null | undefined
  variant?: 'hero' | 'logo'
  /** Size classes for the disc, e.g. "h-11 w-11". */
  className?: string
  initialClassName?: string
}) {
  const hero = orgHeroIdentity(identity)
  const colors = orgColors(identity)
  const photoSrc =
    variant === 'hero' ? hero.photoSrc : logoSrc(identity?.logo_url)
  const initial =
    variant === 'hero'
      ? hero.initial
      : (identity?.name.trim().charAt(0) ?? '')
  if (photoSrc) {
    return (
      <span className={cn('bb-logo-disc shrink-0 p-0.5', className)}>
        <img
          src={photoSrc}
          alt={hero.displayName ?? ''}
          className="h-full w-full rounded-full object-cover"
        />
      </span>
    )
  }
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full font-black',
        className,
      )}
      style={{
        backgroundColor: colors.primary,
        color: readableTextOn(colors.primary),
      }}
      aria-hidden="true"
    >
      {initial ? (
        <span className={initialClassName}>{initial}</span>
      ) : (
        <GraduationCap className="h-1/2 w-1/2" />
      )}
    </span>
  )
}
