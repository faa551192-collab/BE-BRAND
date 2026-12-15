/**
 * Ambient depth layer behind every screen (orbs + ring), role-tinted
 * via the --depth-* tokens in index.css. Decorative only:
 * aria-hidden, pointer-events none, reduced-motion freezes it.
 * No mascot shape — owner removed it Dec 15; the per-role visual
 * identity (palette, hero, dock, cards) stays.
 */
export function DepthAmbient() {
  return (
    <div className="bb-depth-ambient" aria-hidden="true">
      <span className="bb-depth-orb bb-depth-orb-a" />
      <span className="bb-depth-orb bb-depth-orb-b" />
      <span className="bb-depth-ring" />
    </div>
  )
}
