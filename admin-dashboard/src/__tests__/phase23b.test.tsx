/**
 * Phase 23B tests (§23 items 5-9, Worker B):
 * - CSV/vCard contact parsers (the honest fallback where the
 *   Contact Picker API is unavailable) + picker availability check.
 * - Cheating flags panel: flags render as review-only, with the
 *   no-auto-punish wording.
 * - i18n: Phase 23B keys exist in Arabic (default) — the page
 *   renders Arabic strings, not raw keys.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { LanguageProvider } from '../lib/i18n'
import { queryClient } from '../lib/queryClient'
import CheatingFlagsPanel from '../components/CheatingFlagsPanel'
import {
  contactPickerAvailable,
  parseContactsFile,
  parseCsvContacts,
  parseVCardContacts,
} from '../lib/phase23b'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('contacts parsers (§23.5 fallback)', () => {
  it('parses CSV with English headers', () => {
    const rows = parseCsvContacts(
      'full_name,phone,parent_phone,code\nMona Adel,01099998888,01011112222,1201\nSara,01033334444,,',
    )
    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      full_name: 'Mona Adel',
      phone: '01099998888',
      parent_phone: '01011112222',
      code: '1201',
    })
  })

  it('parses CSV with Arabic headers and quoted commas', () => {
    const rows = parseCsvContacts('الاسم,التليفون\n"أحمد, علي",01055556666')
    expect(rows).toEqual([
      { full_name: 'أحمد, علي', phone: '01055556666' },
    ])
  })

  it('parses headerless CSV as name, phone, parent, code', () => {
    const rows = parseCsvContacts('Omar,01077778888,01099990000,1300')
    expect(rows[0]).toMatchObject({ full_name: 'Omar', code: '1300' })
  })

  it('parses vCard exports (FN + TEL params, two numbers)', () => {
    const vcf = [
      'BEGIN:VCARD',
      'VERSION:3.0',
      'FN:Mona Adel',
      'TEL;TYPE=CELL:01099998888',
      'TEL;TYPE=HOME:01011112222',
      'END:VCARD',
      'BEGIN:VCARD',
      'FN:Sara Mohamed',
      'TEL:01033334444',
      'END:VCARD',
    ].join('\r\n')
    const rows = parseVCardContacts(vcf)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toEqual({
      full_name: 'Mona Adel',
      phone: '01099998888',
      parent_phone: '01011112222',
    })
    expect(parseContactsFile('contacts.vcf', vcf)).toHaveLength(2)
    expect(parseContactsFile('contacts.csv', 'A,01000000000')).toHaveLength(1)
  })

  it('contact picker is honestly unavailable in jsdom', () => {
    expect(contactPickerAvailable()).toBe(false)
  })
})

describe('cheating flags panel (§23.7)', () => {
  it('renders flags as review-only with no-auto-punish wording', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            exam_id: 'e1',
            exam_title: 'Quiz',
            question_count: 6,
            thresholds: {
              fast_seconds_per_question: 3,
              min_questions: 5,
              same_device_min_students: 2,
            },
            flagged: [
              {
                student_id: 's1',
                student_name: 'Ahmed Ali',
                flags: [
                  { type: 'fast_answers', duration_seconds: 9 },
                  { type: 'identical_answers', peer_names: ['Sara Mohamed'] },
                  { type: 'same_device', peer_names: ['Sara Mohamed'] },
                ],
              },
            ],
            action: 'flag_only_never_auto_punish',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )
    render(
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>
          <CheatingFlagsPanel orgId="org-1" examId="e1" />
        </LanguageProvider>
      </QueryClientProvider>,
    )
    // Arabic UI, honest hint visible before any check.
    expect(screen.getByText(/إشارات تحتاج مراجعة/)).toBeInTheDocument()
    expect(screen.getByText(/تنبيهات للمراجعة فقط — لن تتغير الدرجات ولن يُفرض أي عقاب تلقائيًا./)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /مراجعة الإشارات/ }))
    expect(await screen.findByText('Ahmed Ali')).toBeInTheDocument()
    expect(screen.getByText(/تمت الإجابة بسرعة غير معتادة \(\u20689\u2069 ثانية\)/)).toBeInTheDocument()
    expect(screen.getByText(/إجابات متطابقة مع: \u2068Sara Mohamed\u2069/)).toBeInTheDocument()
    expect(screen.getByText(/نفس الجهاز مع: \u2068Sara Mohamed\u2069/)).toBeInTheDocument()
  })
})
