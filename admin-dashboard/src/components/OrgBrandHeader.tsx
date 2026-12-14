/**
 * Branded print header (Phase 22B, white label) — the shared
 * header for the printable grade card, receipt, and student QR
 * card: the org's logo (or its initial), its name in its own
 * primary color, and a colored rule underneath. Falls back to the
 * caller's neutral name when no identity is loaded yet, so a print
 * never renders blank — and never wears the platform brand as
 * another teacher's identity (Dec 14 leak fix).
 *
 * The signature block is the teacher's signature on certificates /
 * grade cards: the signature image (hosted link) or the printed
 * name, or nothing when the org never set one.
 */
import {
  ensureContrast,
  logoSrc,
  orgColors,
  readableTextOn,
  type PublicIdentity,
} from '../lib/whiteLabel'
import { SURFACE_HEX } from '../lib/tokenColors'

export function OrgBrandHeader({
  identity,
  subtitle,
  fallbackName,
}: {
  identity: PublicIdentity | null | undefined
  subtitle: string
  /** Neutral stand-in (t.orgFallbackName) while identity loads. */
  fallbackName: string
}) {
  const colors = orgColors(identity)
  const src = logoSrc(identity?.logo_url)
  const name = identity?.name ?? fallbackName
  return (
    <div>
      <div className="flex items-center gap-3">
        {src ? (
          <span className="bb-logo-disc h-14 w-14 shrink-0 p-1">
            <img
              src={src}
              alt={name}
              className="h-full w-full rounded-full object-cover"
            />
          </span>
        ) : (
          <span className="bb-logo-disc h-14 w-14 shrink-0 p-1" aria-hidden="true">
            <span
              className="flex h-full w-full items-center justify-center rounded-full text-xl font-black"
              style={{
                backgroundColor: colors.primary,
                color: readableTextOn(colors.primary),
              }}
            >
              {name.trim().charAt(0) || 'B'}
            </span>
          </span>
        )}
        <div className="min-w-0">
          <h2
            className="text-lg font-bold leading-snug [overflow-wrap:anywhere]"
            style={{
              color: ensureContrast(colors.primary, SURFACE_HEX.light),
            }}
          >
            {name}
          </h2>
          <p className="text-sm text-muted">{subtitle}</p>
        </div>
      </div>
      <div
        className="mb-4 mt-3 h-0.5 w-full rounded"
        style={{ backgroundColor: colors.primary }}
        aria-hidden="true"
      />
    </div>
  )
}

export function OrgSignature({
  identity,
  label,
}: {
  identity: PublicIdentity | null | undefined
  label: string
}) {
  const src = identity?.signature_url
    ? logoSrc(identity.signature_url)
    : null
  const name = identity?.signature_name
  if (!src && !name) return null
  return (
    <div className="mt-5 border-t border-border pt-3 text-end">
      {src && (
        <img
          src={src}
          alt={label}
          className="ms-auto h-10 max-w-44 object-contain"
        />
      )}
      <p className="text-xs text-muted">{label}</p>
      {name && <p className="text-sm font-bold text-text">{name}</p>}
    </div>
  )
}
