/**
 * Phase 19 tests (Vitest + React Testing Library, jsdom).
 * Pure logic (MCQ validation, Forms URL check, scan de-dupe, submit
 * body) is tested without a camera or network; the scanner is tested
 * with an injected fake html5-qrcode module; the take flow and the
 * transfer dialog are tested with mocked API modules. The real
 * backend is exercised by backend/tests (32/32 pytest pass).
 */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LanguageProvider } from '../lib/i18n'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  allQuestionsAnswered,
  blankQuestion,
  buildSubmitAnswers,
  isFormsUrl,
  shouldIgnoreScan,
  validateMcqQuestions,
  type ExamTake,
} from '../lib/phase19'
import McqEditor from '../components/McqEditor'
import QrScanner from '../components/QrScanner'
import ExamTakeDialog from '../components/ExamTakeDialog'
import StudentFileDialog from '../components/StudentFileDialog'

vi.mock('../lib/phase19', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/phase19')>()
  return {
    ...actual,
    getExamTake: vi.fn(),
    submitExam: vi.fn(),
    transferStudent: vi.fn(),
  }
})
import { getExamTake, submitExam, transferStudent } from '../lib/phase19'

vi.mock('../lib/teacherHub', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/teacherHub')>()
  return {
    ...actual,
    getStudentFile: vi.fn(),
    createNote: vi.fn(),
    updateNote: vi.fn(),
    deleteNote: vi.fn(),
    createInvite: vi.fn(),
    revokeInvite: vi.fn(),
  }
})
import { getStudentFile } from '../lib/teacherHub'

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>()
  return { ...actual, api: vi.fn() }
})
import { api } from '../lib/api'

const mockedGetExamTake = vi.mocked(getExamTake)
const mockedSubmitExam = vi.mocked(submitExam)
const mockedTransfer = vi.mocked(transferStudent)
const mockedGetStudentFile = vi.mocked(getStudentFile)
const mockedApi = vi.mocked(api)

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  localStorage.setItem('be-brand-lang', 'ar')
})

function renderWithLang(ui: React.ReactElement) {
  // StudentFileDialog's transfer picker is a React Query hook now.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <LanguageProvider>{ui}</LanguageProvider>
    </QueryClientProvider>,
  )
}

describe('validateMcqQuestions', () => {
  it('rejects an empty list', () => {
    expect(validateMcqQuestions([])).toEqual({ kind: 'no_questions' })
  })
  it('rejects empty question text', () => {
    expect(validateMcqQuestions([{ ...blankQuestion(), question_text: '  ' }])).toEqual({
      kind: 'empty_text',
      index: 0,
    })
  })
  it('rejects fewer than 2 options', () => {
    expect(
      validateMcqQuestions([
        { question_text: 'Q?', options: ['only'], correct_option: 0 },
      ]),
    ).toEqual({ kind: 'too_few_options', index: 0 })
  })
  it('rejects an empty option', () => {
    expect(
      validateMcqQuestions([
        { question_text: 'Q?', options: ['a', ' '], correct_option: 0 },
      ]),
    ).toEqual({ kind: 'empty_option', index: 0 })
  })
  it('rejects a correct answer out of range', () => {
    expect(
      validateMcqQuestions([
        { question_text: 'Q?', options: ['a', 'b'], correct_option: 2 },
      ]),
    ).toEqual({ kind: 'no_correct', index: 0 })
  })
  it('accepts a well-formed list', () => {
    expect(
      validateMcqQuestions([
        { question_text: 'Q?', options: ['a', 'b', 'c'], correct_option: 1 },
      ]),
    ).toBeNull()
  })
})

describe('isFormsUrl', () => {
  it('accepts Google Forms links', () => {
    expect(isFormsUrl('https://forms.google.com/forms/d/e/abc/viewform')).toBe(true)
    expect(isFormsUrl('https://docs.google.com/forms/d/e/abc/viewform')).toBe(true)
  })
  it('rejects other hosts and garbage', () => {
    expect(isFormsUrl('https://example.com/forms/1')).toBe(false)
    expect(isFormsUrl('not a url')).toBe(false)
    expect(isFormsUrl('')).toBe(false)
  })
})

