import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { HeroMark, kindForPath, Stamp } from '../components/motion'
import { globalSearch, attendanceRoster, activityFeed } from '../lib/endpoints'
describe('blue/white function motion', () => {
  it('maps pages to function kinds', () => {
    expect(kindForPath('/attendance')).toBe('attendance')
    expect(kindForPath('/finance')).toBe('finance')
    expect(kindForPath('/')).toBe('home')
  })
  it('hero mark renders per kind', () => {
    const { container } = render(<HeroMark kind="exams"/>)
    expect(container.querySelector('[data-hero-mark="exams"]')).toBeTruthy()
  })
  it('stamp renders', () => { render(<Stamp>حاضر</Stamp>); expect(screen.getByText('حاضر')).toBeInTheDocument() })
})
describe('new endpoints fall back gracefully', () => {
  afterEach(() => vi.unstubAllGlobals())
  const stub = (handler: (url: string) => unknown) =>
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = handler(String(url))
      return body === null
        ? { ok: false, status: 404, headers: { get: () => 'application/json' },
            json: async () => ({ error: { code: 'not_found', message: 'no' } }), clone() { return this } }
        : { ok: true, status: 200, headers: { get: () => 'application/json' },
            json: async () => body, clone() { return this } }
    }))
  it('search falls back to students/groups when /search is absent', async () => {
    stub(u => u.includes('/search') ? null
      : u.includes('/students') ? { items: [{ id: '1', full_name: 'أحمد', grade_level: 'prep3' }] }
      : { items: [] })
    const hits = await globalSearch('أحمد', 'org1')
    expect(hits[0].title).toBe('أحمد'); expect(hits[0].to).toBe('/students')
  })
  it('roster falls back to students + records', async () => {
    stub(u => u.includes('/attendance/roster') ? null
      : u.includes('/students') ? { items: [{ id: 's1', full_name: 'أحمد', code: '1001' }] }
      : { items: [{ student_id: 's1', status: 'present' }] })
    const rows = await attendanceRoster('org1', 'g1', '2026-12-15')
    expect(rows).toEqual([{ student_id: 's1', full_name: 'أحمد', code: '1001',
      status: 'present', avatar_url: undefined, photo_url: undefined }])
  })
  it('activity falls back to notifications', async () => {
    stub(u => u.includes('/smart/activity') ? null
      : { items: [{ id: 'n1', title: 'تنبيه', created_at: '2026-12-15T10:00:00Z' }] })
    const feed = await activityFeed('org1')
    expect(feed[0].title).toBe('تنبيه')
  })
})
