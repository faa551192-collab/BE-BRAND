/**
 * Screens gap-audit wave regression guards (owner rule:
 * «تظبيط الشغل أهم من الشغل نفسه»). These pin the page-level detail
 * fixes so they cannot silently regress: no browser-chrome
 * confirm/prompt, no sub-48px primary targets, no raw grade codes or
 * ISO dates rendered to Arabic users, ConfirmDialog adopted for
 * destructive actions.
 */
import { describe, expect, it } from 'vitest'

const raw = import.meta.glob(['../pages/*.tsx', '../components/Retention.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const sources = new Map(
  Object.entries(raw).map(([path, text]) => [path.split('/').pop() ?? path, text]),
)
const pageFiles = [...sources.keys()]

describe('screens gap-audit sweep', () => {
  it('covers all pages', () => {
    expect(pageFiles.length).toBeGreaterThanOrEqual(23)
  })

  it('no page uses window.confirm / window.prompt', () => {
    for (const [file, src] of sources) {
      expect(src, file).not.toContain('window.confirm')
      expect(src, file).not.toContain('window.prompt')
    }
  })

  it('destructive flows use the shared ConfirmDialog', () => {
    for (const file of [
      'Lessons.tsx',
      'Homework.tsx',
      'Revision.tsx',
      'Organizations.tsx',
      'Students.tsx',
      'Exams.tsx',
      'Finance.tsx',
    ]) {
      expect(sources.get(file), file).toContain('ConfirmDialog')
    }
    // Groups deletes via GroupDeleteDialog (typed-name confirm),
    // which itself is built on the shared ConfirmDialog.
    expect(sources.get('Groups.tsx')).toContain('GroupDeleteDialog')
    expect(sources.get('Retention.tsx')).toContain('ConfirmDialog')
  })

  it('no sub-48px min-height targets remain in pages', () => {
    for (const [file, src] of sources) {
      expect(src, file).not.toContain('min-h-11')
      expect(src, file).not.toContain('min-h-10')
    }
  })

  it('grade codes are never rendered raw', () => {
    for (const [file, src] of sources) {
      expect(src, file).not.toMatch(/>\s*\{\w+\.grade_level\}\s*</)
      expect(src, file).not.toMatch(/>\s*\{g\}\s*</)
    }
  })

  it('raw ISO date fields are never rendered directly', () => {
    for (const [file, src] of sources) {
      expect(src, file).not.toMatch(/>\s*\{\w+\.(exam_date|due_date|session_date)\}\s*</)
      expect(src, file).not.toContain('toISOString().slice(0, 10)')
    }
  })

  it('the Main branch seed name is mapped to Arabic wherever shown', () => {
    for (const file of ['Students.tsx', 'Groups.tsx', 'Organizations.tsx']) {
      expect(sources.get(file), file).toContain("'Main branch'")
      expect(sources.get(file), file).toContain('t.mainBranch')
    }
  })

  it('audit action codes are mapped to Arabic labels in Reports', () => {
    const reports = sources.get('Reports.tsx') ?? ''
    expect(reports).toContain('AUDIT_ACTION_LABEL')
    expect(reports).not.toMatch(/>\s*\{row\.action\}\s*</)
  })
})
