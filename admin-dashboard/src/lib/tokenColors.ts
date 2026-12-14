/**
 * JS mirror of the few design-token hex values that JavaScript APIs
 * need as literal hex strings (ensureContrast / readableTextOn in
 * whiteLabel.ts take hex arguments — a CSS var() cannot be passed).
 *
 * This is the ONLY place outside index.css / whiteLabel.ts presets /
 * ChampionEntrance art where raw hex may live. Every value here must
 * match the token of the same name in src/index.css; the color guard
 * test (src/__tests__/color-guard.test.ts) fails if they drift.
 * For styling, always use the token utilities (bg-surface, text-text…)
 * or var(--token) — never import these for CSS.
 */

/** Light-theme accent purple (--accent in :root). Pinned for the
 *  cinematic/neutral login CTA in both themes, as before. */
export const ACCENT_HEX = '#2b124c'

/** Peach hero background (--peach / --hero-bg, same in both themes). */
export const PEACH_HEX = '#dfb6b2'

/** --surface per theme, for ensureContrast background arguments. */
export const SURFACE_HEX = { light: '#ffffff', dark: '#2b124c' } as const

/** --background per theme, for ensureContrast background arguments. */
export const BACKGROUND_HEX = { light: '#ffffff', dark: '#190019' } as const
