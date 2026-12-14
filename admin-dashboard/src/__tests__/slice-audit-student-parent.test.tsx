/**
 * Slice audit (StudentHome/ParentHome/Reports/Calendar/Profile/
 * WatchLesson/Revision): locks the mobile-360 + desktop defects
 * fixed in that pass so they cannot silently return.
 */
// @ts-expect-error node builtin in test env
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (p: string) => readFileSync(p, 'utf8')
const student = read('src/pages/StudentHome.tsx')
const parent = read('src/pages/ParentHome.tsx')
const reports = read('src/pages/Reports.tsx')
const calendar = read('src/pages/Calendar.tsx')
const profile = read('src/pages/Profile.tsx')
const watch = read('src/pages/WatchLesson.tsx')
const revision = read('src/pages/Revision.tsx')

describe('slice audit regressions', () => {
  it('student sections name themselves and reset scroll (drawer destinations)', () => {
    expect(student).toContain("tab !== 'overview'")
    expect(student).toContain('t.studentTabLearn')
    expect(student).toContain('window.scrollTo({ top: 0 })')
    // No in-page tab bar: sections stay in drawer/bottom nav.
    expect(student).not.toContain('setTab')
  })

  it('secondary query failures are errors, never false empty states', () => {
    expect(student).toContain('homeworkQ.isError')
    expect(student).toContain('examsQ.isError')
    expect(student).toContain('speakingQ.isError')
    expect(parent).toContain('childHomeworkQ.isError')
    expect(revision).toContain('submissionsQ.isError')
    expect(revision).toContain('boardQ.isError')
    expect(revision).toContain('settings && !settings.leaderboard_visible')
  })

  it('contrast: no bare text-danger on surfaces (2.0:1 in dark), token bars', () => {
    expect(reports).not.toMatch(/text-danger(?![-\w])/)
    expect(student).not.toContain('bg-amber-500')
    expect(student).not.toContain('bg-emerald-500')
    expect(student).not.toContain('text-orange-800')
  })

  it('reports: student/parent get no single no-op tab; compare table scrolls intentionally', () => {
    expect(reports).toContain('{!isStudent && !isParent && (')
    expect(reports).toContain('aria-pressed={tab ===')
    expect(reports).toContain('min-w-[600px]')
  })

  it('calendar desktop cells cap event chips like mobile dots', () => {
    expect(calendar).toContain('dayEvents.slice(0, 3)')
    expect(calendar).toContain('grid-cols-1 gap-2 sm:grid-cols-2')
    expect(calendar).toContain('t.statusActive')
  })

  it('profile does not repeat name/role rows under the header', () => {
    expect(profile).not.toContain('t.profileName')
    expect(profile).not.toContain('t.profileRole')
    expect(profile).toContain('break-all')
  })

  it('watch lesson arrows flip with language and back returns to lessons section', () => {
    expect(watch).toContain("lang === 'ar' ? <ArrowRight")
    expect(watch).toContain("lang === 'ar' ? <ArrowLeft")
    expect(watch).toContain("'/?section=learn'")
    expect(watch).toContain('max-w-[75%] truncate')
  })

  it('parent header does not duplicate attendance/average chips over the bars', () => {
    expect(parent).not.toContain('bg-warning-soft px-3.5 py-2')
    expect(parent).toContain('leading-[1.15]')
  })
})
