// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { DataTable } from '../components/DataTable'
import { HomeSkeleton, Input, Select, Textarea } from '../components/ui'
import { LanguageProvider } from '../lib/i18n'
import NotFound from '../pages/NotFound'

/**
 * Phase D design (designer review P0/P1): readability tokens,
 * 16px fields, 48px exam points, brand 404, shared DataTable,
 * one-primary/numbers-once home hierarchy, home skeletons,
 * dialog primitive, duplicate CSS layers removed.
 */
const css = readFileSync('src/index.css', 'utf8')
const read = (f: string) => readFileSync(f, 'utf8')

describe('Phase D — readability', () => {
  it('border-strong token exists in light, dark and student scope', () => {
    expect(css).toContain('--border-strong: #a3804f;')
    expect(css).toContain('--border-strong: #a79cd0;')
    expect(css).toContain('--color-border-strong: var(--border-strong);')
  })

  it('fields use the strong border and a real 16px font (no iOS zoom)', () => {
    render(
      <LanguageProvider>
        <Input aria-label="a" />
        <Select aria-label="b">
          <option value="1">1</option>
        </Select>
        <Textarea aria-label="c" />
      </LanguageProvider>,
    )
    for (const label of ['a', 'b', 'c']) {
      const el = screen.getByLabelText(label)
      expect(el.className).toContain('border-border-strong')
      expect(el.className).toContain('text-[16px]')
    }
    // Unlayered CSS floor: a caller text-sm cannot reintroduce zoom.
    expect(css).toMatch(/\.ui-input \{\s*font-size: 16px;/)
  })

  it('exam navigation points are 48px with a non-colour unanswered mark', () => {
    const src = read('src/components/ExamTakeDialog.tsx')
    expect(src).toContain('h-12 w-12')
    expect(src).not.toContain('h-9 w-9')
    expect(src).toContain('t.questionUnanswered')
    expect(src).toContain('border-border-strong')
  })
})

describe('Phase D — brand 404', () => {
  it('renders the brand message with one way back home', () => {
    render(
      <MemoryRouter initialEntries={['/no-such-page']}>
        <LanguageProvider>
          <NotFound />
        </LanguageProvider>
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: /شكلك توهت يا بطل/ })).toBeInTheDocument()
    const back = screen.getByRole('link', { name: /ارجع لصفحتي/ })
    expect(back).toHaveAttribute('href', '/')
  })

  it('the catch-all route renders NotFound, not a silent redirect', () => {
    const app = read('src/App.tsx')
    expect(app).toContain('<Route path="*" element={<NotFound />} />')
  })
})

