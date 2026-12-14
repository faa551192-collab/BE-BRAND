/**
 * Owner bug Dec 11 ~23:01 EET: «إضافة امتحان يدوي» — tapping add /
 * save did not let him create an exam for students. Regression tests
 * for the create flow end to end (manual + forms + mcq):
 * - the form opens, explains what "manual" means, and a manual exam
 *   can be created start-to-finish with visible success feedback;
 * - a TEACHER is never defaulted into the organization-wide ("general")
 *   exam the backend rejects with 403 for teachers — only their own
 *   groups are offered and one is preselected;
 * - validation / API errors appear INSIDE the form next to Save
 *   (not only in a banner above the form, off-screen on a phone after
 *   scrolling to Save), and native `required` bubbles never silently
 *   swallow the submit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClientProvider } from '@tanstack/react-query'
import { LanguageProvider } from '../lib/i18n'
import { queryClient } from '../lib/queryClient'
import Exams from '../pages/Exams'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

const auth = vi.hoisted(() => ({
  role: 'ORGANIZATION_OWNER' as string,
  assistantJob: null as string | null,
}))
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))

vi.mock('sonner', () => ({ toast: toastMock }))
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    org: {
      organizationId: ORG_ID,
      role: auth.role,
      membership: { organization_id: ORG_ID, role: auth.role },
    },
    user: { id: 'user-2', email: 'teacher@example.com', full_name: 'مستر' },
    role: auth.role,
    assistantJob: auth.assistantJob,
    canManageOrg: auth.role === 'ORGANIZATION_OWNER' || auth.role === 'ADMIN',
    canManageStudents:
      auth.role === 'ORGANIZATION_OWNER' ||
      auth.role === 'ADMIN' ||
      auth.role === 'TEACHER',
  }),
}))

const GROUPS = [
  {
    id: 'g1', organization_id: ORG_ID, branch_id: 'b1',
    teacher_user_id: 'user-2', name: 'مجموعة أ', grade_level: 'prep1',
    schedule_note: null, student_count: 2,
    created_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-08T10:00:00Z',
  },
  {
    id: 'g2', organization_id: ORG_ID, branch_id: 'b1',
    teacher_user_id: 'someone-else', name: 'مجموعة ب', grade_level: 'prep2',
    schedule_note: null, student_count: 3,
    created_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-08T10:00:00Z',
  },
]

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(opts: { failCreate?: boolean } = {}) {
  const posts: Array<Record<string, unknown>> = []
  const exams: Array<Record<string, unknown>> = []
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (url.includes('/auth/csrf')) return json({ csrf_token: 'tok' })
    if (url.includes('/groups')) {
      return json({ items: GROUPS, total: 2, page: 1, per_page: 100 })
    }
    if (url.includes('/exams') && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      posts.push(body)
      if (opts.failCreate) {
        return json(
          { error: { code: 'forbidden', message: 'لا تملك صلاحية إنشاء هذا الامتحان' } },
          403,
        )
      }
      const exam = {
        id: `e${exams.length + 1}`, organization_id: ORG_ID,
        group_id: body.group_id, group_name: body.group_id ? 'مجموعة أ' : null,
        title: body.title, total_marks: body.total_marks,
        exam_date: body.exam_date, mode: body.mode,
        forms_url: body.forms_url, question_count: 0, kind: body.kind,
        created_at: '2026-12-11T21:00:00Z', updated_at: '2026-12-11T21:00:00Z',
      }
      exams.unshift(exam)
      return json(exam, 201)
    }
    if (url.includes('/exams')) {
      return json({ items: exams, total: exams.length, page: 1, per_page: 20 })
    }
    return json({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { posts }
}

function renderPage() {
  return render(
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <Exams />
      </LanguageProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  localStorage.clear()
  auth.role = 'ORGANIZATION_OWNER'
  auth.assistantJob = null
  toastMock.success.mockClear()
  toastMock.error.mockClear()
})
afterEach(() => vi.unstubAllGlobals())

describe('manual exam creation (owner bug Dec 11)', () => {
  it('owner creates a manual exam start-to-finish and sees it + success feedback', async () => {
    const { posts } = installFetch()
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /إضافة امتحان/ }))
    // The manual mode explains itself: grades are entered by the
    // teacher, students do not take it inside the app.
    expect(await screen.findByText(/ولا يؤديه الطلاب داخل التطبيق/)).toBeInTheDocument()

    await user.type(screen.getByLabelText('عنوان الامتحان'), 'امتحان الوحدة الأولى')
    await user.click(screen.getByRole('button', { name: /حفظ الامتحان/ }))

    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({
      title: 'امتحان الوحدة الأولى', mode: 'manual', total_marks: 10,
    })
    expect(await screen.findByText('امتحان الوحدة الأولى')).toBeInTheDocument()
    expect(toastMock.success).toHaveBeenCalled()
  })

  it('teacher is not defaulted into the forbidden general exam: own group preselected', async () => {
    auth.role = 'TEACHER'
    const { posts } = installFetch()
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /إضافة امتحان/ }))
    await screen.findByText(/ولا يؤديه الطلاب داخل التطبيق/)
    // No "general exam" trap and no other teacher's group in the
    // create form (the list filter above may still show all groups).
    const form = screen
      .getByRole('button', { name: /حفظ الامتحان/ })
      .closest('form') as HTMLElement
    expect(within(form).queryByRole('option', { name: /امتحان عام/ })).not.toBeInTheDocument()
    expect(within(form).queryByRole('option', { name: /مجموعة ب/ })).not.toBeInTheDocument()
    expect(within(form).getByRole('option', { name: /مجموعة أ/ })).toBeInTheDocument()

    await user.type(screen.getByLabelText('عنوان الامتحان'), 'امتحان مجموعة أ')
    await user.click(screen.getByRole('button', { name: /حفظ الامتحان/ }))

    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({ mode: 'manual', group_id: 'g1' })
  })

  it('saving with an empty title shows the error inside the form, next to Save', async () => {
    const { posts } = installFetch()
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /إضافة امتحان/ }))
    const save = await screen.findByRole('button', { name: /حفظ الامتحان/ })
    await user.click(save)

    const form = save.closest('form') as HTMLElement
    expect(await within(form).findByRole('alert')).toHaveTextContent(/عنوان/)
    expect(posts).toHaveLength(0)
  })

  it('an API failure is shown inside the form (not swallowed / off-screen)', async () => {
    installFetch({ failCreate: true })
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /إضافة امتحان/ }))
    await user.type(
      await screen.findByLabelText('عنوان الامتحان'), 'امتحان سيفشل',
    )
    const save = screen.getByRole('button', { name: /حفظ الامتحان/ })
    await user.click(save)

    const form = save.closest('form') as HTMLElement
    expect(await within(form).findByRole('alert')).toHaveTextContent(/صلاحية/)
    // Form stays open so he can fix and retry.
    expect(screen.getByLabelText('عنوان الامتحان')).toHaveValue('امتحان سيفشل')
  })

  it('forms mode still creates, and a bad link errors inside the form', async () => {
    const { posts } = installFetch()
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /إضافة امتحان/ }))
    await user.type(
      await screen.findByLabelText('عنوان الامتحان'), 'امتحان فورمز',
    )
    await user.selectOptions(screen.getByLabelText(/كيف سيؤدي الطلاب الامتحان؟/), 'forms')
    const save = screen.getByRole('button', { name: /حفظ الامتحان/ })
    await user.click(save)
    const form = save.closest('form') as HTMLElement
    expect(await within(form).findByRole('alert')).toHaveTextContent(/Google Forms/)
    expect(posts).toHaveLength(0)

    await user.type(
      screen.getByLabelText('رابط Google Forms'),
      'https://forms.gle/abc123',
    )
    await user.click(save)
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({
      mode: 'forms', forms_url: 'https://forms.gle/abc123',
    })
  })

  it('mcq mode still creates with a question students can take', async () => {
    const { posts } = installFetch()
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: /إضافة امتحان/ }))
    await user.type(
      await screen.findByLabelText('عنوان الامتحان'), 'امتحان اختيار',
    )
    await user.selectOptions(screen.getByLabelText(/كيف سيؤدي الطلاب الامتحان؟/), 'mcq')
    expect(await screen.findByText(/يخوضه الطلاب داخل التطبيق/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('نص السؤال'), 'I ___ to school')
    const options = screen.getAllByPlaceholderText(/^الخيار \u2068\d+\u2069$/)
    await user.type(options[0], 'go')
    await user.type(options[1], 'goes')
    await user.click(screen.getByRole('button', { name: /حفظ الامتحان/ }))

    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].mode).toBe('mcq')
    expect(posts[0].questions).toHaveLength(1)
  })
})

describe('create-form UX traps (live evaluation Dec 11)', () => {
  it('the two selects no longer share the «نوع الامتحان» label, and the date is preset to today', async () => {
    const { posts } = installFetch()
    const user = userEvent.setup()
    renderPage()
    await user.click(await screen.findByRole('button', { name: /إضافة امتحان/ }))

    expect(screen.getByLabelText(/كيف سيؤدي الطلاب الامتحان؟/)).toBeInTheDocument()
    expect(screen.getByLabelText('ده امتحان ولا مراجعة؟')).toBeInTheDocument()
    expect(screen.queryByLabelText('نوع الامتحان')).not.toBeInTheDocument()

    const date = screen.getByLabelText(/تاريخ الامتحان/) as HTMLInputElement
    expect(date.value).toBe(new Date().toISOString().slice(0, 10))
    expect(screen.getByText(/ولن يمنع ذلك الحفظ/)).toBeInTheDocument()

    await user.type(screen.getByLabelText('عنوان الامتحان'), 'امتحان بتاريخ')
    await user.click(screen.getByRole('button', { name: /حفظ الامتحان/ }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].exam_date).toBe(date.value)
  })
})
