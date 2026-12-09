import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/**
 * cn (Phase H4, shadcn/ui convention): merges conditional class names
 * and drops conflicting Tailwind classes (e.g. `bg-white bg-slate-50`
 * keeps only the last one) so component variants compose safely.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
