import { describe, expect, it } from 'vitest'
import { render, renderHook, screen } from '@testing-library/react'
// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { safeQrSvg } from '../lib/qrSvg'
import { canAccessPath } from '../lib/auth'
import { feeStatusLabel, roleLabel } from '../lib/i18n'
import { STRING_TABLES } from '../lib/i18n-tables'
import { Pagination, useClientPage } from '../components/ui'
import { LanguageProvider } from '../lib/i18n'
import type { Me } from '../lib/types'

describe('QR SVG guard (dangerouslySetInnerHTML sinks)', () => {
  it('keeps a segno-shaped svg', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h10v10z"/></svg>'
    expect(safeQrSvg(svg)).toBe(svg)
  })
  it('drops script / handler / link payloads whole', () => {
    expect(safeQrSvg('<svg><script>alert(1)</script></svg>')).toBe('')
    expect(safeQrSvg('<svg onload="alert(1)"><path d="M0 0"/></svg>')).toBe('')
    expect(safeQrSvg('<svg><a href="javascript:alert(1)"><path d="M0 0"/></a></svg>')).toBe('')
    expect(safeQrSvg('<svg><foreignObject><body/></foreignObject></svg>')).toBe('')
    expect(safeQrSvg('not svg')).toBe('')
    expect(safeQrSvg(null)).toBe('')
  })
})

describe('client pagination (bare-array lists render 20/page)', () => {
  it('slices and clamps', () => {
    const items = Array.from({ length: 45 }, (_, i) => i)
    const { result, rerender } = renderHook(
      ({ list }: { list: number[] }) => useClientPage(list),
      { initialProps: { list: items } },
    )
    expect(result.current.pageItems).toHaveLength(20)
    expect(result.current.total).toBe(45)
    rerender({ list: items.slice(0, 5) })
    expect(result.current.pageItems).toHaveLength(5)
  })
  it('Pagination shows page x of y with 48px buttons', () => {
    render(
      <LanguageProvider>
        <Pagination page={2} perPage={20} total={45} onPage={() => {}} />
      </LanguageProvider>,
    )
    expect(screen.getByText(/2/)).toBeTruthy()
    for (const b of screen.getAllByRole('button')) {
      expect(b.className).toContain('min-h-12')
    }
  })
})

describe('role route parity', () => {
  const me = (role: string) =>
    ({
      is_super_admin: false,
      memberships: [{ organization_id: 'o1', role }],
    }) as unknown as Me
  it('assistant may restore /finance (status-only), teacher may not', () => {
    expect(canAccessPath(me('ASSISTANT'), '/finance')).toBe(true)
    expect(canAccessPath(me('TEACHER'), '/finance')).toBe(false)
    expect(canAccessPath(me('ASSISTANT'), '/subscription')).toBe(false)
    expect(canAccessPath(me('STUDENT'), '/students')).toBe(false)
    expect(canAccessPath(me('PARENT'), '/homework')).toBe(true)
  })
})

describe('raw codes never render', () => {
  it('unknown enums fall back to —, known ones localize', () => {
    expect(roleLabel(STRING_TABLES.ar, 'SOME_NEW_ROLE')).toBe('—')
    expect(feeStatusLabel(STRING_TABLES.ar, 'weird_status')).toBe('—')
    expect(roleLabel(STRING_TABLES.en, 'TEACHER')).toBe(STRING_TABLES.en.roleTeacher)
  })
  it('audit placeholder is copy, not a machine code', () => {
    const reports = readFileSync('src/pages/Reports.tsx', 'utf-8')
    expect(reports).not.toContain('placeholder="fees.created"')
    expect(reports).not.toContain('?? row.action')
  })
})

describe('contrast + focus tokens', () => {
  const css = readFileSync('src/index.css', 'utf-8')
  it('whatsapp/faint/danger-soft-text meet AA on their surfaces', () => {
    expect(css).toContain('--whatsapp: #0f7a3d')
    expect(css).toContain('--danger-soft-text: #fda4af')
    expect(css).not.toContain('--faint: #6f6790')
  })
  it('dialog close is 48px and tabs keep focus outline', () => {
    const dialog = readFileSync('src/components/ui/dialog.tsx', 'utf-8')
    expect(dialog).toContain('h-12 w-12')
    expect(dialog).not.toContain('focus:outline-none')
    const tabs = readFileSync('src/components/ui/tabs.tsx', 'utf-8')
    expect(tabs).not.toContain('focus-visible:outline-none')
  })
  it('no nested <a><Button> interactives remain', () => {
    for (const f of [
      'src/pages/StudentHome.tsx',
      'src/components/StudentFileDialog.tsx',
      'src/components/StudentReportPrintDialog.tsx',
      'src/components/ReceiptDialog.tsx',
    ]) {
      const src = readFileSync(f, 'utf-8')
      expect(src, f).not.toMatch(/<a [^>]*>\s*<Button/)
    }
  })
})
