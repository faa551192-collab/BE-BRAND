# PHASE H4 — Look & Motion (admin dashboard)

**Date:** 2026-12-09 (EET) — continuous-work protocol, NOT pushed.
**Baseline before H4:** backend 281 passed + 7 pre-existing skips; frontend 60/60; main bundle 342.12 kB / 105.85 kB gzip (H3).
**Result after H4:** backend 281 passed + 7 skips (unchanged — H4 touched no backend code); **frontend 67/67** (60 + 7 new); **tsc clean; `npm run build` passes**; main bundle **507.79 kB / 159.71 kB gzip**.

> Every technical term is explained in one line at its first use, per the owner's rule.

## What H4 is

- "shadcn/ui" = a set of ready-made interface components (dialog, menu, tabs) built on Radix primitives — copy-the-code components, not a heavy library.
- "Radix UI" = small open-source primitives that make dialogs/menus/tabs keyboard-accessible (focus trap, Escape to close, arrow-key navigation, `aria-selected`) without writing that logic by hand.
- "Design tokens" = named colors (`bg-surface`, `text-text`, `border-border`, `bg-accent`…) defined once in CSS, so light and dark mode are one class flip (`.dark` on `<html>`) instead of editing every page.
- "Sonner" = a tiny toast library: small pop-up confirmations ("تمت إضافة الطالب") that appear and disappear on their own.
- "Framer Motion" = an animation library for smooth movement — installed, measured, then **removed** (see the bundle section: it cost ~150 kB for a 0.2s fade).

## Libraries added (and why, one line each)

| Library | Version | Why it is needed |
|---|---|---|
| `@radix-ui/react-dialog` | 1.3.4 | Accessible modals (focus trap + Escape + overlay) for the 4 detail dialogs and the command palette |
| `@radix-ui/react-dropdown-menu` | 2.2.4 | Accessible menu (arrow keys, auto-close, focus return) for the notifications bell |
| `@radix-ui/react-tabs` | 1.2.4 | Accessible tabs (arrow keys + `aria-selected`) for the Notifications All/Unread filter |
| `sonner` | 2.0.8 | Toast confirmations instead of `alert()` pop-ups |
| `clsx` + `tailwind-merge` + `class-variance-authority` | 2.1.1 / 3.7.3 / 0.7.1 | `cn()` helper that merges Tailwind classes without conflicts — the standard shadcn/ui plumbing |

## What was done

