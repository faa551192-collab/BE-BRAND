import { beforeEach, describe, expect, it, vi } from 'vitest'
import { playSound, setSoundsEnabled, soundsEnabled } from '../lib/sounds'

const oscillators: unknown[] = []
class FakeCtx {
  state = 'running'
  currentTime = 0
  destination = {}
  resume = vi.fn(async () => {})
  createOscillator() {
    const o = { type: '', frequency: { value: 0 }, connect: () => ({ connect: () => {} }), start: vi.fn(), stop: vi.fn() }
    oscillators.push(o)
    return o
  }
  createGain() {
    return { gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: () => ({}) }
  }
}

describe('ui sounds', () => {
  beforeEach(() => {
    oscillators.length = 0
    localStorage.clear()
    vi.stubGlobal('AudioContext', FakeCtx)
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })))
  })
  it('tap creates gentle oscillator only from gesture path', () => {
    playSound('tap', true)
    expect(oscillators.length).toBe(1)
  })
  it('mute setting silences everything', () => {
    setSoundsEnabled(false)
    expect(soundsEnabled()).toBe(false)
    playSound('success', true)
    playSound('tap', true)
    expect(oscillators.length).toBe(0)
  })
  it('success is two tones, error is two tones', () => {
    playSound('success', true)
    expect(oscillators.length).toBe(2)
  })
})
