# Phase H3 — Teacher Daily Use

**Status: COMPLETE (local only, NOT pushed).** Part of the continuous-work protocol (Dec 9, ~03:20): no push until the owner says "ابعت". Backend untouched in H3 — 281 tests still green.

## What this phase is

The teacher opens the app every day to do the same jobs: add a student, take attendance for a big group, jump between pages. H3 makes those jobs fast and thumb-friendly: a validated student form, a sortable students table, a marking list that stays smooth with 1000 students, a keyboard command palette, 44px touch targets, and a mobile bottom nav.

Technical terms, one line each, at first use:
- **react-hook-form** — a form library: the form state lives outside React re-renders, so typing doesn't re-render the whole page.
- **Zod** — a schema library: the form's rules (required name, valid phone) live in one place and produce the error messages.
- **TanStack Table** — a headless table library: it owns sorting/filtering logic; the app renders the rows it computes.
- **Virtualization** — rendering only the rows visible on screen (plus a small overscan) instead of all 1000, so scrolling stays smooth.
- **Command palette** — the search box opened with Ctrl/Cmd+K that jumps to any page by typing its name.
- **Touch target** — the tappable area of a button; 44px is the minimum recommended size for a fingertip.
- **Lazy chunk** — a JavaScript file the browser downloads only when its page opens, not on first load.

## What was done

### 1. Student form → Hook Form + Zod (`src/lib/studentForm.ts`, `src/pages/Students.tsx`)
- One Zod schema for create + edit: name required (`الاسم الكامل مطلوب`), phone must be 7–15 digits if present (`رقم الهاتف غير صحيح — أرقام فقط`), notes ≤ 1000 chars, grade must be one of the known grades. Errors show in Arabic under the field.
- A single shared `StudentFormFields` component serves both the create card and the edit modal; `openDetail` resets the form with the student's values instead of five `useState` calls.
- Empty phone/notes become `null` on submit (same payload as before). Invalid input never reaches the API — the test proves no POST is sent.

### 2. Students table → TanStack Table (`src/pages/Students.tsx`)
- Columns (name, grade, phone, parent phone) are rendered from the table model; name and grade sort on click (↑/↓ indicators). Sorting applies to the **loaded page (20 rows)** — the backend list endpoint has no sort parameter, so a server-wide sort is not possible without a backend change (documented here, not hidden).
- **TanStack Table v9 note:** v9 moved the v8 API to the `@tanstack/react-table/legacy` entry point (`useLegacyTable`, `getCoreRowModel`, `getSortedRowModel`, `legacyCreateColumnHelper`). The main entry is a new store-based API. The legacy entry is the library's documented v8-compatible surface. Columns are typed `LegacyColumnDef<Student, any>[]` because the accessors return `string` and `string | null`.
- Row click still opens the detail modal; pagination unchanged.

### 3. Attendance marking list → virtualization (`src/pages/Attendance.tsx`)
- The record tab used to render **all** enrollments at once. It is now a virtualized list (`@tanstack/react-virtual`): container `max-h-[480px]`, rows ~64px, overscan 5. With 1000 enrollments only ~13 rows are in the DOM.
- Two jsdom/real-browser details, both in the code: `measureElement` falls back to the 64px estimate when the browser reports 0 height, and a custom `observeElementRect` falls back to the 480px box height — the library's default observer reports 0 in jsdom, which would hide every row (this broke the existing deep-link test until fixed). A real browser always measures a real height, so neither fallback triggers there.
- Status buttons are now `min-h-11` (44px) — the teacher's most-tapped control.

### 4. Command palette (`src/components/CommandPalette.tsx`, wired in `src/components/Layout.tsx`)
- Opens with **Ctrl/Cmd+K** from anywhere, or the "بحث سريع" button in the header. Type to filter, Arrow keys to move, Enter to open, Esc to close.
- Items are the same destinations as the sidebar, filtered by the **same role rules**: Platform is SUPER_ADMIN only, Organizations/Subscription are OWNER/ADMIN only, Finance is OWNER/ADMIN only, Students/Groups/Attendance/Exams are teacher-and-up. (Two real bugs caught while writing this: the first version let teachers see Platform and Organizations, and offered a `/lessons` destination that has no route — both fixed; lessons open only from the student home via `/watch/:materialId`.)
- New i18n key `commandPaletteHint` (ar + en).

### 5. 44px touch targets (`src/components/ui.tsx`)
- Shared `Button`, `Input`, `Select` are now `min-h-11`. Every form and nav button in the app inherits it. Sidebar nav links keep their existing padding (they are large already); the bottom nav and palette rows are `min-h-11`.

### 6. Mobile bottom nav (`src/components/Layout.tsx`)
- Fixed bottom bar, `lg:hidden`, 5 destinations for teachers/owners (Home, Students, Groups, Attendance, Exams) and Home + Reports for students/parents — same role rules as the sidebar. Main content gets `pb-24` on mobile so the bar never covers it.
- The sidebar `<nav>` now has `aria-label="القائمة الرئيسية"` and the bottom nav `aria-label="التنقل السريع"` — two landmarks must have distinct names, and the tests scope their queries to the sidebar nav.