- **Design tokens** (`src/index.css`): `@custom-variant dark` + semantic tokens in `@theme inline` (background, surface, surface-muted, border, text, muted, faint, accent, accent-strong, accent-soft, accent-soft-text, danger, danger-strong, danger-soft, success) with light values on `:root` and dark values on `.dark`; body and scrollbar use tokens. A pre-hydration script in `index.html` reads the saved theme before React mounts (no light flash).
- **Theme** (`src/lib/theme.tsx`): `ThemeProvider` — light / dark / system (follows the OS via `matchMedia`), saved in localStorage as `be-brand-theme`, `.dark` class on `<html>`. Header toggle button (Sun/Moon, aria-label الوضع الداكن / الوضع الفاتح). Guarded for jsdom, which has no `matchMedia`.
- **shadcn-style components** (`src/components/ui/dialog.tsx`, `dropdown-menu.tsx`, `tabs.tsx` + `src/lib/utils.ts` `cn()`): Radix wrappers with token classes and plain CSS transitions (no `tailwindcss-animate` — those classes don't exist in Tailwind v4 by default).
- **All shared UI tokenized** (`src/components/ui.tsx`): Card, Button, Input, Select, Field, Spinner, Skeleton, EmptyState, ErrorBox, PageHeader, Stat, Pagination.
- **Layout** (`src/components/Layout.tsx`): token classes everywhere; notification bell is now a Radix DropdownMenu (mark-read keeps the menu open via `preventDefault`; "view all" navigates to `/notifications`); theme toggle in the header; page transition is a CSS mount animation (see below).
- **4 page modals migrated to Radix Dialog**: Students, Groups, Exams, Finance (`{selected && <Dialog open …>}`; inner X buttons removed — DialogContent has its own Close).
- **CommandPalette migrated to Radix Dialog** (top-anchored, `hideClose`, sr-only title; Radix handles Esc + focus trap; the palette keeps its own arrow/Enter navigation).
- **Notifications filter migrated to Radix Tabs** (All / Unread, `aria-selected`, arrow keys).
- **Sonner toasts**: `<Toaster position="top-center" dir={dir} richColors closeButton />` in `App.tsx`; call sites replace `alert()` — Organizations create, Students create/update/delete, Notifications mark-all-read. Attendance/Finance keep their inline success banners (no double feedback).
- **Mechanical dark-mode class pass** (17 files: CommandPalette + 16 pages): slate/indigo/red classes → token classes. Deliberately kept: StudentHome brand gradient, Attendance status colors, dark overlays, watermark text.
- **Reduced motion**: `@media (prefers-reduced-motion: reduce)` in `index.css` collapses all CSS transitions/animations; the page-enter animation respects it automatically.
- **Page transition without Framer Motion**: the first build with Framer Motion measured main **661.18 kB / 213.36 kB gzip** (+93% vs H3) for a single 0.2s fade — excessive. Replaced with a plain CSS `@keyframes page-enter` (fade + 8px rise, 0.2s) on `<main key={pathname}>` and uninstalled Framer Motion. Final main: **507.79 kB / 159.71 kB gzip**.

## Bundle size — before / after

| | main JS | gzip |
|---|---|---|
| H3 baseline | 342.12 kB | 105.85 kB |
| H4 with Framer Motion (rejected) | 661.18 kB | 213.36 kB |
| **H4 final (Radix + Sonner, CSS motion)** | **507.79 kB** | **159.71 kB** |

Lazy chunks (unchanged shape): Students 261.39 kB / 75.44 kB gzip; Attendance 47.98 kB / 14.27 kB gzip; CSS 35.25 kB / 7.30 kB gzip. The +53.86 kB gzip vs H3 is the honest cost of the Radix primitives (dialog + menu + popper + focus management) and Sonner — the libraries the H4 plan requires. No further trimming was attempted: hand-rolling accessible dialogs/menus would risk worse keyboard/screen-reader behavior for a small saving.

## Real bug fixed in passing (H3 defect)

**Student creation was silently broken.** `Input`/`Select` were plain function components, so in React 18 the `ref` from react-hook-form's `register()` was dropped ("Warning: Function components cannot be given refs") — the form never tracked any typed value, and every valid create failed Zod validation with the English message `Invalid input: expected string, received undefined` (no POST, no visible Arabic error). Found by the new toast test. **Fix:** `Input` and `Select` are now `forwardRef` components in `src/components/ui.tsx` (`forwardRef` = the React way to pass a ref through a wrapper component to the real DOM element). The empty-submit validation test passed before because it only exercised the failure path. No H3 test covered a successful create — now the H4 toast test does.

## Tests

**New file** `src/__tests__/look-motion-h4.test.tsx` — 7 tests, all passing:

1. Dark toggle flips `.dark` on `<html>` and persists `be-brand-theme` in localStorage (dark → light).
2. OS dark preference is followed when nothing is saved.
3. OS light preference stays light.
4. Radix Dialog: student detail modal opens (`role="dialog"` + guardians section) and closes with Escape.
5. Radix Tabs: Notifications All/Unread tabs switch `data-state` active/inactive.
6. Sonner toast: creating a student shows `تمت إضافة الطالب`.
7. Reduced motion: the app renders when the OS prefers reduced motion.

**Baseline fixes needed before H4 could go green:** the pre-H4 suite ran 58/60 — the 2 failures were the known lazy-Students-page timing class (React Suspense hides the old tree while the 261 kB chunk loads; the default 1000ms `waitFor`/`findByText` timeout was too tight under parallel load). Fixed by raising the waits to 5000ms in `app.test.tsx` and `teacher-h3.test.tsx` — then 60/60.

**Test-environment findings (jsdom, not real-browser bugs):**

- `src/__tests__/setup.ts` now stubs `window.matchMedia` (jsdom has none); `theme.tsx` also guards it.
- `speed-h1.test.tsx` `openNotifications` helper: the bell menu now contains its own mark-all button and notification titles, so the old "wait for the mark-all button" step succeeded while still on the Dashboard. The helper now waits for the page-only subtitle `2 · غير مقروءة`.
- Tabs assertion: clicking a tab refetches the list, which replaces the Tabs subtree — the pre-click element reference goes stale (`isConnected: false`). The test re-queries the tab after the click. (Verified with a throwaway debug test: the fresh node is `data-state="active"`, `aria-selected="true"`.)
- Bell menuitem navigation verified directly: click → `pathname` becomes `/notifications`.

**Commands run (real output):**

```text
$ npx vitest run src/__tests__/look-motion-h4.test.tsx
  Tests  7 passed (7)

$ npx vitest run
  Test Files  9 passed (9)
  Tests  67 passed (67)

$ npx tsc -b --noEmit   → clean (TSC-OK)

$ npm run build
  dist/assets/index-BWuYIu2v.js  507.79 kB │ gzip: 159.71 kB
  (Students chunk 261.39 kB / 75.44 kB gzip; Attendance 47.98 kB / 14.27 kB gzip)

$ cd backend && pytest            (run Dec 9, ~05:42 EET, before H4)
  281 passed, 7 skipped
```

Backend was not re-run for H4 alone (no backend file changed); the full backend suite is re-run as part of the H5 verification below.

## CI fix verified (from the task brief)

CI run #213 failed on `tests/test_reliability.py::test_backup_and_restore_round_trip` (PermissionError — the file-upload API does not preserve the `+x` bit on `scripts/backup.sh`). The fix is present in the local tree: the test invokes the scripts via `["bash", str(REPO_ROOT / "scripts" / "backup.sh"), …]` (line 261) and `["bash", str(REPO_ROOT / "scripts" / "restore.sh"), …]` (line 298). It passed in the full backend run above (281 passed). `.github/workflows/ci.yml` was NOT touched.

## Files created / modified (local only — NOT pushed)

Created:

- `admin-dashboard/src/lib/utils.ts` — `cn()` helper
- `admin-dashboard/src/components/ui/dialog.tsx` — Radix Dialog wrapper
- `admin-dashboard/src/components/ui/dropdown-menu.tsx` — Radix DropdownMenu wrapper
- `admin-dashboard/src/components/ui/tabs.tsx` — Radix Tabs wrapper
- `admin-dashboard/src/lib/theme.tsx` — ThemeProvider (light/dark/system)
- `admin-dashboard/src/__tests__/look-motion-h4.test.tsx` — 7 H4 tests

Modified:

- `admin-dashboard/src/index.css` — design tokens, dark values, `.page-enter` animation, reduced-motion rule
- `admin-dashboard/index.html` — pre-hydration theme script
- `admin-dashboard/src/components/ui.tsx` — tokens everywhere + `forwardRef` Input/Select (the real bug fix)
- `admin-dashboard/src/components/Layout.tsx` — tokens, theme toggle, Radix bell menu, CSS page transition
- `admin-dashboard/src/App.tsx` — ThemeProvider + Sonner Toaster
- `admin-dashboard/src/pages/Students.tsx`, `Groups.tsx`, `Exams.tsx`, `Finance.tsx` — Radix Dialog modals + toasts
- `admin-dashboard/src/components/CommandPalette.tsx` — Radix Dialog
- `admin-dashboard/src/pages/Notifications.tsx` — Radix Tabs + toast
- `admin-dashboard/src/pages/Organizations.tsx` — toast instead of `alert()`
- `admin-dashboard/src/__tests__/setup.ts` — `matchMedia` stub
- `admin-dashboard/src/__tests__/app.test.tsx`, `teacher-h3.test.tsx` — longer lazy-page waits
- `admin-dashboard/src/__tests__/speed-h1.test.tsx` — `openNotifications` waits for the page, not the menu
- `admin-dashboard/package.json`, `package-lock.json` — Radix + Sonner + cn deps (Framer Motion installed then removed; net absent)
- 17 files in the mechanical dark-mode class pass (CommandPalette + 16 pages)

## Known limitations

- Page titles/subtitles are still hardcoded Arabic (H2 gap — nav and buttons translate, titles don't).
- The lazy-page timing flakiness class persists (waits raised to 5000ms; one full-suite run in H3 showed a single flaky failure of this class).
- Toast auto-dismiss timing is not asserted (only appearance).
- Framer Motion was evaluated and rejected on bundle cost; if richer motion (drag, layout animations) is ever wanted, re-measure it then.
