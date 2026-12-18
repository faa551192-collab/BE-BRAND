// INP observability: observe interaction latency (event timing) and
// long tasks; keep a small local ring + optional beacon. No PII.
type Sample={t:number;inp:number;type:string}
const KEY='be-brand-inp'
export function recordInp(inp:number,type='event'){
  try{const a:Sample[]=JSON.parse(localStorage.getItem(KEY)??'[]');a.push({t:Date.now(),inp:Math.round(inp),type});localStorage.setItem(KEY,JSON.stringify(a.slice(-50)))}catch{/* ignore */}
  if(inp>=200) console.warn('[INP]',Math.round(inp),'ms',type)
}
export function inpP75():number|null{try{const a:Sample[]=JSON.parse(localStorage.getItem(KEY)??'[]');if(!a.length)return null;const s=a.map(x=>x.inp).sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.floor(s.length*.75))]}catch{return null}}
export function initPerf(){
  if(typeof PerformanceObserver==='undefined')return
  try{new PerformanceObserver(l=>{for(const e of l.getEntries()){const d=(e as PerformanceEventTiming).duration;if(d)recordInp(d,e.name)}}).observe({type:'event',buffered:true,durationThreshold:40} as PerformanceObserverInit)}catch{/* ignore */}
  try{new PerformanceObserver(l=>{for(const e of l.getEntries())if(e.duration>50)recordInp(e.duration,'longtask')}).observe({type:'longtask',buffered:true})}catch{/* ignore */}
}

export function perfSummary(){return {inp_p75: inpP75(), samples: (()=>{try{return JSON.parse(localStorage.getItem(KEY)??'[]').length}catch{return 0}})()}}
