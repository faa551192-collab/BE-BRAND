/**
 * Locale-aware formatting (Phase H2, unified in the internals wave) —
 * THE one place money/dates/percents/file-sizes are turned into text.
 *
 * "Intl" = the JavaScript Internationalization API: it formats numbers,
 * money and dates the way each language expects, instead of hand-built
 * strings. Egyptian Arabic uses Western digits (150, not \u0661\u0665\u0660) in this
 * app — phones, marks and money all render that way — so the Arabic
 * locale is `ar-EG-u-nu-latn` (Arabic language, Latin digits).
 *
 * Rules enforced by the grep-gate test (internals-wave.test.tsx):
 *  - piasters<->EGP conversion happens ONLY here (piastersToEgp /
 *    egpToPiasters) — no manual `/ 100` / `* 100` anywhere else in
 *    lib/components (pages are migrating; see FRONTEND_PLAN I2).
 *  - percents go through formatPercent (never hand-glued `%`, which
 *    rendered as the percent sign before the number in Arabic text).
 *  - file sizes go through formatFileSize.
 * Render the results inside <bdi> (MoneyText/PercentText/DateText in
 * components/ui.tsx) so bidi order survives Arabic sentences.
 */
import type { Lang } from './i18n'

function localeFor(lang: Lang): string {
  return lang === 'en' ? 'en-EG' : 'ar-EG-u-nu-latn'
}

/** Integer piasters -> EGP number (for inputs/charts, not display). */
export function piastersToEgp(piasters: number): number {
  return piasters / 100
}

/** EGP amount typed by a teacher -> integer piasters for the API.
 *  Rounds, so 150.555 EGP never becomes a fractional piaster. */
export function egpToPiasters(egp: number): number {
  return Math.round(egp * 100)
}

export function formatMoney(
  piasters: number | null | undefined,
  lang: Lang = 'ar',
): string {
  // Dec 12 payment privacy: null = amount hidden from supervision.
  if (piasters == null) return '—'
  const egp = piastersToEgp(piasters)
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
  return new Intl.DateTimeFormat(localeFor(lang), {
    dateStyle: 'medium',
  }).format(new Date(iso))
}

export function formatDateTime(iso: string, lang: Lang = 'ar'): string {
  return new Intl.DateTimeFormat(localeFor(lang), {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso))
}

/** A 0-1 rate -> percent text (null/undefined -> dash). Replaces the
 *  pct() copies that lived in StudentHome/ParentHome/Reports/print. */
export function formatPercent(
  rate: number | null | undefined,
  lang: Lang = 'ar',
): string {
  if (rate === null || rate === undefined || Number.isNaN(rate)) return '—'
  return new Intl.NumberFormat(localeFor(lang), {
    style: 'percent',
    maximumFractionDigits: 0,
  }).format(rate)
}

/** Percent points from the API (85 = 85%) -> the 0-1 rate
 * formatPercent/PercentText expect. Keeps the /100 conversion in
 * this file (the grep gate bans manual piasters/percent math
 * elsewhere). */
export function rateFromPercentPoints(
  pct: number | null | undefined,
): number | null {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return null
  return pct / 100
}

/** Share of a max as a CSS width percent (0-100), for trend bars
 * whose values are piasters — the *100 stays in this file too. */
export function widthPercentOfMax(value: number, max: number): number {
  if (!max || max <= 0) return 0
  return (value / max) * 100
}

/** Bytes -> human size like "1.5 MB" (Latin digits in ar, matching
 *  money/phones). Replaces the 1024-loops in Lessons/Homework/
 *  WatchLesson/StudentHome. */
export function formatFileSize(bytes: number, lang: Lang = 'ar'): string {
  const units = ['B', 'KB', 'MB', 'GB'] as const
  let value = Math.max(0, bytes)
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const number = new Intl.NumberFormat(localeFor(lang), {
    minimumFractionDigits: 0,
    maximumFractionDigits: unit === 0 ? 0 : 1,
  }).format(value)
  return `${number} ${units[unit]}`
}
