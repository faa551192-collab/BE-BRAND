import { m, useReducedMotion } from 'motion/react'
// Champion entrance: spotlight + trophy figure walks in, name
// giant above. White figure + trophy on the royal-blue hero.
// Reduced motion: final state immediately, no travel.
export function ChampionEntrance({ name, title, pointsLabel }:
  { name: string; title: string; pointsLabel: string }) {
  const still = useReducedMotion()
  return <section data-testid="champion-entrance" aria-label={`${title}: ${name}`}
    className="hero-card relative p-6 mb-5 text-center">
    <m.div aria-hidden className="absolute inset-x-16 -top-10 h-44 rounded-full bg-white/15 blur-2xl"
      initial={still ? false : { opacity: 0, scale: .6 }}
      animate={{ opacity: 1, scale: 1 }} transition={{ duration: .8 }} />
    <m.div className="relative"
      initial={still ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }} transition={{ duration: .55, delay: still ? 0 : .15 }}>
      <div className="text-white/60 font-extrabold tracking-wide">{title}</div>
      <div className="text-4xl font-extrabold my-1"><bdi>{name}</bdi></div>
      <div className="text-white/70 font-bold">{pointsLabel}</div>
    </m.div>
    <m.svg viewBox="0 0 120 130" className="relative mx-auto mt-2 h-32" role="img"
      aria-label="كأس البطل"
      initial={still ? false : { x: 90, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={still ? { duration: 0 } : { type: 'spring', stiffness: 55, damping: 13, delay: .25 }}>
      <circle cx="60" cy="26" r="13" fill="#eaf2fe" />
      <path d="M60 40v34" stroke="#ffffff" strokeWidth="11" strokeLinecap="round" />
      <m.path d="M58 50q-20-4-26-20" stroke="#eaf2fe" strokeWidth="8" fill="none" strokeLinecap="round"
        animate={still ? {} : { rotate: [0, -14, 0] }}
        transition={{ repeat: 2, duration: .45, delay: .9 }} style={{ originX: '58px', originY: '50px' }} />
      <path d="M62 50q16-2 22-14" stroke="#eaf2fe" strokeWidth="8" fill="none" strokeLinecap="round" />
      <g>
        <path d="M78 8h22v10a11 11 0 0 1-22 0z" fill="#ffffff" />
        <path d="M78 12H70a8 8 0 0 0 9 8M100 12h8a8 8 0 0 1-9 8" stroke="#ffffff" strokeWidth="4" fill="none" />
        <path d="M89 29v7M80 40h18" stroke="#ffffff" strokeWidth="5" strokeLinecap="round" />
      </g>
      <m.path d="M56 74l-9 36" stroke="#eaf2fe" strokeWidth="9" strokeLinecap="round"
        animate={still ? {} : { rotate: [0, 10, 0] }} transition={{ repeat: 3, duration: .3 }}
        style={{ originX: '56px', originY: '74px' }} />
      <m.path d="M64 74l10 36" stroke="#eaf2fe" strokeWidth="9" strokeLinecap="round"
        animate={still ? {} : { rotate: [0, -10, 0] }} transition={{ repeat: 3, duration: .3, delay: .15 }}
        style={{ originX: '64px', originY: '74px' }} />
    </m.svg>
    {[18, 50, 82].map((x, i) => <m.span key={x} aria-hidden
      className="absolute h-2 w-2 rounded-full bg-white"
      style={{ insetInlineStart: `${x}%`, bottom: 18 }}
      initial={still ? false : { opacity: 0, y: 0 }}
      animate={{ opacity: still ? .9 : [0, 1, 0], y: still ? 0 : -46 }}
      transition={{ duration: 1.1, delay: .7 + i * .18 }} />)}
    <div aria-hidden className="relative mx-auto h-1.5 w-40 rounded-full bg-white/70" />
  </section>
}
