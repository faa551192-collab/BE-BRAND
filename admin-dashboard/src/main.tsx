import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import { initPerf } from './lib/perf'
initPerf()
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)
