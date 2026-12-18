// Named-import re-export so Rollup tree-shakes LazyMotion alone.
// `import('motion/react').then(m => m.LazyMotion)` (namespace access)
// kept every export of the full entry in the chunk (~171 kB) and
// static-linked the animation-features chunk into the boot chain.
import { LazyMotion } from 'motion/react'
export default LazyMotion
