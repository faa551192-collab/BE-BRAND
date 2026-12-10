# Phase 17 Step 9 — Frontend Localization (P1)

**Status:** COMPLETE — 2026-12-10 (local only, NOT pushed; continuous-work protocol).
**Audit that triggered it:** external audit (P1) — hardcoded Arabic titles/subtitles shown in LTR (English) mode. The H2 RTL work added react-i18next + Intl dates/EGP currency, but many strings were never moved into the i18n tables. This step closes the H2 known gap documented in `docs/PHASE_H2_RTL.md` ("فجوة معروفة").

## Terms (one line each, at first use)

- **i18n** = "internationalization" — the practice of keeping every user-visible string in translation tables instead of writing it directly in the code.
- **react-i18next** = the standard React binding for the i18next translation engine; it owns the `ar`/`en` tables, falls back to Arabic when an English key is missing, and re-renders pages when the language changes.
- **RTL / LTR** = right-to-left (Arabic) / left-to-right (English) reading direction; the app flips `document.dir` and the layout with the language toggle.
- **Intl** = the browser's built-in internationalization API; it formats money and dates per locale (e.g. `EGP 299` vs `299 ج.م`).
- **Guard test** = a test that reads the source code as plain text and fails the suite if a forbidden pattern appears — it catches regressions before they ship.
- **jsdom** = the fake browser DOM the test suite runs in; it can assert on the rendered DOM but cannot render pixels, so these are DOM assertions, not screenshots.
- **Zod** = the schema-validation library the student form uses; its error messages are now built per-language.

## Audit

Method: `grep` over `admin-dashboard/src` for Arabic letters (U+0600–U+06FF), excluding `__tests__` and `lib/i18n.tsx`; quoted strings extracted and deduplicated.

- **755 lines** contained Arabic before the step.
- **461 quoted-string occurrences**, **317 unique strings**.
- **0 `document.title` sets** anywhere in `src` (nothing to fix there).
- `formatEgp()` was called **without `lang`** (defaulting to Arabic `ج.م` even in English mode) in Platform.tsx (3 sites), StudentHome.tsx (6), ParentHome.tsx (4) — fixed by passing `lang` everywhere.

Classification of every found string:

| Class | Meaning | Count |
|---|---|---|
| (a) Already in i18n tables | Used via `t.*` already | — (kept) |
| (b) Hardcoded Arabic, English missing | Moved into the tables with a professional English translation | ~317 unique strings |
| (c) Intentionally Arabic-only | See "Intentionally Arabic-only" below | 2 literals |

## Fix — what changed

**i18n tables (`admin-dashboard/src/lib/i18n.tsx`):** ~250 new keys added across the step; the tables now hold **506 keys in `ar` and 506 in `en`, identical sets, 0 duplicate keys** (verified by script). New helpers:

- `fmt(template, vars)` — fills `{name}` placeholders in translation templates (pages read a flat string record, so templates stay plain strings). Accepts `null`/`undefined` values (renders as empty) for ungraded submissions.
- `translateFor(lang, key)` — lookup for a given language, used where a hook cannot run.
- `translateOutsideReact(key)` — for code that cannot call the `useLang()` hook (the API client, the `ErrorBoundary` class component); reads the saved language from localStorage key `be-brand-lang`, falling back to Arabic.

**Non-React lib files:**

- `src/lib/api.ts` — 4 strings localized via `translateOutsideReact`/`fmt` (unknown-error fallback, server error with `{status}`, session-expired).
- `src/lib/studentForm.ts` — rewritten as `studentSchemaFor(lang)`; the 5 Zod validation messages come from `translateFor`. The default export `studentSchema = studentSchemaFor('ar')` is kept for compatibility; `Students.tsx` rebuilds the schema with `useMemo(() => studentSchemaFor(lang), [lang])`.

**Replacement pairs applied (531 across 22 files):**

