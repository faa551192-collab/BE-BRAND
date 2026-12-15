// UI sounds: WebAudio tones, no files. Mute persists in
// localStorage; reduced-motion = silent; AudioContext only
// created inside a user gesture (never autoplays).
export type UiSound = 'tap' | 'success' | 'error' | 'notification'
const KEY = 'be-brand-sounds'
let ctx: AudioContext | null = null
let lastTap = 0
export function soundsEnabled(): boolean {
  try { return localStorage.getItem(KEY) !== 'off' } catch { return true }
}
export function setSoundsEnabled(on: boolean) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch { /* private mode */ }
}
const reduced = () => typeof matchMedia === 'function' &&
  matchMedia('(prefers-reduced-motion: reduce)').matches
function ensureCtx(gesture: boolean): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (!ctx) {
    if (!gesture) return null
    const AC = window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    ctx = new AC()
  }
  if (ctx.state === 'suspended' && gesture) void ctx.resume()
  return ctx
}
function tone(freq: number, at: number, dur: number, peak: number, type: OscillatorType = 'sine') {
  if (!ctx) return
  const osc = ctx.createOscillator(); const gain = ctx.createGain()
  osc.type = type; osc.frequency.value = freq
  const t0 = ctx.currentTime + at
  gain.gain.setValueAtTime(0, t0)
  gain.gain.linearRampToValueAtTime(peak, t0 + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(gain).connect(ctx.destination)
  osc.start(t0); osc.stop(t0 + dur + 0.02)
}
export function playSound(kind: UiSound, gesture = false) {
  if (!soundsEnabled() || reduced()) return
  if (kind === 'tap') {
    const now = Date.now(); if (now - lastTap < 90) return; lastTap = now
  }
  if (!ensureCtx(gesture || kind === 'tap')) return
  if (kind === 'tap') tone(620, 0, 0.07, 0.035, 'triangle')
  else if (kind === 'success') { tone(659, 0, 0.14, 0.05); tone(880, 0.09, 0.2, 0.05) }
  else if (kind === 'error') { tone(220, 0, 0.16, 0.045, 'triangle'); tone(185, 0.1, 0.2, 0.045, 'triangle') }
  else { tone(880, 0, 0.12, 0.04); tone(1175, 0.1, 0.16, 0.035) }
}
export function initUiSounds(): () => void {
  const onPointer = (e: PointerEvent) => {
    const el = (e.target as HTMLElement).closest('button, a, [role="button"]')
    if (el && !(el as HTMLButtonElement).disabled) playSound('tap', true)
  }
  document.addEventListener('pointerdown', onPointer, { passive: true })
  return () => document.removeEventListener('pointerdown', onPointer)
}
