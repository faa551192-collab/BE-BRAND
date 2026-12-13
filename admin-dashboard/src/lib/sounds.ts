/**
 * UI sounds (Dec 13, owner request): subtle tap/success/error/
 * notification tones generated with WebAudio — no audio files.
 * Gentle volume, mute setting in localStorage, respects
 * prefers-reduced-motion (quiet preference = no sounds), and the
 * AudioContext is only created/resumed inside a user gesture, so
 * nothing ever autoplays.
 */
export type UiSound = 'tap' | 'success' | 'error' | 'notification'

const KEY = 'be-brand-sounds'
let ctx: AudioContext | null = null
let unlocked = false
let lastTap = 0

export function soundsEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

export function setSoundsEnabled(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    /* private mode: setting just won't persist */
  }
}

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function ensureCtx(fromGesture: boolean): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    if (!fromGesture) return null // never create before a gesture
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    ctx = new AC()
  }
  if (ctx.state === 'suspended' && fromGesture) void ctx.resume()
  if (ctx.state === 'running') unlocked = true
  return ctx
}

function tone(freq: number, at: number, dur: number, gainPeak: number, type: OscillatorType = 'sine') {
  if (!ctx) return
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.value = freq
  const t0 = ctx.currentTime + at
  gain.gain.setValueAtTime(0, t0)
  gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(gain).connect(ctx.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

export function playSound(kind: UiSound, fromGesture = false) {
  if (!soundsEnabled() || reducedMotion()) return
  if (kind === 'tap') {
    const now = Date.now()
    if (now - lastTap < 90) return
    lastTap = now
  }
  if (!ensureCtx(fromGesture || kind === 'tap')) return
  if (!unlocked && kind === 'notification') return
  switch (kind) {
    case 'tap':
      tone(620, 0, 0.07, 0.035, 'triangle')
      break
    case 'success':
      tone(659, 0, 0.14, 0.05)
      tone(880, 0.09, 0.2, 0.05)
      break
    case 'error':
      tone(220, 0, 0.16, 0.045, 'triangle')
      tone(185, 0.1, 0.2, 0.045, 'triangle')
      break
    case 'notification':
      tone(880, 0, 0.12, 0.04)
      tone(1175, 0.1, 0.16, 0.035)
      break
  }
}

/** Wire global listeners once: tap on buttons/links, success/error
 *  from sonner toasts appearing in the DOM. Returns cleanup. */
export function initUiSounds(): () => void {
  const onPointer = (e: PointerEvent) => {
    const el = (e.target as HTMLElement).closest('button, a, [role="button"]')
    if (el && !(el as HTMLButtonElement).disabled) playSound('tap', true)
  }
  document.addEventListener('pointerdown', onPointer, { passive: true })
  const seen = new WeakSet<Element>()
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement)) return
        const toasts = node.matches?.('[data-sonner-toast]')
          ? [node]
          : Array.from(node.querySelectorAll?.('[data-sonner-toast]') ?? [])
        for (const toastEl of toasts) {
          if (seen.has(toastEl)) continue
          seen.add(toastEl)
          const type = toastEl.getAttribute('data-type')
          if (type === 'success') playSound('success')
          else if (type === 'error') playSound('error')
          else if (type) playSound('notification')
        }
      })
    }
  })
  observer.observe(document.body, { childList: true, subtree: true })
  return () => {
    document.removeEventListener('pointerdown', onPointer)
    observer.disconnect()
  }
}