| File | Pairs | Notes |
|---|---|---|
| Layout.tsx | 8 | Nav, sidebar, bottom nav, header; `lang` destructure removed when unused; menu open/close aria-labels localized |
| CommandPalette.tsx | 7 | `ALL_ITEMS` changed from hardcoded `label` to `labelKey`; resolved via `t[labelKey]` at render; array type changed (no `label` field) |
| ErrorBoundary.tsx | 5 | Class component — strings via `translateOutsideReact` |
| components/ui/dialog.tsx | 4 | `DialogContent` converted to a block body so it can call `useLang()` for the `close` label |
| Login.tsx | 3 | |
| Notifications.tsx | 2 | |
| Platform.tsx | 7 | English fragments in Field labels replaced with full keys (`priceMonthlyPiasters`, `studentsLimitHint`) |
| Subscription.tsx | 4 | `USAGE_LABELS` now maps dimension → i18n key; the `currency` variable (`'ج.م'` / `'EGP'`) kept — it is a currency unit, and a test asserts rendered "100 EGP" |
| Dashboard.tsx | 18 | |
| Attendance.tsx | 21 | `STATUS_LABELS` built from `t.statusPresent/Absent/Late` |
| TeacherHome.tsx | 32 | |
| StudentHome.tsx | 70 | Module-level `earnedBadges(args, t)` / `nextGoal(args, t)` take the strings record (they cannot call hooks); `formatEgp(..., lang)` everywhere |
| ParentHome.tsx | 33 | `gradeLabel(grade, t)`; same fee-line treatment as StudentHome |
| Exams.tsx | 42 | |
| Finance.tsx | 59 | Largest page; duplicate `المدفوع`/`المتبقي` headers appear in two tables each (count 2) |
| Groups.tsx | 30 | |
| Homework.tsx | 49 | |
| Lessons.tsx | 27 | |
| Students.tsx | 46 | Form schema rebuilt per language (see above) |
| Reports.tsx | 11 | |
| WatchLesson.tsx | 11 | Includes the icon button `رجوع لصفحتي` missed in the first pass |
| Organizations.tsx | 42 | The page missed in the first pass; done in a fourth script |

Deliberately **left as-is** (not UI strings):

- **Grade codes** (`'prep1'` etc.) rendered raw in a few tables (Dashboard, TeacherHome, Groups, Students) — changing them would alter the Arabic rendering; out of audit scope. Only the existing `gradeLabel` mappings were converted to `t.gradePrep*`.
- **User data** — student/group/lesson names, notification titles/bodies, fee descriptions, branch names, `schedule_note`: content stored in the database, rendered as-is.
- **Backend enum values** rendered raw (`subscription_status`, fee `status`, payment `method`): data, not UI copy.
- **Code comments** containing Arabic: documentation, not rendered.
- Arabic strings were kept **byte-identical** in the `ar` table, so Arabic rendering is unchanged — verified by the full suite (see below) and by two tests that still assert the exact old Arabic fee lines (`مدفوع 100 ج.م · متبقي 50 ج.م`). The bare forms `مدفوع`/`متبقي` (without `ال`) in the StudentHome/ParentHome fee lines got their own keys (`paidBare` / `remainingBare`) so the Arabic text did not gain an `ال`.

## Intentionally Arabic-only (the complete list)

| Where | Literal | Why it stays |
|---|---|---|
| `src/lib/format.ts:27` | `` `${number} ج.م` `` | The Arabic-locale currency unit of `formatEgp` — the English branch renders `EGP`. This is the locale's currency symbol, not a UI string. |
| `src/pages/Subscription.tsx:83` | `lang === 'ar' ? 'ج.م' : 'EGP'` | Same currency unit, inline in the subscription page; an existing test asserts the rendered text "100 EGP". |

No other Arabic literal survives in `pages` / `components` / `lib` outside `lib/i18n.tsx` — verified by the final audit and enforced by the guard test below.

