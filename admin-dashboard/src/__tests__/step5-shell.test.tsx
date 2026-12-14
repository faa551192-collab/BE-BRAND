/**
 * Step 5 (frontend shell/leaks): landing route by role, the stale
 * device-route regression (parent landed on the owner's
 * /subscription permission error), i18n mapping helpers, and the
 * login error translation + show-password toggle.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import { canAccessPath, landingPathFor } from '../lib/auth'
import {
  apiErrorLabel,
  displayTextLabel,
  feeStatusLabel,
  gradeLabel,
  paymentMethodLabel,
  planNameLabel,
  roleLabel,
  subscriptionStatusLabel,
} from '../lib/i18n'
import { STRING_TABLES } from '../lib/i18n-tables'
import type { Me } from '../lib/types'

const ORG_ID = '11111111-1111-1111-1111-111111111111'

function me(role: string | null, isSuperAdmin = false): Me {
  return {
    id: 'user-x',
    email: 'x@example.com',
    full_name: 'مستخدم',
    is_super_admin: isSuperAdmin,
    memberships: role
      ? [{ organization_id: ORG_ID, role: role as Me['memberships'][number]['role'] }]
      : [],
  }
}

describe('landing route by role (step 5)', () => {
  it('parent/student never restore staff routes', () => {
    expect(landingPathFor(me('PARENT'), '/subscription')).toBe('/')
    expect(landingPathFor(me('PARENT'), '/students')).toBe('/')
    expect(landingPathFor(me('STUDENT'), '/finance')).toBe('/')
    expect(landingPathFor(me('PARENT'), '/reports')).toBe('/reports')
    expect(landingPathFor(me('STUDENT'), '/calendar')).toBe('/calendar')
  })

  it('super admin with no org only opens the platform', () => {
    const sys = me(null, true)
    expect(canAccessPath(sys, '/platform')).toBe(true)
    expect(canAccessPath(sys, '/students')).toBe(false)
    expect(canAccessPath(sys, '/revision')).toBe(false)
    expect(landingPathFor(sys, '/students')).toBe('/')
  })

  it('owner/teacher restore their own routes; teacher cannot open subscription', () => {
    expect(landingPathFor(me('ORGANIZATION_OWNER'), '/subscription')).toBe(
      '/subscription',
    )
    expect(landingPathFor(me('TEACHER'), '/students')).toBe('/students')
    expect(landingPathFor(me('TEACHER'), '/subscription')).toBe('/')
    expect(landingPathFor(me('TEACHER'), '/platform')).toBe('/')
  })
})

describe('i18n mapping helpers (step 5)', () => {
  const t = STRING_TABLES.ar

  it('maps raw backend values to Arabic labels', () => {
    expect(roleLabel(t, 'STUDENT')).toBe('طالب')
    expect(roleLabel(t, 'PARENT')).toBe('ولي أمر')
    expect(roleLabel(t, null, true)).toBe('مدير المنصة')
    expect(gradeLabel(t, 'prep3')).toBe('تالتة إعدادي')
    expect(feeStatusLabel(t, 'partial')).toBe('مدفوع جزئيًا')
    expect(subscriptionStatusLabel(t, 'trial')).toBe('تجريبي')
    expect(planNameLabel(t, 'starter')).toBe('باقة البداية')
    expect(paymentMethodLabel(t, 'manual')).toBe('دفع يدوي')
    expect(paymentMethodLabel(t, 'cash')).toBe('نقدي')
    expect(displayTextLabel(t, 'quiz1')).toBe('اختبار قصير \u20681\u2069')
    expect(displayTextLabel(t, 'Demo Lesson')).toBe('درس تجريبي')
    expect(displayTextLabel(t, 'Revision month fee')).toBe('رسوم شهر المراجعة')
  })

  it('translates English backend errors, never leaks them raw in Arabic', () => {
    expect(apiErrorLabel(t, 'Invalid email or password.')).toBe(
      'رقم التليفون أو كلمة المرور غير صحيحين. تأكد وحاول مرة أخرى.',
    )
    expect(
      apiErrorLabel(t, 'This student has no code yet. Assign a code first.'),
    ).toBe('لا يوجد كود لهذا الطالب بعد. أضف له كودًا أولًا.')
    // Unmapped English detail must not reach the Arabic UI raw.
    expect(apiErrorLabel(t, 'Some other server detail')).toBe(
      'حصل خطأ غير متوقع. حاول مرة أخرى.',
    )
    expect(apiErrorLabel(t, 'Organization not found.')).toBe(
      'العنصر المطلوب مش موجود. حدّث الصفحة وحاول مرة أخرى.',
    )
    // Arabic backend messages pass through unchanged.
    expect(apiErrorLabel(t, 'تم تأكيد دفع فودافون كاش')).toBe(
      'تم تأكيد دفع فودافون كاش',
    )
  })
})

const ME_PARENT = {
  id: 'user-parent',
  email: 'parent@example.com',
  full_name: 'ولي أمر أحمد',
  is_super_admin: false,
  memberships: [{ organization_id: ORG_ID, role: 'PARENT' }],
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function installFetch(opts: { loginOk?: boolean } = {}) {
  let loggedIn = false
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/auth/login')) {
      if (opts.loginOk === false) {
        return json(
          { error: { code: 'unauthorized', message: 'Invalid email or password.' } },
          401,
        )
      }
      loggedIn = true
      return json({ status: 'ok', expires_in: 900 })
    }
    if (url.includes('/auth/csrf')) return json({ csrf_token: 'tok' })
    if (url.includes('/auth/refresh')) {
      return json({ error: { code: 'unauthorized', message: 'no' } }, 401)
    }
    if (url.includes('/auth/me')) {
      return loggedIn
        ? json(ME_PARENT)
        : json({ error: { code: 'unauthorized', message: 'no' } }, 401)
    }
    if (url.includes('/me/children')) return json([])
    if (url.includes('/notifications/unread-count')) return json({ unread_count: 0 })
    if (url.includes(`/organizations/${ORG_ID}`)) {
      return json({
        id: ORG_ID,
        name: 'مركز النور',
        slug: 'al-nour',
        phone: '01155795190',
        address: null,
        subscription_status: 'active',
        settings: {},
      })
    }
    return json({ error: { code: 'not_found', message: 'nf' } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('parent landing regression (step 5)', () => {
  beforeEach(() => {
    localStorage.clear()
    window.history.pushState({}, '', '/login')
  })

  it('ignores another user\u2019s last route and lands on أولادي home', async () => {
    // The owner used this device last and left /subscription behind.
    localStorage.setItem('be-brand-last-route:last-user', 'user-owner')
    localStorage.setItem('be-brand-last-route:user-owner', '/subscription')
    installFetch()
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByLabelText(/رقم التليفون/), '01012345678')
    await user.type(screen.getByLabelText('كلمة المرور'), 'secret123')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    // Parent home (empty-children state), never a permission error.
    expect(
      await screen.findByText(
        'لا يوجد أولاد مرتبطون بحسابك بعد. اطلب من المدرس ربط حسابك بملف ابنك أو ابنتك، وستظهر متابعته هنا.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/permission/i)).toBeNull()
    expect(window.location.pathname).toBe('/')
    // Shell leaks gone: Arabic role label, no raw enum/org id,
    // parent subtitle instead of «لوحة تحكم الأدمن».
    const nav = screen.getByRole('navigation', { name: 'القائمة الرئيسية' })
    expect(within(nav).getByText('أولادي')).toBeInTheDocument()
    expect(within(nav).getByText('حسابي')).toBeInTheDocument()
    expect(screen.getByText('ولي أمر')).toBeInTheDocument()
    expect(screen.queryByText('PARENT')).toBeNull()
    // Identity-leak fix (Dec 14): the shell subtitle names the
    // parent's OWN org (مركز النور in this fixture), never Be Brand.
    expect(
      screen.getByText(/تابع تقدم أولادك في.*مركز النور/),
    ).toBeInTheDocument()
    expect(screen.queryByText(/تابع تقدم أولادك في Be Brand/)).toBeNull()
    expect(screen.queryByText('لوحة تحكم الإدارة')).toBeNull()
  })

  it('login error is Arabic and password can be shown', async () => {
    installFetch({ loginOk: false })
    const user = userEvent.setup()
    render(<App />)
    await user.type(await screen.findByLabelText(/رقم التليفون/), '01012345678')
    const password = screen.getByLabelText('كلمة المرور')
    await user.type(password, 'wrong-pass')
    expect(password).toHaveAttribute('type', 'password')
    await user.click(screen.getByRole('button', { name: 'إظهار كلمة المرور' }))
    expect(password).toHaveAttribute('type', 'text')
    await user.click(screen.getByRole('button', { name: /دخول/ }))
    expect(
      await screen.findByText(
        'رقم التليفون أو كلمة المرور غير صحيحين. تأكد وحاول مرة أخرى.',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Invalid email or password/)).toBeNull()
    // Forgot-password: real WhatsApp-OTP recovery panel (phone ->
    // code -> new password), not the old "not available yet" note.
    await user.click(screen.getByRole('button', { name: 'نسيت كلمة المرور؟' }))
    expect(
      await screen.findByRole('button', {
        name: 'ابعت كود التحقق على واتساب',
      }),
    ).toBeInTheDocument()
  })
})
