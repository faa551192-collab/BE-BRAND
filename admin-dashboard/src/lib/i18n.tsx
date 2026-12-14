/**
 * i18n: Arabic strings are bundled eagerly (default + fallback);
 * English strings load lazily on first use (perf pass — Arabic
 * users, the overwhelming majority, no longer download/parse the
 * ~80 kB English table or the i18next engine, which only ever
 * read these same tables back through getFixedT; the `t` record
 * below is byte-identical to what i18next returned).
 *
 * Pages keep the `useLang()` API (`t`, `lang`, `dir`, `toggle`)
 * unchanged. Switching to English loads the table first, then
 * flips — no Arabic flash in LTR. A saved-English cold start
 * renders Arabic (RTL) immediately while the chunk loads, then
 * flips — never a blank page, however slow the chunk is; if that
 * load fails (offline, chunk not cached) it stays in Arabic and
 * says so with a toast instead of failing silently. A failed
 * manual switch likewise toasts and stays in Arabic.
 */
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { toast } from 'sonner'
import { arStrings } from './strings-ar'
import type { enStrings } from './strings-en'

export type Lang = 'ar' | 'en'

/**
 * Typed translation keys (internals wave): `t` is keyed by the Arabic
 * table's keys, so a typo'd `t.someKey` is a COMPILE error instead of
 * a silent `undefined` at runtime (three such keys were live:
 * saving/examSubmitted/noFeesStudent). The two assertions below make
 * ar/en parity a compile error too: a key added to one language
 * without the other fails typecheck. A runtime parity test also
 * guards the tables (internals-wave.test.tsx, via i18n-tables.ts).
 * The en import above is type-only — erased at build, so it does
 * not pull the English table into the main bundle.
 */
export type TranslationKey = keyof typeof arStrings
export type Strings = Record<TranslationKey, string>
/** A helper that reads only some keys takes this subset, so tests
 *  and partial tables stay honest without faking a full Strings. */
export type StringsSubset<K extends TranslationKey> = Pick<Strings, K>
type _EnCoversAr = Record<TranslationKey, string> extends {
  [K in keyof typeof enStrings]: string
}
  ? true
  : never
type _ArCoversEn = Record<keyof typeof enStrings, string> extends {
  [K in TranslationKey]: string
}
  ? true
  : never
const _parityCheck: [_EnCoversAr, _ArCoversEn] = [true, true]
void _parityCheck

interface LangState {
  lang: Lang
  dir: 'rtl' | 'ltr'
  t: Strings
  toggle: () => void
  /** True while the English chunk is loading after a switch tap —
   *  language buttons disable + aria-busy instead of looking dead. */
  switching: boolean
}

const LangContext = createContext<LangState | null>(null)

const LANG_KEY = 'be-brand-lang'

/** The English table once loaded (module cache: one fetch per
 *  session, shared by the provider and translateFor). */
let enCache: Strings | null = null
let enPromise: Promise<Strings> | null = null

export function loadEnStrings(): Promise<Strings> {
  if (enCache) return Promise.resolve(enCache)
  enPromise ??= import('./strings-en')
    .then((m) => {
      enCache = m.enStrings
      return enCache
    })
    .catch((err: unknown) => {
      enPromise = null // allow a later retry (e.g. back online)
      throw err
    })
  return enPromise
}

/** Warm the English chunk (language-button hover/focus) so the
 *  actual tap switches instantly. Fire-and-forget. */
export function preloadEnStrings(): void {
  void loadEnStrings().catch(() => {})
}

/**
 * fmt (Phase 17 Step 9): fill a translation template's {name}
 * placeholders — `fmt(t.trialEndsSoon, { days: 3, dayUnit: t.dayOther })`.
 * Templates are plain strings and this one helper fills them.
 * A missing variable renders as '' rather than crashing.
 */
export function fmt(
  template: string,
  vars: Record<string, string | number | null | undefined>,
): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = vars[key]
    if (value === null || value === undefined || value === '') return ''
    // FSI…PDI (U+2068/U+2069): bidi-isolate every substitution so a
    // Latin name/number/code inside an Arabic sentence (or Arabic
    // inside English) cannot reorder the words/punctuation around it.
    return `\u2068${String(value)}\u2069`
  })
}