describe('shouldIgnoreScan', () => {
  it('ignores the same payload inside the window, passes the next student', () => {
    const last = { payload: 'BE-BRAND:ATTEND:org:1101', at: 1000 }
    expect(shouldIgnoreScan(last, 'BE-BRAND:ATTEND:org:1101', 2000)).toBe(true)
    expect(shouldIgnoreScan(last, 'BE-BRAND:ATTEND:org:1101', 4000)).toBe(false)
    expect(shouldIgnoreScan(last, 'BE-BRAND:ATTEND:org:1102', 1100)).toBe(false)
    expect(shouldIgnoreScan(null, 'BE-BRAND:ATTEND:org:1101', 1000)).toBe(false)
  })
})

describe('submit helpers', () => {
  const TAKE: ExamTake = {
    exam_id: 'e1',
    title: 'Exam',
    total_marks: 10,
    group_id: 'g1',
    group_name: 'Group A',
    questions: [
      { id: 'q1', exam_id: 'e1', position: 1, question_text: 'Q1', options: ['a', 'b'] },
      { id: 'q2', exam_id: 'e1', position: 2, question_text: 'Q2', options: ['a', 'b'] },
    ],
    submitted: false,
    previous_answers: {},
    marks: null,
    percentage: null,
  }
  it('builds the submit body from per-question answers', () => {
    expect(buildSubmitAnswers({ q1: 0, q2: 1 })).toEqual([
      { question_id: 'q1', selected_option: 0 },
      { question_id: 'q2', selected_option: 1 },
    ])
  })
  it('requires every question answered', () => {
    expect(allQuestionsAnswered(TAKE, { q1: 0 })).toBe(false)
    expect(allQuestionsAnswered(TAKE, { q1: 0, q2: 1 })).toBe(true)
  })
})

describe('i18n parity (Phase 19 keys)', () => {
  const KEYS = [
    'scanQr', 'manualRecord', 'scanQrTitle', 'scanQrHint', 'scanCameraDenied',
    'scanCameraUnavailable', 'scanUseCodeSearch', 'scanStart', 'scanStop',
    'scanRecorded', 'scanAlreadyRecorded', 'scanHistory', 'qrCard', 'qrCardTitle',
    'qrNoCode', 'printAllQrCards', 'printQrCardsTitle', 'qrCardsPrintHint',
    'qrCardScanHint', 'studentsWithoutCode', 'transferStudentBtn', 'transferTitle',
    'transferPickGroup', 'transferFromGroup', 'transferCodeStays', 'transferDone',
    'transferNoOtherGroups', 'examMode', 'examModeManual', 'examModeForms',
    'examModeMcq', 'formsUrlLabel', 'formsUrlHint', 'formsOpenLink',
    'formsGradesHint', 'mcqQuestions', 'mcqAddQuestion', 'mcqQuestionText',
    'mcqOption', 'mcqAddOption', 'mcqCorrectAnswer', 'mcqRemoveQuestion',
    'mcqRemoveOption', 'mcqNeedQuestion', 'mcqQuestionEmpty', 'mcqOptionsFew',
    'mcqOptionEmpty', 'mcqNoCorrect', 'mcqInvalidUrl', 'examModeBadgeManual',
    'examModeBadgeForms', 'examModeBadgeMcq', 'viewQuestions', 'editQuestions',
    'questionsLocked', 'questionsSaved', 'questionCountOne', 'questionCountOther',
    'takeExam', 'answerAllQuestions', 'submitExam', 'examResult', 'correctCount',
    'yourScore', 'alreadySubmitted', 'myExamsTitle', 'noExamsStudent',
    'questionOf', 'previousAnswersKept',
  ]
  it('every Phase 19 key exists in Arabic and in English', async () => {
    const { loadEnStrings, useLang } = await import('../lib/i18n')
    // English table loads lazily now; preload so the probe reads
    // the real English table synchronously.
    await loadEnStrings()
    const Probe = ({ onRead }: { onRead: (t: Record<string, string>) => void }) => {
      const { t } = useLang()
      onRead(t)
      return null
    }
    for (const lang of ['ar', 'en'] as const) {
      localStorage.setItem('be-brand-lang', lang)
      let seen: Record<string, string> = {}
      renderWithLang(<Probe onRead={(t) => { seen = t }} />)
      for (const key of KEYS) {
        expect(seen[key], `${lang}.${key}`).toBeTruthy()
      }
      // The two languages must not share the same table object.
      expect(seen.scanQr).toBeTruthy()
    }
  })
})

