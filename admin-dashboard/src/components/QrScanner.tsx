// QR scanner (Phase 19) — html5-qrcode, loaded lazily so the main
// bundle never pays for the camera library until the teacher opens
// the scanner. The library is dynamically imported (code-split chunk);
// `loadScanner` is injectable so Vitest can hand in a fake scanner
// instead of a real camera.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CameraOff } from 'lucide-react'
import { Button } from './ui'
import { useLang } from '../lib/i18n'
import { shouldIgnoreScan } from '../lib/phase19'

type Html5QrcodeModule = typeof import('html5-qrcode')

const READER_ID = 'be-brand-qr-reader'

export default function QrScanner({
  onScan,
  onFallback,
  loadScanner,
}: {
  /** Called with the decoded payload (full BE-BRAND:ATTEND:… or bare code). */
  onScan: (payload: string) => void
  /** Camera unusable — the parent switches back to code search. */
  onFallback?: () => void
  loadScanner?: () => Promise<Html5QrcodeModule>
}) {
  const { t } = useLang()
  const [state, setState] = useState<'idle' | 'starting' | 'scanning' | 'error'>('idle')
  const [errorKind, setErrorKind] = useState<'denied' | 'unavailable' | null>(null)
  const scannerRef = useRef<InstanceType<Html5QrcodeModule['Html5Qrcode']> | null>(null)
  const lastScanRef = useRef<{ payload: string; at: number } | null>(null)
  const onScanRef = useRef(onScan)
  onScanRef.current = onScan
  const mountedRef = useRef(true)

  const stop = useCallback(async () => {
    const scanner = scannerRef.current
    scannerRef.current = null
    if (scanner) {
      try {
        await scanner.stop()
      } catch {
        // Already stopped (e.g. camera unplugged) — nothing to do.
      }
      try {
        await scanner.clear()
      } catch {
        // Element already gone — ignore.
      }
    }
    if (mountedRef.current) setState('idle')
  }, [])

  const start = useCallback(async () => {
    setErrorKind(null)
    setState('starting')
    try {
      const mod = loadScanner
        ? await loadScanner()
        : await import('html5-qrcode')
      const cameras = await mod.Html5Qrcode.getCameras()
      if (cameras.length === 0) {
        setErrorKind('unavailable')
        setState('error')
        return
      }
      const scanner = new mod.Html5Qrcode(READER_ID)
      scannerRef.current = scanner
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (decodedText: string) => {
          const now = Date.now()
          if (shouldIgnoreScan(lastScanRef.current, decodedText, now)) return
          lastScanRef.current = { payload: decodedText, at: now }
          onScanRef.current(decodedText)
        },
        () => {
          // Per-frame decode failures are normal (no QR in frame) —
          // the library keeps scanning; nothing to report.
        },
      )
      if (mountedRef.current) setState('scanning')
    } catch (err) {
      const name = err instanceof Error ? err.name : ''
      setErrorKind(
        name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable',
      )
      setState('error')
    }
  }, [loadScanner])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      void stop()
    }
  }, [stop])

  return (
    <div>
      <div
        id={READER_ID}
        data-testid="qr-reader"
        className="overflow-hidden rounded-xl bg-black"
      />
      {state === 'scanning' && (
        <p className="mt-2 text-sm text-muted">{t.scanQrHint}</p>
      )}
      {state === 'error' && (
        <div className="mt-2 rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-text">
          {errorKind === 'denied' ? t.scanCameraDenied : t.scanCameraUnavailable}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {state === 'idle' || state === 'error' ? (
          <Button onClick={() => void start()}>
            <Camera className="h-4 w-4" /> {t.scanStart}
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => void stop()} disabled={state === 'starting'}>
            <CameraOff className="h-4 w-4" /> {t.scanStop}
          </Button>
        )}
        {onFallback && (
          <Button variant="ghost" onClick={onFallback}>
            {t.scanUseCodeSearch}
          </Button>
        )}
      </div>
    </div>
  )
}