export function translateFor(lang: Lang, key: TranslationKey): string {
  // English before its chunk loads falls back to Arabic (the
  // provider gates rendering until it arrives, so this only
  // affects non-React callers during that brief window).
  const table = lang === 'en' && enCache ? enCache : arStrings
  return table[key] ?? arStrings[key] ?? key
}

/**
 * translateOutsideReact (Phase 17 Step 9): one translated string for
 * code that cannot call the useLang() hook — the API client
 * (lib/api.ts) and the ErrorBoundary class component. It reads the
 * saved language from localStorage (the same key the provider
 * writes), falling back to Arabic, exactly like the provider does.
 */
export function translateOutsideReact(key: TranslationKey): string {
  const saved =
    typeof localStorage !== 'undefined' ? localStorage.getItem(LANG_KEY) : null
  const lang: Lang = saved === 'en' ? 'en' : 'ar'
  return translateFor(lang, key)
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => {
    const saved = localStorage.getItem(LANG_KEY)
    return saved === 'en' ? 'en' : 'ar'
  })
  const [enReady, setEnReady] = useState(() => enCache !== null)
  const [switching, setSwitching] = useState(false)

  // English is only *active* once its table is in hand. Until then
  // the UI renders Arabic RTL (never blank, never Arabic-in-LTR);
  // `lang` still reports the requested/saved language.
  const enActive = lang === 'en' && enReady && enCache !== null
  const dir = enActive ? 'ltr' : 'rtl'

  useEffect(() => {
    document.documentElement.lang = enActive ? 'en' : 'ar'
    document.documentElement.dir = dir
  }, [enActive, dir])

  useEffect(() => {
    localStorage.setItem(LANG_KEY, lang)
  }, [lang])

  // Saved-English cold start: load the table in the background
  // (Arabic renders meanwhile, gate-free). On failure fall back
  // to Arabic and say so — a silent language flip is a bug report.
  useEffect(() => {
    if (lang !== 'en' || enCache) return
    let cancelled = false
    loadEnStrings()
      .then(() => {
        if (!cancelled) setEnReady(true)
      })
      .catch(() => {
        if (!cancelled) {
          setLang('ar')
          toast.error(arStrings.unknownError)
        }
      })
    return () => {
      cancelled = true
    }
  }, [lang])

  const value = useMemo<LangState>(
    () => ({
      lang,
      dir,
      t: enActive && enCache ? enCache : arStrings,
      switching,
      toggle: () => {
        if (switching) return
        if (lang === 'en') {
          setLang('ar')
          return
        }
        // Load first, then flip: no Arabic-in-LTR flash. If the
        // chunk cannot load (offline), stay in Arabic AND tell the
        // user — the old silent catch made the button look dead.
        setSwitching(true)
        loadEnStrings()
          .then(() => {
            setEnReady(true)
            setLang('en')
          })
          .catch(() => {
            toast.error(arStrings.unknownError)
          })
          .finally(() => setSwitching(false))
      },
    }),
    [lang, dir, enActive, switching],
  )

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>
}

export function useLang(): LangState {
  const ctx = useContext(LangContext)
  if (!ctx) throw new Error('useLang must be used inside LanguageProvider')
  return ctx
}

/**
 * Step 5 (shell/leaks) — mapping helpers for raw backend values.
 *
 * The API returns machine values (`prep3`, `partial`, `starter`,
 * `trial`, `manual`, `STUDENT`, seed titles like "Demo Lesson"…).
 * Pages must never render those raw in the Arabic UI; they pass the
 * value through one of these helpers with the current `t` record.
 * Unknown values fall back to the raw text (user-entered names/titles
 * are data, not leaks) except where noted.
 */