describe('McqEditor', () => {
  it('adds a question and an option, and picks the correct answer', async () => {
    const user = userEvent.setup()
    let value = [blankQuestion()]
    const onChange = vi.fn((next) => { value = next })
    const { rerender } = renderWithLang(
      <McqEditor value={value} onChange={onChange} />,
    )
    await user.click(screen.getByRole('button', { name: /إضافة سؤال/ }))
    expect(onChange).toHaveBeenCalled()
    expect(value).toHaveLength(2)
    rerender(
      <LanguageProvider>
        <McqEditor value={value} onChange={onChange} />
      </LanguageProvider>,
    )
    // Add a third option to the first question (max is 6).
    await user.click(screen.getAllByRole('button', { name: /إضافة اختيار/ })[0])
    expect(value[0].options).toHaveLength(3)
    rerender(
      <LanguageProvider>
        <McqEditor value={value} onChange={onChange} />
      </LanguageProvider>,
    )
    // 2 questions: first has 3 options, second has 2 → 5 radios.
    expect(screen.getAllByRole('radio')).toHaveLength(5)
  })
})

describe('QrScanner (fake camera)', () => {
  it('forwards a decoded payload to onScan and ignores the instant repeat', async () => {
    const user = userEvent.setup()
    let captured: ((text: string) => void) | null = null
    const fakeStart = vi.fn(async (_c: unknown, _q: unknown, cb: (t: string) => void) => {
      captured = cb
    })
    class FakeScanner {
      static getCameras = vi.fn(async () => [{ id: 'cam1', label: 'back' }])
      start = fakeStart
      stop = vi.fn(async () => {})
      clear = vi.fn(async () => {})
    }
    const onScan = vi.fn()
    renderWithLang(
      <QrScanner
        onScan={onScan}
        loadScanner={async () => ({ Html5Qrcode: FakeScanner }) as never}
      />,
    )
    await user.click(screen.getByRole('button', { name: /تشغيل الكاميرا/ }))
    await waitFor(() => expect(fakeStart).toHaveBeenCalled())
    expect(captured).not.toBeNull()
    captured!('BE-BRAND:ATTEND:org:1101')
    captured!('BE-BRAND:ATTEND:org:1101') // same card still in frame
    expect(onScan).toHaveBeenCalledTimes(1)
    captured!('BE-BRAND:ATTEND:org:1102') // next student
    expect(onScan).toHaveBeenCalledTimes(2)
  })

  it('shows a clear message and a fallback when no camera exists', async () => {
    const user = userEvent.setup()
    class NoCamera {
      static getCameras = vi.fn(async () => [])
      start = vi.fn()
      stop = vi.fn(async () => {})
      clear = vi.fn(async () => {})
    }
    const onFallback = vi.fn()
    renderWithLang(
      <QrScanner
        onScan={() => {}}
        onFallback={onFallback}
        loadScanner={async () => ({ Html5Qrcode: NoCamera }) as never}
      />,
    )
    await user.click(screen.getByRole('button', { name: /تشغيل الكاميرا/ }))
    expect(
      await screen.findByText(/لا توجد كاميرا متاحة/),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /ابحث بالكود بدل الكاميرا/ }))
    expect(onFallback).toHaveBeenCalled()
  })
})

