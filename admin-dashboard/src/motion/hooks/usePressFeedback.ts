// hooks/usePressFeedback — رد فعل اللمس: ضغط + صوت اختياري + اهتزاز خفيف.
import { useCallback } from 'react'
export function usePressFeedback(onCue?:()=>void){ return useCallback(()=>{ onCue?.(); try{ navigator.vibrate?.(8) }catch{ /* no haptics */ } },[onCue]) }
