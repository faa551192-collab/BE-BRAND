import { describe, it, expect, vi, afterEach } from 'vitest'
import homeSrc from '../pages/home.tsx?raw'
import screensSrc from '../pages/screens.tsx?raw'
import publicSrc from '../pages/public.tsx?raw'
import appSrc from '../App.tsx?raw'
import navSrc from '../lib/nav.ts?raw'
import shellSrc from '../components/shell.tsx?raw'
import { activityFeed } from '../lib/endpoints'

// Live blue defects Dec 16: owner finance 422 (no year/month),
// student/parent 422 (/me + notifications without organization_id)
// and 403s from staff-only endpoints on member screens.
const SRC: Record<string,string> = { 'pages/home.tsx': homeSrc, 'pages/screens.tsx': screensSrc, 'pages/public.tsx': publicSrc, 'App.tsx': appSrc, 'lib/nav.ts': navSrc, 'components/shell.tsx': shellSrc }
const src = (p: string) => SRC[p]
describe('live blue params + staff guards', () => {
  afterEach(() => vi.unstubAllGlobals())
  const capture = () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(String(url))
      return { ok: true, status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ items: [{ id: 'n1', title: 'تنبيه' }] }),
        clone() { return this } }
    }))
    return urls
  }
  it('member activity reads own notifications with organization_id only', async () => {
    const urls = capture()
    const feed = await activityFeed('org1', false)
    expect(feed[0].title).toBe('تنبيه')
    expect(urls).toHaveLength(1)
    expect(urls[0]).toContain('/notifications?')
    expect(urls[0]).toContain('organization_id=org1')
    expect(urls[0]).not.toContain('/smart/')
  })
  it('staff activity uses limit + organization_id', async () => {
    const urls = capture()
    await activityFeed('org1', true)
    expect(urls[0]).toContain('/smart/activity?')
    expect(urls[0]).toContain('organization_id=org1')
    expect(urls[0]).toContain('limit=10')
  })
  it('owner finance sends year/month and reads total_* fields', () => {
    const home = src('pages/home.tsx')
    expect(home).toContain('year: now.getFullYear(), month: now.getMonth() + 1')
    expect(home).toContain('total_collected_piasters')
    expect(home).toContain('total_expected_piasters')
  })
  it('student/parent /me calls carry organization_id', () => {
    const home = src('pages/home.tsx')
    expect(home).toContain('/me/student${qs({ organization_id: orgId })}')
    expect(home).toContain('/me/children${qs({ organization_id: orgId })}')
    expect(src('pages/public.tsx')).toContain('orgId && isStudent')
  })
  it('notifications screen sends organization_id; reports is staff-only', () => {
    expect(src('pages/screens.tsx')).not.toContain("endpoint:'/notifications', orgParam:false")
    expect(src('App.tsx')).toContain('path="/reports" element={<Guard roles={STAFF}>')
    expect(src('lib/nav.ts')).toContain("to:'/reports', key:'reports', icon:BarChart3, roles:STAFF")
    expect(src('components/shell.tsx')).toContain('{staff && <SearchPress')
    expect(src('components/shell.tsx')).toContain('aria-label="بحث شامل"')
  })
})
