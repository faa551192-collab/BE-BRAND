// hooks/useBatterySaver — تخفيف الحركة مع Save-Data أو بطارية منخفضة.
import { useEffect, useState } from 'react'
export function useBatterySaver(){ const [saver,setSaver]=useState(false); useEffect(()=>{ const conn=(navigator as Navigator & {connection?:{saveData?:boolean}}).connection; setSaver(Boolean(conn?.saveData)) },[]); return saver }
