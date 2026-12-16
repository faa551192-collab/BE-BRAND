// hooks/useCountUp — عدّ الأرقام تصاعديًا بسلاسة مع إيقاف فوري عند التقليل.
import { useEffect, useState } from 'react'
import { useReducedSafe } from './useReducedSafe'
export function useCountUp(target:number, ms=700){ const reduce=useReducedSafe(); const [v,setV]=useState(reduce?target:0); useEffect(()=>{ if(reduce){ setV(target); return } let raf=0; const t0=performance.now(); const step=(t:number)=>{ const p=Math.min(1,(t-t0)/ms); setV(Math.round(target*(1-Math.pow(1-p,3)))); if(p<1) raf=requestAnimationFrame(step) }; raf=requestAnimationFrame(step); return ()=>cancelAnimationFrame(raf) },[target,ms,reduce]); return v }
