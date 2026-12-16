// hooks/useVisibilityPause — إيقاف حركات الخمول عند إخفاء التبويب توفيرًا للبطارية.
import { useEffect, useState } from 'react'
export function useVisibilityPause(){ const [visible,setVisible]=useState(true); useEffect(()=>{ const read=()=>setVisible(document.visibilityState==='visible'); read(); document.addEventListener('visibilitychange',read); return ()=>document.removeEventListener('visibilitychange',read) },[]); return visible }
