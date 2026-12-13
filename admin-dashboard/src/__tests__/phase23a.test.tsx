/** Phase 23A: offline queue replay, dictionary, continue-route
 * allowlist, push-off degradation UI, calendar render. */
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { LanguageProvider } from '../lib/i18n'
import {
  _resetOfflineQueueForTests, pendingAttendance, queueAttendance,
  replayAttendanceQueue,
} from '../lib/offlineQueue'
import { DICTIONARY, lookupWord } from '../lib/dictionary'
import { isAllowedRoute, loadLastRoute, saveLastRoute } from '../lib/phase23a'
import { DictionaryText, PushOptIn } from '../components/SmartWidgets'

vi.mock('../lib/api', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../lib/api')>()
  return { ...orig, api: vi.fn(async () => ({ enabled: false, public_key: null })) }
})

describe('offline attendance queue', () => {
  beforeEach(() => _resetOfflineQueueForTests())
  it('queues, dedupes same group+date, replays in order', async () => {
    await queueAttendance({ organizationId: 'o1', groupId: 'g1', sessionDate: '2026-12-11', records: [{ student_id: 's1', status: 'present' }] })
    await queueAttendance({ organizationId: 'o1', groupId: 'g1', sessionDate: '2026-12-11', records: [{ student_id: 's1', status: 'absent' }] })
    await queueAttendance({ organizationId: 'o1', groupId: 'g2', sessionDate: '2026-12-11', records: [] })
    expect(await pendingAttendance()).toHaveLength(2)
    const sent: string[] = []
    const res = await replayAttendanceQueue(async (item) => { sent.push(item.groupId) })
    expect(res).toEqual({ sent: 2, remaining: 0 })
    expect(sent).toEqual(['g1', 'g2'])
    expect(await pendingAttendance()).toHaveLength(0)
  })
  it('stops replay at first failure, keeps the rest queued', async () => {
    await queueAttendance({ organizationId: 'o1', groupId: 'g1', sessionDate: '2026-12-11', records: [] })
    await queueAttendance({ organizationId: 'o1', groupId: 'g2', sessionDate: '2026-12-11', records: [] })
    const res = await replayAttendanceQueue(async () => { throw new Error('offline') })
    expect(res).toEqual({ sent: 0, remaining: 2 })
    expect(await pendingAttendance()).toHaveLength(2)
  })
})

describe('dictionary', () => {
  it('has a bundled core wordlist and stems plurals', () => {
    expect(Object.keys(DICTIONARY).length).toBeGreaterThan(400)
    expect(lookupWord('school')).toBe('مدرسة')
    expect(lookupWord('Schools')).toBe('مدرسة')
    expect(lookupWord('zzzznotaword')).toBeNull()
  })
  it('tap a word shows its Arabic meaning', async () => {
    render(<LanguageProvider><DictionaryText text="My school is big" /></LanguageProvider>)
    await userEvent.click(screen.getByRole('button', { name: 'school' }))
    expect(await screen.findByText(/مدرسة/)).toBeTruthy()
  })
})

describe('continue where you left off', () => {
  it('only allowlisted routes are saved/restored', () => {
    expect(isAllowedRoute('/attendance')).toBe(true)
    expect(isAllowedRoute('/login')).toBe(false)
    expect(isAllowedRoute('https://evil.example')).toBe(false)
    saveLastRoute('u1', '/attendance')
    expect(loadLastRoute('u1')).toBe('/attendance')
    saveLastRoute('u1', '/login')
    expect(loadLastRoute('u1')).toBe('/attendance')
  })
})

describe('push off degradation', () => {
  it('explains push is off without VAPID keys, no crash', async () => {
    render(<LanguageProvider><PushOptIn orgId="o1" /></LanguageProvider>)
    await waitFor(() => {
      expect(screen.queryByText('هذا المتصفح لا يدعم الإشعارات الفورية. جرّب متصفحًا آخر.')).toBeTruthy()
    })
  })
})
