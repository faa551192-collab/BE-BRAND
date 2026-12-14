/**
 * Frontend internals wave (FRONTEND_PLAN I1–I4 slices):
 * formatting layer, typed i18n parity, grep-gates (no raw enums /
 * window.confirm / className concat / manual piasters in
 * components+lib), UploadField details, ConfirmDialog, Field,
 * Badge/StatusBadge/EnumLabel, invite registration states,
 * change-password form, React Query resource hooks, and the XHR
 * upload-progress helper.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LanguageProvider } from '../lib/i18n'
import { STRING_TABLES } from '../lib/i18n-tables'
import {
  egpToPiasters,
  formatFileSize,
  formatMoney,
  formatPercent,
  piastersToEgp,
} from '../lib/format'
import { uploadWithProgress } from '../lib/api'
import { useExams, useFees, useGroups } from '../lib/queries'
import { UploadField } from '../components/UploadField'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { ChangePasswordForm } from '../components/ChangePasswordForm'
import {
  Badge,
  Button,
  EnumLabel,
  Field,
  Input,
  Money,
  PercentText,
  StatusBadge,
} from '../components/ui'
import InviteRegister, {
  normalizeEgyptianPhone,
} from '../pages/InviteRegister'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function wrap(ui: React.ReactNode) {
  return render(<LanguageProvider>{ui}</LanguageProvider>)
}

// --- formatting layer -------------------------------------------------------

describe('formatting layer (I2)', () => {
  it('converts piasters<->EGP in one place, rounding to integer piasters', () => {
    expect(piastersToEgp(15000)).toBe(150)
    expect(egpToPiasters(150)).toBe(15000)
    expect(egpToPiasters(150.555)).toBe(15056)
    expect(formatMoney(15000, 'ar')).toContain('150')
    expect(formatMoney(15000, 'ar')).toContain('ج.م')
  })

  it('formats percent and file size (no hand-glued % / 1024 loops)', () => {
    expect(formatPercent(0.9, 'en')).toBe('90%')
    expect(formatPercent(null)).toBe('—')
    expect(formatFileSize(512, 'en')).toBe('512 B')
    expect(formatFileSize(1536, 'en')).toBe('1.5 KB')
    expect(formatFileSize(5 * 1024 * 1024, 'en')).toBe('5 MB')
  })

  it('Money/PercentText render bidi-isolated', () => {
    const { container } = wrap(
      <>
        <Money piasters={20000} />
        <PercentText rate={0.75} />
      </>,
    )
    const bdis = container.querySelectorAll('bdi')
    expect(bdis).toHaveLength(2)
    expect(bdis[0].textContent).toContain('200')
  })
})

// --- i18n parity --------------------------------------------------------------

describe('i18n typed keys + parity', () => {
  it('ar and en tables have identical, non-empty keys', () => {
    const ar = Object.keys(STRING_TABLES.ar).sort()
    const en = Object.keys(STRING_TABLES.en).sort()
    expect(en).toEqual(ar)
    for (const key of ar) {
      expect(STRING_TABLES.ar[key as keyof typeof STRING_TABLES.ar]).toBeTruthy()
      expect(STRING_TABLES.en[key as keyof typeof STRING_TABLES.en]).toBeTruthy()
    }
  })

  it('previously-missing keys now exist (saving/examSubmitted/noFeesStudent)', () => {
    expect(STRING_TABLES.ar.saving).toContain('الحفظ')
    expect(STRING_TABLES.ar.examSubmitted).toBeTruthy()
    expect(STRING_TABLES.ar.noFeesStudent).toBeTruthy()
  })
})

// --- grep gates ---------------------------------------------------------------

describe('grep gates (components + lib)', () => {
  // Raw sources via Vite glob (same pattern as rtl-h2 guard).
  const sources = import.meta.glob(
    [
      '../components/*.tsx',
      '../components/ui/*.tsx',
      '../lib/*.ts',
      '../lib/*.tsx',
    ],
    { query: '?raw', import: 'default', eager: true },
  ) as Record<string, string>
  const files = Object.entries(sources).map(([path, text]) => ({
    path: path.replace('../', 'src/'),
    text,
  }))

  it('no window.confirm in components (ConfirmDialog instead)', () => {
    const offenders = files
      .filter((f) => f.path.startsWith('src/components'))
      .filter((f) => /window\.confirm\s*\(/.test(f.text))
      .map((f) => f.path)
    expect(offenders).toEqual([])
  })

  it('no className string-concat in components (cn everywhere)', () => {
    const offenders = files
      .filter((f) => f.path.startsWith('src/components'))
      .filter((f) => /className=\{`/.test(f.text))
      .map((f) => f.path)
    expect(offenders).toEqual([])
  })

  it('no raw grade_level rendering in components/lib (EnumLabel/gradeLabel)', () => {
    const offenders = files
      .filter(
        (f) =>
          // Raw rendering only: passing the value to EnumLabel
          // (value={...}) is the sanctioned path.
          /(?<!value=)\{\s*[\w.]+\.grade_level\s*\}/.test(f.text) ||
          /\$\{[\w.]+\.grade_level\}/.test(f.text),
      )
      .map((f) => f.path)
    expect(offenders).toEqual([])
  })

  it('no manual piasters /100 or *100 outside format.ts', () => {
    const offenders = files
      .filter((f) => !f.path.endsWith('lib/format.ts'))
      .filter((f) =>
        /(piasters|price|amount|fee|balance)[^\n]*(\/\s*100|\*\s*100)\b/i.test(
          f.text,
        ),
      )
      .map((f) => f.path)
    expect(offenders).toEqual([])
  })
})

// --- primitives -----------------------------------------------------------------

describe('primitives (I1)', () => {
  it('Button cva variants + caller className replaces via cn', () => {
    wrap(
      <Button variant="danger" className="bg-success">
        حذف
      </Button>,
    )
    const btn = screen.getByRole('button', { name: 'حذف' })
    expect(btn.className).toContain('min-h-12')
    expect(btn.className).toContain('bg-success')
    expect(btn.className).not.toContain('bg-danger ')
  })

  it('Badge/StatusBadge/EnumLabel never leak raw enums', () => {
    wrap(
      <>
        <EnumLabel kind="grade" value="prep3" />
        <StatusBadge kind="feeStatus" value="partial" />
        <StatusBadge kind="attendance" value="absent" />
        <Badge tone="success">تمام</Badge>
      </>,
    )
    expect(screen.getByText('تالتة إعدادي')).toBeTruthy()
    expect(screen.getByText('مدفوع جزئيًا').className).toContain('bg-warning-soft')
    expect(screen.getByText('غائب').className).toContain('bg-danger-soft')
    expect(screen.queryByText('prep3')).toBeNull()
  })

  it('Field wires required/hint/error to the control', () => {
    wrap(
      <Field label="الاسم" required error="اكتب الاسم">
        <Input />
      </Field>,
    )
    const input = screen.getByLabelText(/الاسم/)
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(input.getAttribute('aria-required')).toBe('true')
    expect(screen.getByRole('alert').textContent).toContain('اكتب الاسم')
    expect(screen.getByText(/مطلوب/)).toBeTruthy()
  })

  it('ConfirmDialog confirms and cancels with Arabic labels', async () => {
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()
    wrap(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="تحذف الملاحظة؟"
        confirmLabel="حذف"
        destructive
        onConfirm={onConfirm}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'حذف' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'إلغاء' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

// --- UploadField ------------------------------------------------------------------

describe('UploadField', () => {
  it('shows thumbnail, type, size, progress %, then done', async () => {
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:preview'),
      revokeObjectURL: vi.fn(),
    })
    let report: ((pct: number) => void) | null = null
    let finish: (() => void) | null = null
    const onUpload = vi.fn(
      (_file: File, onProgress: (pct: number) => void) =>
        new Promise<void>((resolve) => {
          report = onProgress
          finish = resolve
        }),
    )
    const { container } = wrap(
      <UploadField label="ارفع اللوجو" accept="image/*" onUpload={onUpload} />,
    )
    const input = container.querySelector('input[type="file"]')!
    const file = new File(['x'.repeat(2048)], 'logo.png', {
      type: 'image/png',
    })
    fireEvent.change(input, { target: { files: [file] } })

    expect(await screen.findByText('logo.png')).toBeTruthy()
    expect(screen.getByText(/PNG/)).toBeTruthy()
    expect(screen.getByText(/2 KB/)).toBeTruthy()
    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      'blob:preview',
    )
    report!(40)
    await vi.waitFor(()=>expect(container.textContent?.replace(/[\u2068\u2069]/g,'')).toContain('40%'))
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe(
      '40',
    )
    finish!()
    expect(await screen.findByText('تم الرفع')).toBeTruthy()
  })

  it('failure keeps the file and retry succeeds in place', async () => {
    const onUpload = vi
      .fn()
      .mockRejectedValueOnce(new Error('النت قطع'))
      .mockResolvedValueOnce(undefined)
    const { container } = wrap(
      <UploadField label="ارفع" accept="image/*" onUpload={onUpload} />,
    )
    const input = container.querySelector('input[type="file"]')!
    fireEvent.change(input, {
      target: {
        files: [new File(['x'], 'photo.jpg', { type: 'image/jpeg' })],
      },
    })
    expect(await screen.findByText(/لم يكتمل الرفع\. حاول مرة أخرى\./)).toBeTruthy()
    expect(screen.getByText('photo.jpg')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: /حاول تاني/ }))
    expect(await screen.findByText('تم الرفع')).toBeTruthy()
    expect(onUpload).toHaveBeenCalledTimes(2)
    expect(onUpload.mock.calls[1][0].name).toBe('photo.jpg')
  })

  it('refuses oversize / wrong type in Arabic before uploading', async () => {
    const onUpload = vi.fn(async () => {})
    const { container } = wrap(
      <UploadField
        label="ارفع"
        accept="image/*"
        maxBytes={1024}
        multiple
        onUpload={onUpload}
      />,
    )
    const input = container.querySelector('input[type="file"]')!
    fireEvent.change(input, {
      target: {
        files: [
          new File(['x'.repeat(4096)], 'big.png', { type: 'image/png' }),
          new File(['x'], 'doc.pdf', { type: 'application/pdf' }),
        ],
      },
    })
    expect(await screen.findByText(/الملف أكبر من الحد المسموح \(\u20681 KB\u2069\)\. اختر ملفًا أصغر\./)).toBeTruthy()
    expect(screen.getByText(/نوع هذا الملف غير مدعوم هنا\. جرّب صيغة أخرى\./)).toBeTruthy()
    expect(onUpload).not.toHaveBeenCalled()
  })

  it('drag-over changes border/glow/label', () => {
    wrap(<UploadField label="ارفع اللوجو" onUpload={vi.fn(async () => {})} />)
    const zone = screen.getByRole('button', { name: 'ارفع اللوجو' })
    fireEvent.dragEnter(zone)
    expect(zone.className).toContain('border-accent')
    expect(screen.getByText(/اترك الملف هنا لبدء الرفع/)).toBeTruthy()
    fireEvent.dragLeave(zone)
    expect(screen.queryByText(/اترك الملف هنا لبدء الرفع/)).toBeNull()
  })
})

// --- uploadWithProgress (XHR) ------------------------------------------------------

describe('uploadWithProgress', () => {
  it('reports progress and resolves the JSON body', async () => {
    class FakeXHR {
      upload: { onprogress: ((e: unknown) => void) | null } = {
        onprogress: null,
      }
      status = 201
      responseText = JSON.stringify({ logo_url: '/x.png' })
      withCredentials = false
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      headers: Record<string, string> = {}
      open() {}
      setRequestHeader(name: string, value: string) {
        this.headers[name] = value
      }
      send() {
        this.upload.onprogress?.({ lengthComputable: true, loaded: 50, total: 200 })
        this.upload.onprogress?.({ lengthComputable: true, loaded: 200, total: 200 })
        this.onload?.()
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ csrf_token: 'tok' }), { status: 200 }),
      ),
    )
    const seen: number[] = []
    const form = new FormData()
    form.append('file', new File(['x'], 'a.png'))
    const res = await uploadWithProgress<{ logo_url: string }>(
      '/organizations/o1/logo',
      form,
      { onProgress: (pct) => seen.push(pct) },
    )
    expect(seen).toEqual([25, 100])
    expect(res.logo_url).toBe('/x.png')
  })
})

// --- invite registration -------------------------------------------------------------

function mockInviteFetch(handler: (url: string, init?: RequestInit) => Response) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/auth/csrf')) {
      return new Response(JSON.stringify({ csrf_token: 'tok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    return handler(url, init)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderInvite() {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={['/invite/tok123']}>
        <Routes>
          <Route path="/invite/:token" element={<InviteRegister />} />
        </Routes>
      </MemoryRouter>
    </LanguageProvider>,
  )
}

const INVITE = {
  organization_name: 'Be Brand',
  group_name: 'مجموعة السبت',
  grade_level: 'prep2',
  student_name: null,
  expires_at: null,
  consent: {
    version: '2026-12-13-v1',
    text_ar: 'أنا ولي أمر الطالب وأوافق على حفظ بياناته.',
    text_en: 'I am the guardian and I agree.',
  },
}

describe('InviteRegister', () => {
  it('normalizes Egyptian phones, rejects others', () => {
    expect(normalizeEgyptianPhone('01012345678')).toBe('01012345678')
    expect(normalizeEgyptianPhone('+20 101 234 5678')).toBe('01012345678')
    expect(normalizeEgyptianPhone('01312345678')).toBeNull()
    expect(normalizeEgyptianPhone('123')).toBeNull()
  })

  it('shows org/group/grade in Arabic and registers (auto-enroll)', async () => {
    const fetchMock = mockInviteFetch((url, init) => {
      if (url.endsWith('/redeem')) {
        const body = JSON.parse(String(init?.body))
        expect(body).toEqual({
          full_name: 'أحمد محمد',
          phone: '01012345678',
          parent_phone: '01055556666',
          guardian_name: 'فاطمة محمد',
          guardian_phone: '01055556666',
          relationship: null,
          consent_version: '2026-12-13-v1',
          consent_accepted: true,
          whatsapp_opt_in: false,
        })
        return new Response(
          JSON.stringify({
            student_id: 's1',
            full_name: 'أحمد محمد',
            group_id: 'g1',
            group_name: 'مجموعة السبت',
            status: 'ok',
          }),
          { status: 201, headers: { 'content-type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify(INVITE), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    renderInvite()
    expect(await screen.findByText(/أهلًا بيك يا بطل/)).toBeTruthy()
    expect(screen.getByText(/مجموعة السبت/)).toBeTruthy()
    expect(screen.getByText(/تانية إعدادي/)).toBeTruthy()
    expect(screen.queryByText(/prep2/)).toBeNull()

    await userEvent.type(screen.getByLabelText(/اسمك بالكامل/), 'أحمد محمد')
    await userEvent.type(screen.getByLabelText(/رقم هاتفك المحمول/), '01012345678')
    await userEvent.type(
      screen.getByLabelText(/رقم موبايل ولي الأمر/),
      '01055556666',
    )
    await userEvent.type(
      screen.getByLabelText(/اسم ولي الأمر بالكامل/),
      'فاطمة محمد',
    )
    await userEvent.click(screen.getByLabelText(/أنا ولي أمر الطالب/))
    await userEvent.click(
      screen.getByRole('button', { name: /سجّلني في المجموعة/ }),
    )
    expect(await screen.findByText(/اتسجلت/)).toBeTruthy()
    expect(fetchMock).toHaveBeenCalled()
  })

  it('validates name + phone in place before any redeem call', async () => {
    const fetchMock = mockInviteFetch(
      () =>
        new Response(JSON.stringify(INVITE), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    )
    renderInvite()
    await screen.findByText(/أهلًا بيك يا بطل/)
    await userEvent.type(screen.getByLabelText(/رقم هاتفك المحمول/), '123')
    await userEvent.click(
      screen.getByRole('button', { name: /سجّلني في المجموعة/ }),
    )
    expect(await screen.findByText(/اكتب اسمك بالكامل/)).toBeTruthy()
    expect(screen.getByText(/اكتب رقم هاتف مصري صحيح \(11 رقمًا يبدأ بـ 01\)/)).toBeTruthy()
    const redeemCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).endsWith('/redeem'),
    )
    expect(redeemCalls).toHaveLength(0)
  })

  it('404 = invalid link, 410 = used/expired link (distinct Arabic states)', async () => {
    mockInviteFetch(
      () =>
        new Response(
          JSON.stringify({ error: { code: 'not_found', message: 'no' } }),
          { status: 404, headers: { 'content-type': 'application/json' } },
        ),
    )
    const { unmount } = renderInvite()
    expect(await screen.findByText('الرابط غير صحيح')).toBeTruthy()
    unmount()

    mockInviteFetch(
      () =>
        new Response(
          JSON.stringify({ error: { code: 'gone', message: 'gone' } }),
          { status: 410, headers: { 'content-type': 'application/json' } },
        ),
    )
    renderInvite()
    expect(await screen.findByText('هذا الرابط لم يعد صالحًا')).toBeTruthy()
    expect(screen.getByText(/اتستخدم قبل كده أو انتهت صلاحيته/)).toBeTruthy()
  })
})

// --- change password -------------------------------------------------------------------

describe('ChangePasswordForm', () => {
  it('validates in place, then posts the contract body', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/auth/csrf')) {
        return new Response(JSON.stringify({ csrf_token: 'tok' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      expect(url).toContain('/auth/change-password')
      expect(JSON.parse(String(init?.body))).toEqual({
        current_password: 'old-pass-1',
        new_password: 'new-pass-2',
      })
      return new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { container } = wrap(<ChangePasswordForm />)
    const [currentInput, nextInput, repeatInput] = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="password"]'),
    )

    await userEvent.type(currentInput, 'old-pass-1')
    await userEvent.type(nextInput, 'short')
    await userEvent.type(repeatInput, 'different')
    await userEvent.click(
      screen.getByRole('button', { name: /غيّر كلمة المرور/ }),
    )
    expect(await screen.findByText(/يجب أن تتكون كلمة المرور الجديدة من 10 أحرف على الأقل/)).toBeTruthy()
    expect(screen.getByText(/كلمتا المرور غير متطابقتين/)).toBeTruthy()

    await userEvent.clear(nextInput)
    await userEvent.type(nextInput, 'new-pass-2')
    await userEvent.clear(repeatInput)
    await userEvent.type(repeatInput, 'new-pass-2')
    await userEvent.click(
      screen.getByRole('button', { name: /غيّر كلمة المرور/ }),
    )
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([u]) =>
          String(u).includes('/auth/change-password'),
        ),
      ).toBe(true),
    )
  })
})

// --- query hooks --------------------------------------------------------------------------

describe('resource query hooks (I3)', () => {
  it('useGroups/useExams/useFees hit the page endpoints with org scope', async () => {
    const urls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        urls.push(String(input))
        return new Response(
          JSON.stringify({ items: [], total: 0, page: 1, per_page: 20 }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )
    function Probe() {
      const groups = useGroups('org-1', { per_page: 100 })
      const exams = useExams('org-1', { group_id: 'g1', page: 2 })
      const fees = useFees('org-1', { status: 'unpaid', page: 1 })
      const ready = groups.isSuccess && exams.isSuccess && fees.isSuccess
      return <p>{ready ? 'ready' : 'loading'}</p>
    }
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('ready')).toBeTruthy()
    expect(urls.some((u) => u.includes('/groups?') && u.includes('organization_id=org-1') && u.includes('per_page=100'))).toBe(true)
    expect(urls.some((u) => u.includes('/exams?') && u.includes('group_id=g1') && u.includes('page=2'))).toBe(true)
    expect(urls.some((u) => u.includes('/fees?') && u.includes('status=unpaid'))).toBe(true)
  })
})
