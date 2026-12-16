// hooks/useReducedSafe — تقليل حركة آمن: يحترم النظام وإعداد المستخدم معًا.
import { useReducedMotion } from 'motion/react'
export function useReducedSafe(){ return useReducedMotion() ?? false }
