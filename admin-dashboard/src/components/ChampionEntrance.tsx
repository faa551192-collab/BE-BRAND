/**
 * Champion entrance (owner idea, Dec 13): on the leaderboard the
 * week's hero walks in through a shining spotlight holding the
 * trophy, stops centre-stage, and their name appears above them.
 * Lightweight inline SVG + CSS transform/opacity only — no 3D, no
 * images, safe on low-end Android. Reduced-motion shows the final
 * pose statically (see index.css).
 */
export function ChampionEntrance({
  name,
  title,
  pointsLabel,
}: {
  name: string
  title: string
  pointsLabel: string
}) {
  return (
    <div
      className="bb-champion"
      role="img"
      aria-label={`${title}: ${name} · ${pointsLabel}`}
      data-testid="champion-entrance"
    >
      <div className="bb-champion-spot" aria-hidden="true" />
      <div className="bb-champion-name" aria-hidden="true">
        <span className="bb-champion-title">{title}</span>
        <bdi className="bb-champion-hero">{name}</bdi>
        <span className="bb-champion-points">{pointsLabel}</span>
      </div>
      <svg
        className="bb-champion-figure"
        viewBox="0 0 120 140"
        aria-hidden="true"
        focusable="false"
      >
        {/* head */}
        <circle cx="52" cy="26" r="13" fill="#F0C18D" />
        <path d="M39 24a13 13 0 0 1 26 0l-4-9a16 16 0 0 0-18 0z" fill="#49426C" />
        {/* smile */}
        <path d="M46 30q6 5 12 0" stroke="#49426C" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        <circle cx="47" cy="25" r="1.8" fill="#49426C" />
        <circle cx="57" cy="25" r="1.8" fill="#49426C" />
        {/* body */}
        <path d="M38 44q14-7 28 0l4 34H34z" fill="#B69DEE" />
        {/* arm raised holding the trophy */}
        <path d="M64 50q16-6 20-20" stroke="#F0C18D" strokeWidth="8" fill="none" strokeLinecap="round" />
        {/* other arm waving */}
        <path className="bb-champion-wave" d="M40 52q-14-4-18-16" stroke="#F0C18D" strokeWidth="8" fill="none" strokeLinecap="round" />
        {/* trophy */}
        <g className="bb-champion-trophy">
          <path d="M76 8h20l-2 14a8 8 0 0 1-16 0z" fill="#E9B44C" />
          <path d="M76 11q-8 1-6 7t8 5M96 11q8 1 6 7t-8 5" stroke="#E9B44C" strokeWidth="3" fill="none" />
          <path d="M84 30h4v6h-4zM78 38h16v4H78z" fill="#C98F2D" />
          <path d="M86 13l1.6 3.4L91 17l-2.6 2.4.8 3.6L86 21.2 82.8 23l.8-3.6L81 17l3.4-.6z" fill="#FFF3D6" />
        </g>
        {/* legs mid-stride, settle at centre */}
        <path className="bb-champion-leg-a" d="M46 78l-6 34" stroke="#F0C18D" strokeWidth="9" strokeLinecap="round" />
        <path className="bb-champion-leg-b" d="M60 78l8 34" stroke="#F0C18D" strokeWidth="9" strokeLinecap="round" />
        <ellipse cx="38" cy="116" rx="9" ry="4" fill="#E9B44C" />
        <ellipse cx="70" cy="116" rx="9" ry="4" fill="#E9B44C" />
      </svg>
      <div className="bb-champion-floor" aria-hidden="true" />
      <span className="bb-champion-spark bb-champion-spark-1" aria-hidden="true" />
      <span className="bb-champion-spark bb-champion-spark-2" aria-hidden="true" />
      <span className="bb-champion-spark bb-champion-spark-3" aria-hidden="true" />
    </div>
  )
}