/** Arabic/English label for a membership role (never the raw enum). */
export function roleLabel(
  t: StringsSubset<
    | 'roleSuperAdmin'
    | 'roleOrganizationOwner'
    | 'roleAdmin'
    | 'roleTeacher'
    | 'roleAssistant'
    | 'roleStudent'
    | 'roleParent'
  >,
  role: string | null | undefined,
  isSuperAdmin = false,
): string {
  if (isSuperAdmin && !role) return t.roleSuperAdmin
  switch (role) {
    case 'SUPER_ADMIN':
      return t.roleSuperAdmin
    case 'ORGANIZATION_OWNER':
      return t.roleOrganizationOwner
    case 'ADMIN':
      return t.roleAdmin
    case 'TEACHER':
      return t.roleTeacher
    case 'ASSISTANT':
      return t.roleAssistant
    case 'STUDENT':
      return t.roleStudent
    case 'PARENT':
      return t.roleParent
    default:
      return '—'
  }
}

/** Grade codes → human labels, never raw: `prep1..3` إعدادي,
 *  `sec1..3` ثانوي, `1..6` ابتدائي. Unknown codes render '—'
 *  (visual layer: sec1/sec2/sec3 leaked raw in the students
 *  filter because only prep codes were mapped). */
export function gradeLabel(
  t: StringsSubset<
    | 'gradeNone'
    | 'gradePrep1' | 'gradePrep2' | 'gradePrep3'
    | 'gradeSec1' | 'gradeSec2' | 'gradeSec3'
    | 'gradePrimary1' | 'gradePrimary2' | 'gradePrimary3'
    | 'gradePrimary4' | 'gradePrimary5' | 'gradePrimary6'
  >, grade: string | null | undefined): string {
  if (!grade) return t.gradeNone
  const key = grade.toLowerCase().replace(/[\s_-]/g, '')
  switch (key) {
    case 'prep1': return t.gradePrep1
    case 'prep2': return t.gradePrep2
    case 'prep3': return t.gradePrep3
    case 'sec1': return t.gradeSec1
    case 'sec2': return t.gradeSec2
    case 'sec3': return t.gradeSec3
    case '1': return t.gradePrimary1
    case '2': return t.gradePrimary2
    case '3': return t.gradePrimary3
    case '4': return t.gradePrimary4
    case '5': return t.gradePrimary5
    case '6': return t.gradePrimary6
    default: return t.gradeNone
  }
}

/** Fee status: paid / partial / unpaid / none. */
export function feeStatusLabel(
  t: StringsSubset<'statusPaid' | 'statusPartial' | 'statusUnpaid' | 'feeStatusNone'>, status: string | null | undefined): string {
  switch (status) {
    case 'paid':
      return t.statusPaid
    case 'partial':
      return t.statusPartial
    case 'unpaid':
      return t.statusUnpaid
    case 'none':
      return t.feeStatusNone
    default:
      return '—'
  }
}

/** Subscription/org status: trial / active / past_due / suspended / cancelled. */
export function subscriptionStatusLabel(
  t: StringsSubset<
    | 'statusTrial'
    | 'statusActive'
    | 'statusPastDue'
    | 'statusSuspended'
    | 'statusCancelled'
  >,
  status: string | null | undefined,
): string {
  switch (status) {
    case 'trial':
      return t.statusTrial
    case 'active':
      return t.statusActive
    case 'past_due':
      return t.statusPastDue
    case 'suspended':
      return t.statusSuspended
    case 'cancelled':
      return t.statusCancelled
    default:
      return '—'
  }
}

/** Built-in plan names (starter/growth/pro); custom plan names pass through. */
export function planNameLabel(
  t: StringsSubset<'planStarter' | 'planGrowth' | 'planPro' | 'planSilver' | 'planGold' | 'planPlatinum'>, name: string | null | undefined): string {
  switch ((name ?? '').trim().toLowerCase()) {
    case 'starter':
      return t.planStarter
    case 'growth':
      return t.planGrowth
    case 'pro':
      return t.planPro
    case 'silver':
      return t.planSilver
    case 'gold':
      return t.planGold
    case 'platinum':
      return t.planPlatinum
    default:
      return name ?? '—'
  }
}