## The localization rule + how it is enforced

**Rule:** every user-visible string in the frontend lives in the `ar`/`en` tables in `src/lib/i18n.tsx` and is rendered through `t.*` (or `fmt` / `translateOutsideReact` where a hook cannot run). No Arabic (or English) literal is written directly in a page, component, or lib file. The only exceptions are the two `ج.م` currency-unit literals listed above.

**Enforcement — guard test** (`src/__tests__/step9-localization.test.tsx`, "hardcoded-Arabic guard"): reads `pages` / `components` / `lib` / `App.tsx` / `main.tsx` as raw text (Vite `import.meta.glob`, same pattern as the H2 physical-class guard), strips `//` and `/* */` comments, excludes `lib/i18n.tsx`, strips the allowed `ج.م` literal, and fails on any remaining Arabic letter (U+0600–U+06FF). A new hardcoded Arabic string breaks the suite the moment it is added. (Implementation note: the scan regex has no `/g` flag — `RegExp.test` with `/g` is stateful via `lastIndex` and would skip lines after a match.)

**Key parity** is verified by script (not yet a test): `ar` and `en` key sets must be identical with no duplicates within either table. Current state: **506 / 506, identical, 0 duplicates.**

## Tests

**Updated test (it asserted the old gap — updated to the i18n key, as the task rules allow):** `src/__tests__/rtl-h2.test.tsx`, direction-toggle test — it previously asserted the Dashboard heading stays Arabic in English mode (documented H2 known gap). It now asserts heading `Dashboard` in EN and `لوحة التحكم` in AR, no Arabic heading in EN mode, no English heading in AR mode, and the sidebar nav accessible name `Main menu` / `القائمة الرئيسية` per language.

**New test file** `src/__tests__/step9-localization.test.tsx` (5 tests):

1. The hardcoded-Arabic guard test above.
2. Render tests (owner login via the existing App/fetch-mock pattern; empty pages mocked for `/students`, `/homework`, `/learning-materials`, `/groups`, `/finance/arrears`, `/fees`, `/notifications/unread-count`): Dashboard, Students, Homework, Lessons — toggle to English and assert the English title + subtitle appear and the Arabic title does not; toggle back and assert the Arabic title appears and the English one does not. Assertions are on specific headings/text, not whole-body text, because the mocked user's name (`مالك المنظمة`) is Arabic user data rendered in the header.

**Results (real runs, this step):**

- `npx tsc -b --noEmit` — clean.
- `npm run build` — passes (Vite build, PWA precache 27 entries).
- **Full frontend suite: 97 passed / 0 failed, 14 files** (baseline 92/92 in 13 files; +5 new tests in the new file). Two failures appeared mid-step in `notifications-reports.test.tsx` (fee lines asserted `مدفوع`/`متبقي` without `ال`, while the first replacement rendered `المدفوع`/`المتبقي`); fixed by adding the `paidBare` / `remainingBare` keys so the Arabic rendering is byte-identical — the tests were **not** edited.
- **Backend: not run — backend code untouched, no DB change, no migration.** (Baseline from Step 8: 409 passed / 1 pre-existing skip.)

## Incidents during the step (for the record)

- The idempotent replacement scripts re-applied import/hook lines on re-runs (the old string is a substring of the new one), producing duplicate imports and duplicate `const { t } = useLang()` lines; fixed by a dedupe pass and `tsc` now clean. The scripts in `/tmp/step9_replace*.py` are scratch, not part of the repo.
- A key collision was caught by the parity check (`pickStudent` duplicated a Reports key) and renamed to `pickStudentPlaceholder`; a second collision (`createOrgBtn` / `addBranchBtn` / `addMemberBtn` already existed from earlier work) was caught the same way.
- `fmt` was widened to accept `null`/`undefined` values after `tsc` flagged `mine.grade: number | null` in the graded-score templates.