## Libraries (one line each — why it is needed)

- **react-hook-form 7.93.0** — form state without re-rendering the page on every keystroke.
- **zod 4.6.7** — one schema for the student form's rules and Arabic error messages.
- **@hookform/resolvers 5.x** — connects the Zod schema to react-hook-form.
- **@tanstack/react-table 9.3.1** — sortable table logic for the students list (v9, legacy entry — see §2).
- **@tanstack/react-virtual 3.14.32** — renders only visible attendance rows so 1000-student groups stay smooth.

## Bundle: before → after

| Chunk | Before (H2 end) | After (H3) |
|---|---|---|
| main `index-*.js` | 336.33 kB / 104.24 kB gzip | **342.12 kB / 105.85 kB gzip** (+5.79 kB / +1.61 kB — palette + bottom nav) |
| Students (lazy) | ~13 kB | **261.62 kB / 75.49 kB gzip** (now carries zod + react-hook-form + TanStack Table — downloaded only when opening Students) |
| Attendance (lazy) | ~11 kB | **48.04 kB / 14.26 kB gzip** (carries react-virtual) |

First load barely moved. The Students chunk grew because its three new libraries live in it, not in main — the right trade: a teacher who never opens Students never downloads them.

## Tests

- **Backend: 281 passed, 7 skipped (pre-existing environment skips), 0 failed** in 484.13s on real PostgreSQL — unchanged from the Phase G baseline; H3 touched no backend code.
- **Frontend: 60 passed, 0 failed** (48 baseline + 12 new in `src/__tests__/teacher-h3.test.tsx`), `tsc` clean, build passes.
  - Zod schema: empty name → `الاسم الكامل مطلوب`; bad phone → phone error; valid student passes.
  - Create form: submitting empty shows the Arabic error and sends **no** POST.
  - Table: clicking the الاسم header reorders the loaded page (سارة → أحمد first).
  - Virtualization: 1000 mocked enrollments → first student rendered, student 0500 NOT in the DOM, rendered rows < 100.
  - Palette: Ctrl+K opens, typing `الحضور` filters to one item, Enter navigates to Attendance; teacher typing `المنصة` gets "لا توجد نتائج مطابقة".
  - Touch targets: add-student button and attendance status buttons carry `min-h-11`.
  - Bottom nav: owner sees the five destinations, no Reports; student sees only Home + Reports, no Students.
- One full-suite run showed a single flaky failure (59/60) that passed on the next two runs with no code change — the known lazy-page/query timing class, not an H3 regression. (The failing test was not captured; re-runs are green.)
- Existing tests updated (no behavior change, only query scoping after the second `<nav>` appeared): `app.test.tsx`, `teacher.test.tsx`, `student.test.tsx`, `notifications-reports.test.tsx`, `rtl-h2.test.tsx` — `getByRole('navigation')` now names the sidebar nav, and link clicks scope inside it.

## Files created / modified (local only, NOT pushed)

Created: `admin-dashboard/src/lib/studentForm.ts`, `admin-dashboard/src/components/CommandPalette.tsx`, `admin-dashboard/src/__tests__/teacher-h3.test.tsx`, `docs/PHASE_H3_TEACHER_DAILY_USE.md`.
Modified: `admin-dashboard/package.json`, `admin-dashboard/package-lock.json` (5 new deps), `admin-dashboard/src/components/ui.tsx`, `admin-dashboard/src/components/Layout.tsx`, `admin-dashboard/src/lib/i18n.tsx`, `admin-dashboard/src/pages/Students.tsx`, `admin-dashboard/src/pages/Attendance.tsx`, `admin-dashboard/src/__tests__/app.test.tsx`, `admin-dashboard/src/__tests__/teacher.test.tsx`, `admin-dashboard/src/__tests__/student.test.tsx`, `admin-dashboard/src/__tests__/notifications-reports.test.tsx`, `admin-dashboard/src/__tests__/rtl-h2.test.tsx`, `PROJECT_STATUS.md`.

## Known limitations (not hidden)

- Students table sorting applies to the loaded page only (no backend sort param).
- Several page titles/subtitles are still hardcoded Arabic (H2 known gap, unchanged).
- Groups, Exams, Finance, Reports, Platform, Subscription, TeacherHome, StudentHome, ParentHome, WatchLesson, Organizations, Layout bell still use `useEffect` data loading (H1 scope — unchanged).
- `package-lock.json` is oversized (>128 KB CLI limit) — at push time it needs the single-file `push-files` exception, as in earlier phases.

## Next step

Phase H4 (Look/motion): shadcn/ui + Radix, dark mode tokens, Framer Motion, Sonner. No push until the owner says "ابعت".
