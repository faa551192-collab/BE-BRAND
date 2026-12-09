/**
 * Locale-aware formatting (Phase H2) — all through Intl, the browser's
 * built-in internationalisation API, with the app's current language.
 *
 * "Intl" = the JavaScript Internationalization API: it formats numbers,
 * money and dates the way each language expects, instead of hand-built
 * strings. Egyptian Arabic uses Western digits (150, not ١٥٠) in this
 * app — phones, marks and money all render that way — so the Arabic
 * locale is `ar-EG-u-nu-latn` (Arabic language, Latin digits).
 */
import type { Lang } from './i18n'

export function formatMoney(piasters: number, lang: Lang = 'ar'): string {
  const egp = piasters / 100
  if (lang === 'en') {
    return new Intl.NumberFormat('en-EG', {
      style: 'currency',
      currency: 'EGP',
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(egp)
  }
  const number = new Intl.NumberFormat('ar-EG-u-nu-latn', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(egp)
  return `${number} ج.م`
}

export function formatDate(iso: string, lang: Lang = 'ar'): string {
  return new Intl.DateTimeFormat(
    lang === 'en' ? 'en-EG' : 'ar-EG-u-nu-latn',
    { dateStyle: 'medium' },
  ).format(new Date(iso))
}

export function formatDateTime(iso: string, lang: Lang = 'ar'): string {
  return new Intl.DateTimeFormat(
    lang === 'en' ? 'en-EG' : 'ar-EG-u-nu-latn',
    { dateStyle: 'medium', timeStyle: 'short' },
  ).format(new Date(iso))
}
