// F7b error recovery (Wave 2b W2.5): one central mapping from any
// failure to {kind, what happened, why, what to do, fix action}.
// Kinds are the five gate types: network, server, validation,
// permission, timeout. Backend message_key (stable i18n key in the
// error envelope) wins over status guessing where available.
// Simplified Fusha; EN equivalents beside every string.
import { ApiError } from './api'

export type ErrorKind = 'network' | 'server' | 'validation' | 'permission' | 'timeout'
export interface RecoverableError {
  kind: ErrorKind
  title: string
  body: string
  actionLabel: string
}

const COPY: Record<ErrorKind, { ar: [string, string, string]; en: [string, string, string] }> = {
  network: {
    ar: ['انقطع الاتصال', 'لم يصل طلبك إلى الخادم لأن الاتصال بالإنترنت انقطع أو ضعف. تحقق من الاتصال ثم حاول مرة أخرى.', 'حاول مرة أخرى'],
    en: ['Connection lost', 'Your request did not reach the server because the internet connection dropped or weakened. Check your connection, then try again.', 'Try again'],
  },
  timeout: {
    ar: ['استغرق الطلب وقتًا طويلًا', 'لم يرد الخادم في الوقت المحدد، وربما اكتمل الطلب أو لم يكتمل. حدّث الصفحة أولًا للتحقق قبل إعادة المحاولة حتى لا يتكرر الإجراء.', 'حدّث الصفحة'],
    en: ['The request took too long', 'The server did not reply in time, so the request may or may not have completed. Refresh first to check before retrying, so the action is not repeated.', 'Refresh'],
  },
  server: {
    ar: ['حدث خطأ في الخادم', 'واجه الخادم مشكلة مؤقتة ولم يُحفظ طلبك. انتظر لحظة ثم حاول مرة أخرى، وإن تكرر الخطأ أخبر إدارة المركز.', 'حاول مرة أخرى'],
    en: ['Server error', 'The server hit a temporary problem and your request was not saved. Wait a moment and try again; if it repeats, tell the centre administration.', 'Try again'],
  },
  validation: {
    ar: ['راجع البيانات المدخلة', 'بعض الحقول غير صحيحة أو ناقصة، لذلك لم يُحفظ الطلب. صحّح الحقل المذكور ثم أعد الحفظ.', 'مراجعة الحقول'],
    en: ['Check the entered data', 'Some fields are invalid or missing, so the request was not saved. Fix the named field, then save again.', 'Review fields'],
  },
  permission: {
    ar: ['ليست لديك صلاحية لهذا الإجراء', 'دورك الحالي لا يسمح بهذا الإجراء، ولم يتغير أي شيء. إن كنت تحتاجه لعملك، اطلب من مالك المركز منحك الصلاحية.', 'العودة للرئيسية'],
    en: ['You do not have permission for this action', 'Your current role does not allow this action, and nothing was changed. If you need it for your work, ask the centre owner to grant it.', 'Back to home'],
  },
}

const KEY_KIND: Record<string, ErrorKind> = {
  'auth.forbidden': 'permission',
  'finance.forbidden': 'permission',
  'validation.failed': 'validation',
  'validation.missing_field': 'validation',
  'server.internal_error': 'server',
}

export function errorKind(e: unknown): ErrorKind {
  if (e instanceof ApiError) {
    if (e.messageKey && KEY_KIND[e.messageKey]) return KEY_KIND[e.messageKey]
    if (e.code === 'timeout') return 'timeout'
    if (e.code === 'network' || e.status === 0) return 'network'
    if (e.status === 403) return 'permission'
    if (e.status === 422 || e.status === 400) return 'validation'
    if (e.status >= 500) return 'server'
    if (e.status === 408 || e.status === 504) return 'timeout'
  }
  if (e instanceof DOMException && e.name === 'TimeoutError') return 'timeout'
  return 'server'
}

/** Specific recovery copy. For validation, the field-naming detail
 *  from the API normalizer is appended so the user knows WHICH field. */
export function classifyError(e: unknown, lang: 'ar' | 'en' = 'ar'): RecoverableError {
  const kind = errorKind(e)
  const [title, body, actionLabel] = COPY[kind][lang]
  const detail = e instanceof ApiError && kind === 'validation' ? e.message : ''
  return { kind, title, body: detail ? `${detail}. ${body}` : body, actionLabel }
}

/** Graceful partial-save report: only claim what truly saved.
 *  `saved`/`failed` are real counts from a multi-step save. */
export function partialSaveMessage(saved: number, failed: number, lang: 'ar' | 'en' = 'ar'): string {
  if (lang === 'en')
    return failed === 0
      ? `Saved ${saved} item(s) successfully.`
      : `Saved ${saved} item(s); ${failed} could not be saved. Review the failed items and retry only those.`
  return failed === 0
    ? `تم حفظ ${saved} عنصر بنجاح.`
    : `تم حفظ ${saved} عنصر، وتعذر حفظ ${failed}. راجع العناصر التي لم تُحفظ وأعد محاولتها وحدها.`
}