/** Payment method / provider: vodafone_cash / instapay (the two
 *  live rails, Dec 13) plus cash / transfer / other / manual, and
 *  legacy paymob for old records only — no card UI is rendered. */
export function paymentMethodLabel(
  t: StringsSubset<
    | 'paymentCash' | 'paymentTransfer' | 'paymentOther' | 'paymentManual'
    | 'vcName' | 'instapayName' | 'providerPaymob'
  >,
  method: string | null | undefined,
): string {
  switch ((method ?? '').trim().toLowerCase()) {
    case 'vodafone_cash':
      return t.vcName
    case 'instapay':
      return t.instapayName
    case 'cash':
      return t.paymentCash
    case 'transfer':
      return t.paymentTransfer
    case 'other':
      return t.paymentOther
    case 'manual':
      return t.paymentManual
    case 'paymob':
      return t.providerPaymob
    default:
      return '—'
  }
}

/**
 * Display label for known seed/machine titles that leaked into the
 * Arabic UI ("Demo Lesson", "Revision month fee", exam code
 * "quiz1"). Real teacher-entered titles pass through unchanged.
 */
export function displayTextLabel(
  t: StringsSubset<'demoLessonTitle' | 'revisionMonthFeeTitle' | 'examQuizNumber'>, text: string | null | undefined): string {
  if (!text) return '—'
  const trimmed = text.trim()
  if (trimmed === 'Demo Lesson') return t.demoLessonTitle
  if (trimmed === 'Revision month fee') return t.revisionMonthFeeTitle
  const quiz = /^quiz\s*(\d+)$/i.exec(trimmed)
  if (quiz) return fmt(t.examQuizNumber, { n: quiz[1] })
  return text
}

/**
 * Translate English backend error messages (the API envelope message
 * is English) into the current language. In the Arabic UI an
 * unmapped English message must NEVER reach the screen raw — it
 * falls back to the generic Arabic error. Arabic backend messages
 * (notifications etc.) and the English UI pass through unchanged.
 */
