// hooks/useDirection — اتجاه الواجهة RTL/LTR لعكس الانزلاق تلقائيًا.
import { useEffect, useState } from 'react'
export function useDirection(){ const [dir,setDir]=useState<'rtl'|'ltr'>('rtl'); useEffect(()=>{ const read=()=>setDir(document.documentElement.dir==='ltr'?'ltr':'rtl'); read(); const mo=new MutationObserver(read); mo.observe(document.documentElement,{attributes:true,attributeFilter:['dir']}); return ()=>mo.disconnect() },[]); return { dir, sign: dir==='rtl' ? -1 : 1 } }