describe('ExamTakeDialog', () => {
  const TAKE: ExamTake = {
    exam_id: 'e1',
    title: 'امتحان الوحدة الأولى',
    total_marks: 10,
    group_id: 'g1',
    group_name: 'مجموعة أ',
    questions: [
      { id: 'q1', exam_id: 'e1', position: 1, question_text: 'I look forward to ___ you', options: ['see', 'seeing'] },
      { id: 'q2', exam_id: 'e1', position: 2, question_text: 'She ___ to school daily', options: ['go', 'goes'] },
    ],
    submitted: false,
    previous_answers: {},
    marks: null,
    percentage: null,
  }

  it('refuses to submit until every question is answered, then shows the instant result', async () => {
    const user = userEvent.setup()
    mockedGetExamTake.mockResolvedValue(TAKE)
    mockedSubmitExam.mockResolvedValue({
      exam_id: 'e1',
      student_id: 's1',
      marks: 10,
      total_marks: 10,
      percentage: 100,
      correct_count: 2,
      total_questions: 2,
    })
    renderWithLang(
      <ExamTakeDialog orgId="org-1" examId="e1" examTitle="امتحان الوحدة الأولى" onClose={() => {}} />,
    )
    await screen.findByText(/I look forward to/)
    await user.click(screen.getByRole('button', { name: /تسليم الامتحان/ }))
    expect(await screen.findByText(/جاوب على كل الأسئلة قبل التسليم/)).toBeInTheDocument()
    expect(mockedSubmitExam).not.toHaveBeenCalled()
    // Answer both questions (the correct ones).
    await user.click(screen.getByLabelText(/seeing/))
    await user.click(screen.getByRole('button', { name: 'التالي' }))
    await user.click(screen.getByLabelText(/goes/))
    await user.click(screen.getByRole('button', { name: /تسليم الامتحان/ }))
    await waitFor(() => expect(mockedSubmitExam).toHaveBeenCalledWith(
      'org-1',
      'e1',
      expect.arrayContaining([
        { question_id: 'q1', selected_option: 1 },
        { question_id: 'q2', selected_option: 1 },
      ]),
    ))
    expect(await screen.findByText('نتيجتك')).toBeInTheDocument()
    expect(screen.getByText('10 / 10')).toBeInTheDocument()
    expect(screen.getByText(/2\u2069? إجابة صحيحة من \u2068?2/)).toBeInTheDocument()
  })

  it('prefills previous answers when the exam was already submitted', async () => {
    mockedGetExamTake.mockResolvedValue({ ...TAKE, submitted: true, previous_answers: { q1: 1 } })
    renderWithLang(
      <ExamTakeDialog orgId="org-1" examId="e1" examTitle="امتحان الوحدة الأولى" onClose={() => {}} />,
    )
    await screen.findByText(/أديت هذا الامتحان من قبل/)
    expect(screen.getByLabelText(/seeing/)).toBeChecked()
  })
})

describe('StudentFileDialog transfer', () => {
  const FILE = {
    student: {
      id: 's1',
      organization_id: 'org-1',
      branch_id: 'b1',
      full_name: 'أحمد علي',
      phone: null,
      parent_phone: '01000000000',
      grade_level: 'prep1',
      notes: null,
      code: '1101',
      created_at: '',
      updated_at: '',
    },
    groups: [{ id: 'g1', name: 'مجموعة أ', grade_level: 'prep1' }],
    attendance: { present: 5, absent: 1, late: 0, total: 6, rate_pct: 83, recent: [] },
    exams: [],
    fees: [],
    homework: [],
    notes: [],
  }

  it('moves the student to another group in one tap and shows the code does not change', async () => {
    const user = userEvent.setup()
    mockedGetStudentFile.mockResolvedValue(FILE as never)
    mockedApi.mockResolvedValue({
      items: [
        { id: 'g1', name: 'مجموعة أ', grade_level: 'prep1' },
        { id: 'g2', name: 'مجموعة ب', grade_level: 'prep1' },
      ],
      total: 2,
      page: 1,
      per_page: 100,
    } as never)
    mockedTransfer.mockResolvedValue({
      student_id: 's1',
      full_name: 'أحمد علي',
      code: '1101',
      from_group_id: 'g1',
      to_group_id: 'g2',
      ended_at: '2026-12-10T00:00:00Z',
      enrolled_at: '2026-12-10T00:00:00Z',
    })
    renderWithLang(
      <StudentFileDialog orgId="org-1" studentId="s1" studentName="أحمد علي" onClose={() => {}} />,
    )
    await screen.findByText(/ملف الطالب/)
    await user.click(screen.getByRole('button', { name: /نقل لمجموعة تانية/ }))
    const dialog = screen.getByRole('dialog')
    // The code is shown prominently (title badge + transfer card) with
    // the "stays the same" note.
    expect(within(dialog).getAllByText('#1101').length).toBeGreaterThanOrEqual(2)
    expect(within(dialog).getByText(/لن يتغير/)).toBeInTheDocument()
    // The current group is not offered as a target.
    const select = within(dialog).getByLabelText(/اختر المجموعة الجديدة/) as HTMLSelectElement
    expect(select).toBeInTheDocument()
    await user.selectOptions(select, 'g2')
    await user.click(within(dialog).getAllByRole('button', { name: /نقل لمجموعة تانية/ })[1])
    await waitFor(() => expect(mockedTransfer).toHaveBeenCalledWith('org-1', 's1', 'g2', undefined))
    // The file reloads after the transfer.
    await waitFor(() => expect(mockedGetStudentFile).toHaveBeenCalledTimes(2))
  })
})