export function apiErrorLabel(
  t: StringsSubset<
    | 'unknownError'
    | 'invalidCredentials'
    | 'studentNoCodeYet'
    | 'noPermissionOrg'
    | 'videoMissing'
    | 'videoUnavailable'
    | 'errNotFound'
    | 'errInvalidCode'
    | 'errFileEmpty'
    | 'errInviteInvalid'
    | 'errNameRequired'
    | 'errCurrentPasswordWrong'
    | 'errQrNotRecognized'
    | 'errTryAgainLater'
    | 'errSessionInvalid'
    | 'examTimeEnded'
    | 'examAlreadySubmitted'
    | 'examNotStarted'
    | 'validationRequired'
    | 'validationTooShort'
    | 'validationTooLong'
    | 'validationInvalid'
    | 'validationTooSmall'
    | 'validationTooBig'
    | 'fieldName'
    | 'fieldTitle'
    | 'fieldGeneric'
    | 'organization'
    | 'fullNameLabel'
    | 'email'
    | 'password'
    | 'phone'
    | 'loginIdentifier'
    | 'amountLabel'
    | 'dueDate'
    | 'gradeLevelLabel'
    | 'groupSingular'
    | 'branchLabel'
    | 'groupCapacity'
    | 'groupPrice'
    | 'descriptionLabel'
  >, message: string | null | undefined): string {
  if (!message) return t.unknownError
  // Field-specific 422s composed by lib/api.ts as "field: reason"
  // (joined with '; '): name the exact field in the UI language
  // instead of collapsing to the generic error below.
  if (/^[a-z][a-z0-9_]*: /.test(message)) {
    const fieldLabels: Record<string, string> = {
      full_name: t.fullNameLabel,
      name: t.fieldName,
      title: t.fieldTitle,
      email: t.email,
      password: t.password,
      current_password: t.password,
      new_password: t.password,
      phone: t.phone,
      phone_number: t.phone,
      identifier: t.loginIdentifier,
      amount: t.amountLabel,
      amount_piasters: t.amountLabel,
      due_date: t.dueDate,
      grade_level: t.gradeLevelLabel,
      group_id: t.groupSingular,
      organization_id: t.organization,
      branch_id: t.branchLabel,
      capacity: t.groupCapacity,
      price: t.groupPrice,
      price_egp: t.groupPrice,
      description: t.descriptionLabel,
    }
    const shown = message.split('; ').map((part) => {
      const match = /^([a-z][a-z0-9_]*): (.+)$/.exec(part)
      if (!match) return null
      // Unmapped field: English UI keeps the API's field name, but
      // the Arabic UI must never show raw English ("student ids:
      // الحقل ده مطلوب") — fall back to the generic Arabic label.
      const arabicUi = /[\u0600-\u06FF]/.test(t.unknownError)
      const field =
        fieldLabels[match[1]] ??
        (arabicUi ? t.fieldGeneric : match[1].replace(/_/g, ' '))
      const reason = match[2]
      const atLeast = /at least (\d+) character/.exec(reason)
      const atMost = /at most (\d+) character/.exec(reason)
      const greater = /greater than or equal to ([\d.]+)/.exec(reason)
      const less = /less than or equal to ([\d.]+)/.exec(reason)
      if (reason === 'Field required') return fmt(t.validationRequired, { field })
      if (atLeast) return fmt(t.validationTooShort, { field, min: atLeast[1] })
      if (atMost) return fmt(t.validationTooLong, { field, max: atMost[1] })
      if (greater) return fmt(t.validationTooSmall, { field, min: greater[1] })
      if (less) return fmt(t.validationTooBig, { field, max: less[1] })
      // English UI keeps the API's exact reason; Arabic UI gets
      // the translated field-specific line (never raw English).
      if (!arabicUi) return `${field}: ${reason}`
      return fmt(t.validationInvalid, { field })
    })
    if (shown.every((part) => part !== null)) return shown.join(' ')
  }
  if (message.startsWith('Exam time has ended')) return t.examTimeEnded
  if (message.startsWith('This timed exam was already submitted')) return t.examAlreadySubmitted
  if (message.startsWith('Open the exam first')) return t.examNotStarted
  if (message.startsWith('Invalid email or password') || message.startsWith('Invalid phone number or password')) return t.invalidCredentials
  if (message.startsWith('This student has no code yet')) return t.studentNoCodeYet
  if (message.startsWith('You do not have permission')) return t.noPermissionOrg
  if (message.startsWith('Video file is missing')) return t.videoMissing
  if (message.startsWith('This video is not available')) return t.videoUnavailable
  if (message.startsWith('Current password is incorrect')) return t.errCurrentPasswordWrong
  if (message.startsWith('QR code not recognized')) return t.errQrNotRecognized
  if (message.startsWith('This invite link is no longer valid')) return t.errInviteInvalid
  if (
    message.startsWith('The file is empty') ||
    message.startsWith('The file has no data rows') ||
    message.startsWith('The photo is empty') ||
    message.startsWith('No file submitted')
  )
    return t.errFileEmpty
  if (
    message.startsWith('Name must not be empty') ||
    message.startsWith('title must not be empty') ||
    message.startsWith('Title is required') ||
    message.startsWith('Subject is required')
  )
    return t.errNameRequired
  if (
    message.startsWith('Invalid code') ||
    message.startsWith('Invalid password or code')
  )
    return t.errInvalidCode
  if (
    message.startsWith('Invalid or expired token') ||
    message.startsWith('Invalid or expired refresh token') ||
    message.startsWith('Invalid or expired reset token') ||
    message.startsWith('Authentication required')
  )
    return t.errSessionInvalid
  if (message.startsWith('The background queue is unavailable'))
    return t.errTryAgainLater
  if (message.endsWith('not found.') || message.startsWith('No such file'))
    return t.errNotFound
  // Arabic UI + non-Arabic message = raw English leak: generic error.
  const arabicUi = /[\u0600-\u06FF]/.test(t.unknownError)
  if (arabicUi && !/[\u0600-\u06FF]/.test(message)) return t.unknownError
  return message
}
