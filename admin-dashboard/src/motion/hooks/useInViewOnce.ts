// hooks/useInViewOnce — تشغيل الحركة مرة واحدة عند الظهور في الشاشة.
import { useEffect, useRef, useState } from 'react'
export function useInViewOnce<T extends HTMLElement>(){ const ref=useRef<T|null>(null); const [seen,setSeen]=useState(false); useEffect(()=>{ const el=ref.current; if(!el||seen) return; if(typeof IntersectionObserver==='undefined'){ setSeen(true); return } const io=new IntersectionObserver(e=>{ if(e[0]?.isIntersecting){ setSeen(true); io.disconnect() } },{threshold:.25}); io.observe(el); return ()=>io.disconnect() },[seen]); return { ref, seen } }
