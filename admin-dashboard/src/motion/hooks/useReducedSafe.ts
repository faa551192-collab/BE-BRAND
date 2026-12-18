// hooks/useReducedSafe — تقليل حركة آمن: يحترم النظام وإعداد المستخدم معًا.
import { useReducedMotion } from '../../lib/motion-lite'
export function useReducedSafe(){ return useReducedMotion() ?? false }
