import { describe, it, expect, vi, afterEach } from 'vitest'
import homeSrc from '../pages/home.tsx?raw'
import screensSrc from '../pages/screens.tsx?raw'
import publicSrc from '../pages/public.tsx?raw'
import appSrc from '../App.tsx?raw'
import navSrc from '../lib/nav.ts?raw'
import shellSrc from '../components/shell.tsx?raw'
import i18nSrc from '../lib/i18n.tsx?raw'
import { activityFeed } from '../lib/endpoints'
import { childrenRows } from '../lib/format'

// Live blue defects Dec 16: owner finance 422 (no year/month),
// student/parent 422 (/me + notifications without organization_id)
// and 403s from staff-only endpoints on member screens.
const SRC: Record<string,string> = { 'pages/home.tsx': homeSrc, 'pages/screens.tsx': screensSrc, 'pages/public.tsx': publicSrc, 'App.tsx': appSrc, 'lib/nav.ts': navSrc, 'components/shell.tsx': shellSrc, 'lib/i18n.tsx': i18nSrc }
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
  it('parent children parse the bare-array /me/children response', () => {
    // Break-system Dec 16: API returns [...] directly; the home screen
    // read data.children and always showed "no children registered".
    expect(childrenRows([{ id: 'c1' }])).toEqual([{ id: 'c1' }])
    expect(childrenRows({ children: [{ id: 'c2' }] })).toEqual([{ id: 'c2' }])
    expect(childrenRows(null)).toEqual([])
    expect(childrenRows({})).toEqual([])
  })
  it('notifications screen sends organization_id; reports is staff-only', () => {
    expect(src('pages/screens.tsx')).not.toContain("endpoint:'/notifications', orgParam:false")
    expect(src('App.tsx')).toContain('path="/reports" element={<Guard roles={STAFF}>')
    expect(src('lib/nav.ts')).toContain("to:'/reports', key:'reports', icon:BarChart3, roles:STAFF")
    expect(src('components/shell.tsx')).toContain('{staff && <SearchPress')
    // Fix Round 3.1: label is localized via i18n (ar value unchanged).
    expect(src('components/shell.tsx')).toContain("aria-label={t('globalSearch')}")
    expect(src('lib/i18n.tsx')).toContain("globalSearch:'بحث شامل'")
  })
})

// Batch F Wave 1 DNA assertions (added Dec 16; the live-blue
// regression assertions above stay at full strength).
import shellSrc2 from '../components/shell.tsx?raw'
import homeSrc2 from '../pages/home.tsx?raw'
describe('visual DNA wave 1 shell + home', () => {
  it('shell sets data-world, brand mark, role badge, per-role dock', () => {
    expect(shellSrc2).toContain('data-world={world}')
    expect(shellSrc2).toContain('BE BRAND')
    expect(shellSrc2).toContain('IN ENGLISH')
    expect(shellSrc2).toContain('roleLabel(role, lang)')
    for (const r of ['PARENT', 'STUDENT', 'TEACHER', 'ORGANIZATION_OWNER', 'ADMIN', 'ASSISTANT', 'SUPER'])
      expect(shellSrc2).toContain(`${r}: [`)
    expect(shellSrc2).not.toContain('dock-plus')
  })
  it('glass search only where allowed; home finance owner-only', () => {
    expect(shellSrc2).toContain('glassSearchAllowed(role, isSuper)')
    expect(homeSrc2).toContain('glassSearchAllowed(role, isSuper)')
    expect(homeSrc2).toContain("to !== '/finance' || canFinance")
    // Admin/assistant/teacher tiles never include finance.
    const adminTiles = homeSrc2.slice(homeSrc2.indexOf('ADMIN_TILES'), homeSrc2.indexOf('TEACHER_TILES'))
    const assistantTiles = homeSrc2.slice(homeSrc2.indexOf('ASSISTANT_TILES'), homeSrc2.indexOf('STUDENT_TILES'))
    expect(adminTiles).not.toContain('/finance')
    expect(assistantTiles).not.toContain('/finance')
    expect(homeSrc2).toContain('isOwner ? <States')
  })
  it('icon stroke is 1.5 and sizes are on the 16/20/24/32 scale in shell/home/ui', () => {
    for (const src of [shellSrc2, homeSrc2]) {
      for (const m of src.matchAll(/strokeWidth=\{([0-9.]+)\}/g))
        expect(m[1]).toBe('1.5')
      for (const m of src.matchAll(/<([A-Z][A-Za-z0-9]*)[^>]*?size=\{(\d+)\}/g))
        if (m[1] !== 'Avatar') expect([16, 20, 24, 32]).toContain(Number(m[2]))
    }
  })
})
