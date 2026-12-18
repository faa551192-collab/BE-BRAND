// Wave 2A (BRAIN_SPEC_03 item 5): deeper-screen English. The Arabic
// source string is the dictionary key, so Arabic must stay identical
// and bb-lang=en must render real English bodies (not dir-only).
import { render, screen } from '@testing-library/react'
import { LangProvider } from '../lib/i18n'
import { PageHead, Field, StatusChip, HeroCard } from '../components/ui'
import { countLabel, enumLabel, fieldLabel, fieldValue, hasFieldLabel, studentsAr, text } from '../lib/format'
import stringsEn from '../lib/strings-en'

function renderIn(lang: 'ar' | 'en') {
  localStorage.setItem('bb-lang', lang)
  return render(
    <LangProvider>
      <PageHead title="قائمة الطلاب" sub="ملف كل طالب: الحضور والامتحانات والرسوم" />
      <HeroCard label="إجمالي الطلاب" value="3" />
      <Field label="المبلغ بالجنيه"><input /></Field>
      <StatusChip value="overdue" />
    </LangProvider>,
  )
}

test('wave2a: Arabic default is unchanged (RTL source strings)', () => {
  renderIn('ar')
  expect(screen.getByRole('heading', { name: 'قائمة الطلاب' })).toBeTruthy()
  expect(screen.getByText('إجمالي الطلاب')).toBeTruthy()
  expect(screen.getByText('المبلغ بالجنيه')).toBeTruthy()
  expect(screen.getByText('متأخر السداد')).toBeTruthy()
})

test('wave2a: bb-lang=en renders English deeper-screen bodies', async () => {
  renderIn('en')
  expect(await screen.findByRole('heading', { name: 'Students list' })).toBeTruthy()
  expect(await screen.findByText('Total students')).toBeTruthy()
  expect(await screen.findByText('Amount (EGP)')).toBeTruthy()
  expect(await screen.findByText('Overdue')).toBeTruthy()
  expect(screen.queryByText('قائمة الطلاب')).toBeNull()
})

test('wave2a: format layer is bilingual (enum/field/count)', () => {
  expect(enumLabel('paid', 'en')).toBe('Paid')
  expect(enumLabel('paid')).toBe('مدفوع')
  expect(enumLabel('vodafone_cash', 'en')).toBe('Vodafone Cash')
  expect(fieldLabel('fee_status', 'en')).toBe('Fee status')
  expect(fieldLabel('fee_status')).toBe('حالة الرسوم')
  expect(countLabel(2, studentsAr, ['No students', '1 student', 'students'], 'en'))
    .toBe('2 students')
  expect(countLabel(2, studentsAr, ['No students', '1 student', 'students']))
    .toBe('طالبان')
})

test('wave2a: dictionary covers every deeper-screen title', () => {
  for (const title of [
    'قائمة الطلاب', 'قائمة المجموعات', 'قائمة الامتحانات', 'الواجبات المنزلية',
    'الدروس المسجلة', 'مالية الشهر', 'تقارير المتابعة', 'حضور اليوم',
    'الحساب الشخصي', 'هوية المنظمة', 'طرق الدفع', 'تسجيل دفعة',
  ]) {
    expect(stringsEn[title], title).toBeTruthy()
    expect(/[؀-ۿ]/.test(stringsEn[title]), title).toBe(false)
  }
})

test('break-system polish: fee detail sheet labels, money, no raw UUID', () => {
  // Every fee-row field gets its own clear label — never 'بيان' ×6.
  expect(fieldLabel('amount')).toBe('المبلغ')
  expect(fieldLabel('description')).toBe('الوصف')
  expect(fieldLabel('paid')).toBe('المدفوع')
  expect(fieldLabel('waived')).toBe('المعفي')
  expect(fieldLabel('balance')).toBe('المتبقي')
  expect(fieldLabel('currency')).toBe('العملة')
  expect(fieldLabel('amount', 'en')).toBe('Amount')
  expect(fieldLabel('balance', 'en')).toBe('Remaining')
  // Unknown keys are hidden by the sheet, not shown under a generic label.
  expect(hasFieldLabel('amount')).toBe(true)
  expect(hasFieldLabel('some_internal_key')).toBe(false)
  expect(fieldLabel('some_internal_key')).toBe('')
  // Piasters render as pounds with currency via the central formatter.
  expect(fieldValue('amount', 13000)).toContain('130')
  expect(fieldValue('amount', 13000)).toContain('ج.م')
  expect(fieldValue('balance', 13000)).toContain('ج.م')
  expect(fieldValue('paid', 0)).toContain('ج.م')
  expect(fieldValue('amount', 13000, 'en')).toContain('EGP')
  expect(fieldValue('currency', 'EGP')).toBe('جنيه مصري')
  // A raw UUID never reaches the user.
  expect(text('70864f50-638f-4a44-bd2b-707ac466cd76')).toBe('')
  expect(fieldValue('id', '70864f50-638f-4a44-bd2b-707ac466cd76')).toBe('')
})
