// hooks/useMediaQuery — استعلام وسائط تفاعلي لعرض الشاشة والحركة.
import { useEffect, useState } from 'react'
export function useMediaQuery(query:string){ const [match,setMatch]=useState(false); useEffect(()=>{ const mq=window.matchMedia(query); const read=()=>setMatch(mq.matches); read(); mq.addEventListener('change',read); return ()=>mq.removeEventListener('change',read) },[query]); return match }
