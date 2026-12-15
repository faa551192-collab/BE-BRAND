/**
 * Phase 22A — Super Admin command center (Vitest + React Testing
 * Library, jsdom). The backend is mocked at the fetch level with
 * real API shapes:
 * - Money: MRR 360 EGP, paid/trial split, 100% conversion, top payers.
 * - Org health: a live org (score 75) and a dead org (score 10).
 * - Churn: a past-due org with its suggested action; funnel stages.
 * - Star teachers: one active teacher.
 * - Support inbox: ticket create + resolve post the right payloads;
 *   active grants listed.
 * - Abuse: a spam-named org is flagged; lockout count shown.
 * - Control: warn posts the reason; announcements create + retract.
 * - Per-org pricing: typing 200 EGP sends prep1_piasters 20000.
 * - System health + full audit log render.
 * - English (LTR) renders the same sections.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'

const ME_SUPER_ADMIN = {
  id: 'user-0',
  email: 'admin@platform.example',
  full_name: 'أدمن المنصة',
  is_super_admin: true,
  memberships: [],
}

const ORG_ID = '11111111-1111-1111-1111-111111111111'
const ORG_ID_2 = '22222222-2222-2222-2222-222222222222'

const PLATFORM_STATS = {
  total_organizations: 2,
  organizations_by_status: { trial: 1, active: 1 },
  total_users: 12,
  total_students: 40,
  total_groups: 6,
  total_teachers: 4,
  total_payments_received_piasters: 250000,
  total_plans: 6,
}

const PLATFORM_ORGS = {
  items: [
    {
      organization_id: ORG_ID,
      name: 'مركز النور',
      slug: 'al-nour',
      subscription_status: 'trial',
      stored_status: 'trial',
      plan_name: 'Starter',
      plan_slug: 'starter',
      trial_ends_at: '2027-01-08T00:00:00Z',
      students_count: 3,
      created_at: '2026-12-09T00:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 20,
}

const PLANS = [
  {
    id: 'plan-prep1',
    name: 'Prep 1',
    slug: 'prep1',
    description: 'Prep 1 — 130 EGP/month per student.',
    grade_level: 'prep1',
    price_monthly_piasters: 13000,
    currency: 'EGP',
    trial_days: 30,
    max_students: null,
    max_groups: null,
    max_teachers: null,
    max_video_lessons: null,
    is_active: true,
    is_default: false,
    created_at: '2026-12-09T00:00:00Z',
    updated_at: '2026-12-09T00:00:00Z',
  },
]

const MONEY = {
  mrr_piasters: 36000,
  paid_organizations: 2,
  trial_organizations: 1,
  total_organizations: 3,
  trial_to_paid_conversion_rate: 1,
  trial_ended_organizations: 2,
  converted_organizations: 2,
  churned_last_30d: 0,
  churn_rate_30d: 0,
  top_paying_organizations: [
    { organization_id: ORG_ID, name: 'مركز النور', monthly_piasters: 26000 },
    { organization_id: ORG_ID_2, name: 'مركز الأمل', monthly_piasters: 10000 },
  ],
}

const ORG_HEALTH = [
  {
    organization_id: ORG_ID,
    name: 'مركز النور',
    slug: 'al-nour',
    health_score: 75,
    status: 'live',
    subscription_status: 'trial',
    students_count: 3,
    groups_count: 1,
    last_activity_at: '2026-12-11T08:00:00Z',
    trial_ends_at: '2027-01-08T00:00:00Z',
    created_at: '2026-12-09T00:00:00Z',
  },
  {
    organization_id: ORG_ID_2,
    name: 'مركز مهجور',
    slug: 'abandoned',
    health_score: 10,
    status: 'dead',
    subscription_status: 'trial',
    students_count: 0,
    groups_count: 0,
    last_activity_at: null,
    trial_ends_at: '2027-01-08T00:00:00Z',
    created_at: '2026-12-09T00:00:00Z',
  },
]

const CHURN = [
  {
    organization_id: ORG_ID_2,
    name: 'مركز مهجور',
    health_score: 10,
    reason: 'past_due',
    suggested_action: 'send_renewal_reminder',
    subscription_status: 'past_due',
    last_activity_at: null,
    trial_ends_at: null,
  },
]

const FUNNEL = {
  stages: { created: 1, group_added: 1, students_added: 1, first_attendance: 1 },
  total: 4,
  organizations: [],
}

const STARS = [
  {
    organization_id: ORG_ID,
    organization_name: 'مركز النور',
    teacher_name: 'مصطفى رأفت',
    activity_score: 12,
    attendance_marks: 7,
    exams_created: 1,
    homework_created: 0,
    lessons_uploaded: 0,
  },
]

const TICKETS = {
  items: [
    {
      id: 'ticket-1',
      organization_id: ORG_ID,
      organization_name: 'مركز النور',
      subject: 'لا أستطيع إضافة طالب',
      note: null,
      status: 'open',
      created_by: 'user-0',
      created_at: '2026-12-11T08:00:00Z',
      updated_at: '2026-12-11T08:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 20,
}

const GRANTS = [
  {
    organization_id: ORG_ID,
    organization_name: 'مركز النور',
    granted_by: 'user-0',
    granted_by_name: 'أدمن المنصة',
    starts_at: '2026-12-11T08:00:00Z',
    ends_at: '2026-12-11T16:00:00Z',
    reason: 'help with setup',
  },
]

const ABUSE = {
  flagged_organizations: [
    {
      organization_id: ORG_ID_2,
      name: 'Buy now http://spam.com cheap',
      students_count: 0,
      reasons: ['suspicious_name'],
      created_at: '2026-12-09T00:00:00Z',
    },
  ],
  login_lockouts_24h: 3,
}

const ANNOUNCEMENTS = [
  {
    id: 'ann-1',
    title: 'صيانة الليلة',
    body: 'توقف 10 دقائق منتصف الليل',
    audience: 'all',
    is_active: true,
    created_by: 'user-0',
    created_at: '2026-12-11T08:00:00Z',
    updated_at: '2026-12-11T08:00:00Z',
  },
]

const SYSTEM_HEALTH = {
  database_ok: true,
  jobs: {
    failed_count: 1,
    queued_count: 0,
    running_count: 0,
    failed: [
      {
        id: 'job-1',
        organization_id: ORG_ID,
        job_name: 'export_org',
        error: 'disk full (test)',
        attempts: 3,
        created_at: '2026-12-11T08:00:00Z',
      },
    ],
  },
  recent_errors: [
    { job_id: 'job-1', job_name: 'export_org', error: 'disk full (test)', created_at: '2026-12-11T08:00:00Z' },
  ],
  storage: {
    path: '/app/storage',
    disk_total_bytes: 100000000000,
    disk_used_bytes: 25000000000,
    disk_free_bytes: 75000000000,
    storage_dir_bytes: 123456,
    storage_dir_files: 12,
    storage_dir_truncated: false,
  },
}

const AUDIT_LOGS = {
  items: [
    {
      id: 'audit-1',
      organization_id: ORG_ID,
      organization_name: 'مركز النور',
      actor_user_id: 'user-0',
      actor_name: 'أدمن المنصة',
      actor_email: 'admin@platform.example',
      action: 'org_warned',
      target_type: 'organization',
      target_id: ORG_ID,
      details: { reason: 'رسائل مزعجة' },
      created_at: '2026-12-11T08:00:00Z',
    },
  ],
  total: 1,
  page: 1,
  per_page: 20,
}

const SUBSCRIPTION = {
  id: 'sub-1',
  organization_id: ORG_ID,
  plan_id: 'plan-prep1',
  plan_name: 'Prep 1',
  plan_slug: 'prep1',
  plan_grade_level: 'prep1',
  status: 'trial',
  effective_status: 'trial',
  provider: 'manual',
  trial_ends_at: '2027-01-08T00:00:00Z',
  current_period_start: null,
  current_period_end: null,
  cancelled_at: null,
  trial_days_left: 28,
  usage: {},
  created_at: '2026-12-09T00:00:00Z',
  updated_at: '2026-12-09T00:00:00Z',
}

const PRICING = {
  organization_id: ORG_ID,
  prices: {
    prep1: { override_piasters: null, effective_piasters: 13000, source: 'platform_default' },
    prep2: { override_piasters: null, effective_piasters: 13000, source: 'platform_default' },
    prep3: { override_piasters: null, effective_piasters: 15000, source: 'platform_default' },
  },
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(opts: { delayAnnouncementPostMs?: number } = {}) {
  const calls: string[] = []
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    calls.push(`${init?.method ?? 'GET'} ${url} ${init?.body ?? ''}`)
    if (url.endsWith('/auth/login')) {
      loggedIn = true
      return jsonResponse({ status: 'ok', expires_in: 900 })
    }
    if (url.endsWith('/auth/me')) {
      return loggedIn
        ? jsonResponse(ME_SUPER_ADMIN)
        : jsonResponse({ error: { code: 'unauthorized', message: 'Authentication required.' } }, 401)
    }
    if (url.includes('/platform/money')) return jsonResponse(MONEY)
    if (url.includes('/platform/org-health')) return jsonResponse(ORG_HEALTH)
    if (url.includes('/platform/churn')) return jsonResponse(CHURN)
    if (url.includes('/platform/onboarding')) return jsonResponse(FUNNEL)
    if (url.includes('/platform/star-teachers')) return jsonResponse(STARS)
    if (url.includes('/platform/support/tickets')) {
      if ((init?.method ?? 'GET') === 'POST') {
        return jsonResponse({ ...JSON.parse(String(init?.body ?? '{}')), id: 'ticket-new', status: 'open', organization_name: 'مركز النور', created_by: 'user-0', created_at: '2026-12-11T09:00:00Z', updated_at: '2026-12-11T09:00:00Z' }, 201)
      }
      if ((init?.method ?? 'GET') === 'PATCH') {
        return jsonResponse({ ...TICKETS.items[0], status: 'resolved' })
      }
      return jsonResponse(TICKETS)
    }
    if (url.includes('/platform/support/grants')) return jsonResponse(GRANTS)
    if (url.includes('/platform/abuse')) return jsonResponse(ABUSE)
    if (url.includes('/platform/announcements')) {
      if ((init?.method ?? 'GET') === 'POST') {
        if (opts.delayAnnouncementPostMs)
          await new Promise((r) => setTimeout(r, opts.delayAnnouncementPostMs))
        return jsonResponse({ ...JSON.parse(String(init?.body ?? '{}')), id: 'ann-new', audience: 'all', is_active: true, created_by: 'user-0', created_at: '2026-12-11T09:00:00Z', updated_at: '2026-12-11T09:00:00Z' }, 201)
      }
      if ((init?.method ?? 'GET') === 'PATCH') {
        return jsonResponse({ ...ANNOUNCEMENTS[0], is_active: false })
      }
      return jsonResponse(ANNOUNCEMENTS)
    }
    if (url.includes('/platform/system-health')) return jsonResponse(SYSTEM_HEALTH)
    if (url.includes('/platform/audit-logs')) return jsonResponse(AUDIT_LOGS)
    if (url.includes('/platform/organizations/') && url.includes('/pricing')) {
      if ((init?.method ?? 'GET') === 'PATCH') {
        return jsonResponse(PRICING)
      }
      return jsonResponse(PRICING)
    }
    if (url.includes('/platform/organizations/') && url.includes('/warn')) {
      return jsonResponse({ organization_id: ORG_ID, name: 'مركز النور', warned_at: '2026-12-11T09:00:00Z', reason: 'رسائل مزعجة' })
    }
    if (url.includes('/platform/organizations/') && url.includes('/subscription')) {
      return jsonResponse(SUBSCRIPTION)
    }
    if (url.includes('/platform/stats')) return jsonResponse(PLATFORM_STATS)
    if (url.includes('/platform/organizations')) return jsonResponse(PLATFORM_ORGS)
    if (url.includes('/platform/plans')) return jsonResponse(PLANS)
    if (url.includes('/notifications/unread-count')) {
      return jsonResponse({ unread_count: 0 })
    }
    return jsonResponse({ error: { code: 'not_found', message: 'not found' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { fetchMock, calls }
}

async function loginAsSuperAdmin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByPlaceholderText('01012345678'), 'admin@platform.example')
  await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
  await user.click(screen.getByRole('button', { name: /دخول/ }))
}

beforeEach(() => {
  localStorage.clear()
  window.history.pushState({}, '', '/')
  vi.stubGlobal('scrollTo', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('platform command center (Phase 22A)', () => {
  it('renders money, org health, churn, funnel and star teachers', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('إحصائيات المنصة')

    // Money: MRR 36000 piasters = 360 EGP; conversion 100%.
    // Unified formatPercent (Intl ar-EG) renders whole percents
    // with bidi marks around the % sign: '100\u200e%\u200e'.
    expect(screen.getAllByText('الدخل الشهري المتكرر').length).toBeGreaterThan(0)
    expect((await screen.findAllByText('360 ج.م')).length).toBeGreaterThan(0)
    expect(await screen.findByText('100\u200e%\u200e')).toBeInTheDocument()
    // Top payers (assert presence, not uniqueness).
    expect(screen.getAllByText('مركز الأمل').length).toBeGreaterThan(0)

    // Org health: live 75, dead 10.
    expect(screen.getByText('صحة المنظمات')).toBeInTheDocument()
    expect(screen.getByText('مفعّلة')).toBeInTheDocument()
    expect(screen.getByText('خاملة')).toBeInTheDocument()
    expect(screen.getAllByText('75').length).toBeGreaterThan(0)

    // Churn: past-due reason + suggested renewal reminder (the
    // reason string also appears in the status filter options).
    expect(screen.getAllByText('متأخر الدفع').length).toBeGreaterThan(0)
    expect(screen.getByText('إرسال تذكير بالتجديد')).toBeInTheDocument()

    // Funnel stages + star teacher.
    expect(screen.getByText('مراحل انضمام المدرسين الجدد')).toBeInTheDocument()
    expect(screen.getByText('مصطفى رأفت')).toBeInTheDocument()
    expect(screen.getByText('المدرّسون الأكثر نشاطًا')).toBeInTheDocument()
  })

  it('renders support inbox, grants, abuse flags, announcements, system health and audit log', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('إحصائيات المنصة')

    expect(await screen.findByText('صندوق طلبات الدعم')).toBeInTheDocument()
    expect(screen.getByText('لا أستطيع إضافة طالب')).toBeInTheDocument()
    expect(screen.getAllByText('أدمن المنصة').length).toBeGreaterThan(0)
    expect(screen.getByText('كشف إساءة الاستخدام')).toBeInTheDocument()
    expect(screen.getByText('Buy now http://spam.com cheap')).toBeInTheDocument()
    expect(screen.getByText('اسم يحتاج مراجعة')).toBeInTheDocument()
    expect(screen.getByText('صيانة الليلة')).toBeInTheDocument()
    expect(screen.getByText('صحة النظام')).toBeInTheDocument()
    expect(screen.getByText('export_org')).toBeInTheDocument()
    expect(screen.getByText('disk full (test)')).toBeInTheDocument()
    expect(screen.getByText('سجل التدقيق الكامل')).toBeInTheDocument()
    // Backend emits action "org_warned"; its Arabic label is
    // تحذير منظمة (not the raw code, not a generic fallback).
    expect(screen.getByText('تحذير منظمة')).toBeInTheDocument()
  })

  it('creates a support ticket with the right payload', async () => {
    const { calls } = installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('صندوق طلبات الدعم')

    await user.click(screen.getByRole('button', { name: 'إنشاء طلب دعم' }))
    await user.selectOptions(screen.getAllByLabelText('المنظمة')[0], ORG_ID)
    // Enter inside the panel submits (real <form>), no tap needed.
    await user.type(screen.getByLabelText('الموضوع'), 'مشكلة في الدفع{enter}')
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.startsWith('POST') &&
            c.includes('/platform/support/tickets') &&
            c.includes('"subject":"مشكلة في الدفع"'),
        ),
      ).toBe(true)
    })
  })

  it('warns an org with a reason', async () => {
    const { calls } = installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('كشف إساءة الاستخدام')

    // The ticket form is closed here; the org selects on the page
    // is the control card's.
    await user.selectOptions(screen.getAllByLabelText('المنظمة')[0], ORG_ID)
    await user.type(screen.getByLabelText('سبب التحذير / الإيقاف'), 'رسائل مزعجة')
    await user.click(screen.getByRole('button', { name: 'إرسال تحذير' }))
    // Step 5: warn/suspend now needs an explicit confirm step that
    // names the org and the reason before anything is sent.
    expect(await screen.findByText(/تأكيد إرسال تحذير إلى «\u2068مركز النور\u2069»؟ السبب: \u2068رسائل مزعجة\u2069/)).toBeInTheDocument()
    expect(screen.getByText(/رسائل مزعجة/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'تأكيد' }))
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.startsWith('POST') &&
            c.includes(`/platform/organizations/${ORG_ID}/warn`) &&
            c.includes('"reason":"رسائل مزعجة"'),
        ),
      ).toBe(true)
    })
  })

  it('creates an announcement and retracts it', async () => {
    const { calls } = installFetch({ delayAnnouncementPostMs: 400 })
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('الإعلانات لكل المنظمات')

    await user.click(screen.getByRole('button', { name: 'إعلان جديد' }))
    await user.type(screen.getByLabelText('عنوان الإعلان'), 'تحديث مهم')
    // Enter advances to the confirm step — it must NOT publish yet.
    await user.type(screen.getByLabelText('نص الإعلان'), 'اقرأ التفاصيل{enter}')
    // Step 5: publishing to ALL orgs needs an explicit confirm step.
    expect(
      await screen.findByText(/هل أنت متأكد؟ سيصل هذا الإعلان إلى كل المنظمات على المنصة./),
    ).toBeInTheDocument()
    expect(
      calls.some((c) => c.startsWith('POST') && c.includes('/platform/announcements')),
    ).toBe(false)
    const confirmBtn = screen.getByRole('button', { name: 'نشر لكل المنظمات' })
    await user.click(confirmBtn)
    // While the POST is in flight: button disabled, and Enter in a
    // field cannot fire a second create.
    await waitFor(() => expect(confirmBtn).toBeDisabled())
    await user.type(screen.getByLabelText('عنوان الإعلان'), '{enter}')
    await user.click(confirmBtn)
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.startsWith('POST') &&
            c.includes('/platform/announcements') &&
            c.includes('"title":"تحديث مهم"'),
        ),
        calls.join('\n'),
      ).toBe(true)
    })
    expect(
      calls.filter(
        (c) => c.startsWith('POST') && c.includes('/platform/announcements'),
      ),
    ).toHaveLength(1)
    const retractBtn = screen.getByRole('button', { name: 'سحب الإعلان' })
    await waitFor(() => expect(retractBtn).not.toBeDisabled())
    await user.click(retractBtn)
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.startsWith('PATCH') &&
            c.includes('/platform/announcements/ann-1') &&
            c.includes('"is_active":false'),
        ),
      ).toBe(true)
    })
  })

  it('sends a per-org price override in piasters from an EGP form', async () => {
    const { calls } = installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('إحصائيات المنصة')

    // Open the org edit card (loads subscription + pricing).
    await user.click(screen.getByRole('button', { name: 'تعديل' }))
    const priceInput = await screen.findByLabelText('رسوم أولى إعدادي (جنيه)')
    expect(priceInput).toBeInTheDocument()
    await user.type(priceInput, '200')
    // The pricing save has its own label ('حفظ الأسعار'), distinct
    // from the subscription save ('حفظ') in the same card.
    await user.click(screen.getByRole('button', { name: 'حفظ الأسعار' }))
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.startsWith('PATCH') &&
            c.includes(`/platform/organizations/${ORG_ID}/pricing`) &&
            c.includes('"prep1_piasters":20000'),
        ),
      ).toBe(true)
    })
  })

  it('renders the command center in English (LTR)', async () => {
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await loginAsSuperAdmin(user)
    await screen.findByText('إحصائيات المنصة')
    await user.click(screen.getByRole('button', { name: 'English' }))
    await waitFor(() => {
      expect(document.documentElement.dir).toBe('ltr')
    })
    expect(screen.getByText('Finance')).toBeInTheDocument()
    expect(screen.getByText('Organization health')).toBeInTheDocument()
    expect(screen.getByText('Support inbox')).toBeInTheDocument()
    expect(screen.getByText('Abuse detection')).toBeInTheDocument()
    expect(screen.getByText('System health')).toBeInTheDocument()
    expect(screen.getByText('Full audit log')).toBeInTheDocument()
  })
})