describe('Phase D — DataTable', () => {
  it('renders a labelled scroll region with sticky column + shadow hooks', () => {
    const { container } = render(
      <DataTable label="الطلاب" stickyColumn={2}>
        <thead>
          <tr>
            <th scope="col">اختيار</th>
            <th scope="col">الاسم</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
            <td>أحمد</td>
          </tr>
        </tbody>
      </DataTable>,
    )
    expect(screen.getByRole('region', { name: 'الطلاب' })).toBeInTheDocument()
    const shell = container.querySelector('.bb-datatable')
    expect(shell?.className).toContain('bb-datatable-sticky-2')
    expect(shell).toHaveAttribute('data-can-scroll-start')
    expect(shell).toHaveAttribute('data-can-scroll-end')
    expect(container.querySelectorAll('.bb-datatable-shadow')).toHaveLength(2)
  })

  it('sticky header/column and scroll shadows are in the CSS layer', () => {
    expect(css).toContain('.bb-datatable thead th')
    expect(css).toContain('position: sticky')
    expect(css).toContain('.bb-datatable-sticky-1')
    expect(css).toContain('.bb-datatable-sticky-2')
    expect(css).toContain('data-can-scroll-end="true"')
    expect(css).toContain('border-bottom: 1px solid var(--border-strong)')
  })

  it('Students and all five Finance tables adopted the shell', () => {
    const students = read('src/pages/Students.tsx')
    expect(students.match(/<DataTable/g)).toHaveLength(1)
    expect(students).toContain('stickyColumn={2}')
    expect(students).not.toContain('<table')
    const finance = read('src/pages/Finance.tsx')
    expect(finance.match(/<DataTable/g)).toHaveLength(5)
    expect(finance).not.toContain('<table')
    expect(finance).not.toContain('overflow-x-auto')
  })

  it('remaining hand tables migrated: 20/20 outside Dashboard/TeacherHome/print', () => {
    // Denominator: 22 hand tables found Dec 14 — 20 migrated here,
    // TeacherHome (1) excluded while its merge runs, PrintSheetDialog
    // (1) stays a print sheet (sticky/shadow shell would break print).
    const migrated: Record<string, number> = {
      'src/pages/Attendance.tsx': 2,
      'src/pages/Exams.tsx': 3,
      'src/pages/Groups.tsx': 1,
      'src/pages/Lessons.tsx': 1,
      'src/pages/Organizations.tsx': 1,
      'src/pages/Platform.tsx': 10,
      'src/pages/Reports.tsx': 1,
      'src/pages/SmartTools.tsx': 1,
    }
    let total = 0
    for (const [file, count] of Object.entries(migrated)) {
      const src = read(file)
      expect(src.match(/<DataTable/g), file).toHaveLength(count)
      expect(src, file).not.toContain('<table')
      expect(src, file).not.toContain('overflow-x-auto')
      total += count
    }
    expect(total).toBe(20)
    const print = read('src/components/PrintSheetDialog.tsx')
    expect(print).toContain('print-sheet')
    expect(print).toContain('<table className="w-full border-collapse text-sm">')
    expect(print).not.toContain('<DataTable')
  })

  it('migration preserved widths/caps and keeps Pagination outside the table', () => {
    const platform = read('src/pages/Platform.tsx')
    // Top-paying had no min-width (2 cols): forcing 40rem would add
    // sideways scroll on a 360px phone, so '' is preserved on purpose.
    expect(platform).toContain('label={t.topPayingOrganizations} minWidthClassName=""')
    expect(platform).toContain('label={t.failedJobs} minWidthClassName="min-w-[480px]" className="mt-4"')
    // Pagination used to sit inside the overflow wrapper; inside
    // <DataTable> it would land inside <table> (invalid), so it must
    // follow the closing tag.
    for (const label of ['t.churnPrediction', 't.supportInbox', 't.auditLogFull']) {
      const after = platform.slice(platform.indexOf(`label={${label}}`))
      expect(after.indexOf('</DataTable>')).toBeLessThan(after.indexOf('<Pagination'))
    }
    const exams = read('src/pages/Exams.tsx')
    // Recorded results live in a Dialog: no second vertical cap.
    expect(exams).toContain('label={t.recordedResults} minWidthClassName="min-w-[36rem]" maxHeightClassName=""')
    const smart = read('src/pages/SmartTools.tsx')
    expect(smart).toContain('maxHeightClassName="max-h-64" className="mt-2 rounded-xl border border-border"')
  })
})

describe('Phase D — home hierarchy + skeletons', () => {
  it('HomeSkeleton is a hero-shaped status placeholder', () => {
    render(
      <LanguageProvider>
        <HomeSkeleton />
      </LanguageProvider>,
    )
    expect(screen.getByTestId('home-skeleton')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getAllByTestId('skeleton').length).toBeGreaterThanOrEqual(6)
  })

  it('student/parent homes load with the skeleton, not a full spinner', () => {
    for (const f of ['src/pages/StudentHome.tsx', 'src/pages/ParentHome.tsx']) {
      const src = read(f)
      expect(src).toContain('if (loading) return <HomeSkeleton />')
      expect(src).not.toContain('<Spinner />')
    }
  })

  it('student overview: one hero primary, streak + average shown once', () => {
    const src = read('src/pages/StudentHome.tsx')
    // Calendar is hero primary only when there is no lesson; the
    // next-session card below owns it otherwise.
    expect(src).toContain('lessons.length === 0 && (')
    // Streak sentence no longer duplicates the flame-card number.
    expect(src).not.toContain("t[streak === 1 ? 'streakDaysOne'")
    // Average chips removed; the ring carries the number.
    expect(src).not.toContain('{t.averageLabel}')
  })

  it('parent overview: pay is a primary action on the card face', () => {
    const src = read('src/pages/ParentHome.tsx')
    expect(src).toContain('firstUnpaidFee')
    expect(src).toContain('{t.payNow}')
    expect(src.indexOf('{t.payNow}')).toBeLessThan(src.indexOf('{open && ('))
  })
})

describe('Phase D — dialog primitive + CSS duplicates', () => {
  it('dialog uses dvh only, Arabic leading, and exports a footer', () => {
    const src = read('src/components/ui/dialog.tsx')
    expect(src).toContain('max-h-[calc(100dvh-3rem)]')
    expect(src).not.toContain('85vh')
    expect(src).toContain('leading-7')
    expect(src).not.toContain('leading-none')
    expect(src).toContain('DialogFooter')
  })

  it('page-enter and the overridden rhythm rules have one definition', () => {
    expect(css.match(/@keyframes page-enter/g)).toHaveLength(1)
    expect(css.match(/\.page-enter\{animation/g)).toHaveLength(1)
    // The dead 1.5rem/2rem rhythm copies are gone; the density
    // layer values that actually won remain.
    expect(css).not.toContain('margin-block-start: 1.5rem')
    expect(css).toContain('margin-block-start:1.1rem')
  })
})
