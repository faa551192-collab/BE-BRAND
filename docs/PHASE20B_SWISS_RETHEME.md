# Phase 20B — Swiss Daylight Retheme (Teacher/Admin Only)

Workstream B of the combined Phase 20 step. Frontend-only retheme of
the teacher/admin experience. No backend change, no new feature, no
push to GitHub (merge + push happen on the owner's "ابعت").

## What changed

### Design tokens — `admin-dashboard/src/index.css`

The whole retheme rides on the existing CSS-variable token system, so
every teacher/admin surface flips at once (dashboard, Teacher Hub,
students, groups, finance, attendance, exams, homework, lessons,
reports, settings, navigation, shared buttons/cards/inputs/tables/
dialogs — all of them use token classes, so no per-page edits were
needed for color).

Light (default) — "Swiss Daylight":

| Token | Before | After |
|---|---|---|
| `--background` | `#f8fafc` (cool slate) | `#f5f2eb` (warm cream) |
| `--surface` | `#ffffff` | `#ffffff` (unchanged) |
| `--surface-muted` | `#f1f5f9` | `#efeadf` (warm cream tint) |
| `--border` | `#e2e8f0` | `#e2ddd1` (warm stone) |
| `--text` | `#0f172a` | `#111111` |
| `--muted` | `#64748b` | `#5b564a` (warm grey-brown) |
| `--faint` | `#64748b` | `#8a8375` |
| `--accent` | `#4f46e5` indigo | `#e8112d` Be Brand red |
| `--accent-strong` | `#4338ca` | `#b30d24` |
| `--accent-soft` | `#eef2ff` | `#fcecef` (pale red tint) |
| `--accent-soft-text` | `#4338ca` | `#a30b20` |
| `--danger` / `--success` | unchanged | red/green are status semantics, not the accent |

Dark variant (theme toggle still works for teacher/admin): warm
charcoal instead of slate-blue — background `#171512`, surface
`#221f1b`, border `#3a352d`, text `#f5f2eb`, accent `#ff4d61`
(brighter red so it stays readable on dark), accent-strong
`#e8112d`, accent-soft `#331014`, accent-soft-text `#ff8a96`.

Red `#e8112d` is now the SOLE accent in teacher/admin, light and
dark. The old indigo (`#4f46e5` / `#818cf8` / `#6366f1` / `#4338ca`)
appears nowhere in code any more — only in one comment in
`index.css` that documents the removal.

### Spacing — "more breathing room" (owner: live UI text looks cramped)

Also in `index.css`, scoped to a new `.admin-daylight` class so the
change cannot leak into student screens or the login page (see
"Student screens" below):

- Base line-height `1.65` on the admin shell (was Tailwind's `1.5`).
- Page container: top padding `2rem` (`2.5rem` on desktop), side
  padding `1.5rem` (`2rem` ≥640px). Mobile bottom padding untouched
  (`pb-24` stays, for the bottom nav).
- Vertical rhythm: `space-y-3` → `1.25rem`, `space-y-4` → `1.5rem`,
  `space-y-6` → `2rem`, `space-y-1` → `0.375rem`.
- Gaps: `gap-3` → `1rem`, `gap-4` → `1.375rem` (grids, filter rows,
  card headers). Tight `gap-1`/`gap-2` icon gaps left alone.
- Section spacing: `mb-4` → `1.5rem`, `mt-6` → `2rem`.
- Shared controls (via `ui-*` marker classes, see below): buttons
  `min-height 3rem`, padding `0.75rem 1.375rem`; inputs/selects/
  textareas `min-height 3rem`, padding `0.75rem 1rem`; field labels
  `margin-bottom 0.5rem`; dropdown items `0.75rem 1rem`; dialog
  `padding 2rem`, `gap 1.25rem`.
- Cards/tables: `p-4` cards → `1.5rem`, `p-5` cards → `1.75rem`;
  `px-4 py-3` table cells (Students, Groups) and pagination →
  `1rem 1.25rem`.
- Shell: header padding `0.875rem 1.25rem`; sidebar nav links
  `0.75rem 1rem`.

All spacing overrides use logical properties (`padding-inline`,
`margin-block-start`) and beat Tailwind's single-class utilities on
specificity (two classes vs one), so they work identically in RTL
(default) and LTR. No markup in the 14 teacher/admin pages was
touched for spacing.

### Scope switch — `admin-dashboard/src/components/Layout.tsx`

The Layout root div now renders `student-cinema` for STUDENT/PARENT
roles (unchanged branch) and `admin-daylight` for everyone else. That
one class is what scopes both the spacing layer and nothing else —
colors come from the tokens, which the cinema scope overrides.

### Shared components — marker classes only, no visual change by themselves

- `components/ui.tsx`: `Card` → `ui-card`, `Button` → `ui-button`,
  `Input`/`Select`/`Textarea` → `ui-input`, `Field` label →
  `ui-field-label`. (Also updated two stale comments that said
  "indigo".)
- `components/ui/dialog.tsx`: dialog content → `ui-dialog`.
- `components/ui/dropdown-menu.tsx`: menu item → `ui-menu-item`.

### Auth spinner — `admin-dashboard/src/lib/auth.tsx`

`ProtectedRoute` loading spinner was the last indigo in code:
`border-indigo-200 border-t-indigo-600` → token-based
`border-accent/20 border-t-accent` (brand red in both scopes).

### PWA chrome — `admin-dashboard/vite.config.ts`

Manifest `theme_color` `#4f46e5` → `#f5f2eb` and `background_color`
`#ffffff` → `#f5f2eb`, so the installed-app chrome matches the
daylight theme instead of indigo.

## Student screens — untouched, verified

- `StudentHome.tsx`, `ParentHome.tsx`, `WatchLesson.tsx`,
  `Login.tsx`: not edited. Their cinema look comes from hardcoded
  `bg-[#101012]` heroes plus the `.student-cinema` token block in
  `index.css`, which was NOT edited (only its comment wording).
- `StudentHome`/`ParentHome` render outside `Layout` entirely, so
  they never see `.admin-daylight`. `Login` also renders outside
  `Layout`. `WatchLesson` and student `Reports` render inside
  `Layout` under the unchanged `student-cinema` branch.
- New tests (`src/__tests__/phase20b.test.tsx`) prove at runtime:
  teacher shell has `.admin-daylight` and no `.student-cinema`;
  student shell (at `/reports`) has `.student-cinema` and no
  `.admin-daylight`; plus static guards on the token values and the
  untouched cinema block.
- Existing student tests (`student.test.tsx`, `look-motion-h4`,
  `rtl-h2`, `phase19`) all still pass in the full suite.

## What was deliberately NOT changed

- Heritage green/gold: not introduced anywhere. It stays a future
  white-label theme option only, never the default.
- Status colors (green success, amber warning, emerald, rose): kept.
  They are status semantics, not the accent; the brief only removes
  blue and makes red the sole accent.
- `bg-slate-900/40` scrims (mobile-sidebar overlay, dialog overlay):
  kept. Slate-900 is a neutral near-black scrim, not a blue accent;
  changing it would alter the dialog/sidebar look for students too
  (shared components).
- No new libraries. No gradients, no stock imagery, no plastic
  templates — the retheme is tokens + spacing only.

## RTL / LTR

RTL default + LTR toggle both covered: all new CSS uses logical
properties; the existing `rtl-h2` direction test passes, and the
full suite passes in both directions (the suite runs RTL by default
and `rtl-h2` flips to LTR and back).

## Verification (all run in this copy, 2026-12-10)

| Check | Before | After |
|---|---|---|
| Vitest (full suite) | 129 passed / 18 files | **132 passed / 19 files** (3 new Phase 20B tests) |
| `tsc -b --noEmit` | clean | clean |
| `npm run build` | OK | OK |
| Main JS bundle | 742,618 B (gzip 225.06 kB) | 742,710 B (gzip 224,732 B) |
| CSS bundle | 50,286 B | 51,415 B (gzip 9,851 B) |
| New libraries | — | none (bundle delta ≈ +92 B JS, +1,129 B CSS) |

Bundle delta is the one-word class change in `Layout` plus the
spacing layer in CSS — no dependency was added.

## Files created / modified (relative to the copy root)

Modified:

- `admin-dashboard/src/index.css` — Swiss Daylight tokens (light +
  dark), `.admin-daylight` spacing layer, cinema comment wording.
- `admin-dashboard/src/components/Layout.tsx` — root div:
  `student-cinema` for students/parents, `admin-daylight` otherwise.
- `admin-dashboard/src/components/ui.tsx` — `ui-*` marker classes
  on Card/Button/Input/Select/Textarea/Field; stale "indigo" comments
  fixed.
- `admin-dashboard/src/components/ui/dialog.tsx` — `ui-dialog`
  marker on dialog content.
- `admin-dashboard/src/components/ui/dropdown-menu.tsx` —
  `ui-menu-item` marker on menu items.
- `admin-dashboard/src/lib/auth.tsx` — loading spinner indigo →
  accent tokens.
- `admin-dashboard/vite.config.ts` — PWA `theme_color` /
  `background_color` indigo → cream `#f5f2eb`.

Created:

- `admin-dashboard/src/__tests__/phase20b.test.tsx` — 3 tests: scope
  switch (teacher + student) and token/static guards.
- `docs/PHASE20B_SWISS_RETHEME.md` — this file.

Not touched: any backend file, migration, or backend test; any
student/parent/login page; any other workstream's scope.

## Honest notes / open items

- Visual check was code-level + test-level only: this environment
  has no live-browser screenshot step, so the cream/red/spacing
  result has not been eyeballed in a real browser. The tokens and
  overrides are in the built CSS (verified: `#f5f2eb` and
  `admin-daylight` present in `dist/assets/*.css`, `student-cinema`
  still present) — a quick visual pass on the live Railway preview
  after merge is still worth doing.
- The spacing layer overrides Tailwind utilities by specificity
  inside `.admin-daylight`. That is deliberate and documented in
  `index.css`, but if a future page needs tighter spacing it must
  either use a different utility or add an explicit override — it
  cannot just use `space-y-4`/`p-4` and expect the old size.
- Dark mode for teacher/admin is kept and rethemed warm; if the
  owner later decides teacher/admin should be light-only, deleting
  the `.dark` block is a one-line follow-up — the toggle would then
  need removing from the header too.

## Addendum — plan price in EGP, not piasters (bug fix, Dec 10)

### The bug
The Platform page's new-plan form asked for "السعر الشهري
(بالبياستر)" and sent the typed number straight through as
`price_monthly_piasters`. The owner typed 250 meaning 250 EGP and
got a 2.50 EGP plan (250 piasters). The plans table already
displayed prices correctly ("130 ج.م"), so only the input side
was wrong.

### The fix
Money entry/display in the admin UI now uses clear EGP numbers
(جنيه) everywhere a human types or reads a price; conversion to
integer piasters happens only at the API boundary (×100 on send,
÷100 on display). The backend is untouched — money stays integer
piasters there, and no stored data changed.

Changed:
- `admin-dashboard/src/pages/Platform.tsx` — the new-plan form
  state is now `price_monthly_egp`; on create it sends
  `price_monthly_piasters: Math.round(EGP × 100)`. The label is
  `t.priceMonthlyEgp`. The plans table display code (already
  `formatEgp`) was left alone.
- `admin-dashboard/src/lib/i18n.tsx` — key renamed
  `priceMonthlyPiasters` → `priceMonthlyEgp`: "السعر الشهري
  (جنيه)" / "Monthly price (EGP)". No "بياستر" string remains
  anywhere in `admin-dashboard/src` outside test fixtures.
- `admin-dashboard/src/__tests__/platform-plan-price.test.tsx`
  (new, 3 tests) — typing 250 sends
  `"price_monthly_piasters":25000`; a 25000-piaster plan displays
  as "250 ج.م" (and "EGP 250" in English/LTR); the page contains
  no "بياستر"/"piasters" text in either direction.

### Audit of the other admin money inputs (all already correct)
- Org pricing editor (`pages/Subscription.tsx`) — drafts in EGP,
  ÷100 on load, `Math.round(EGP × 100)` on save; labels "(ج.م)".
- Fee creation (`pages/Finance.tsx`, `feeAmountEgp`) and payment
  entry (`payAmountEgp`, incl. the refund prefill `amount / 100`)
  — both entered in EGP with ×100 at the API boundary, labels
  "المبلغ (جنيه)". No change needed.
- `pages/Groups.tsx` has no money input. Dashboard / Teacher Hub /
  Platform stats are display-only via `formatEgp` (÷100). No
  change needed.

### Verification
- New tests: 3/3 pass.
- Full frontend Vitest suite (final run, after both fixes):
  136 passed / 3 failed out of 139 (21 files). The 3 failures are
  pre-existing parallel-load flakes unrelated to either fix
  (`homework` lists/creates/grades, `speed-h1` optimistic
  mark-all-read, `step9-localization` Students heading); each of
  them passed when re-run in isolation, and the baseline before
  these fixes showed the same 1–2 flaky failures varying run to
  run (130–131 passed out of 132).
- `tsc --noEmit`: clean. `npm run build`: OK.

## Addendum — mobile header / bottom-nav overflow at 360px (bug fix, Dec 10)

### The bug
On a narrow phone (~360px) the whole page scrolled sideways and
content was cut off at the edges (title cut, stat cards cut, bottom
nav labels overlapping/cut). Root cause was the global header in
`components/Layout.tsx`: one non-wrapping flex row held hamburger +
search + bell + theme + "English" language button + logout button
with the full "تسجيل الخروج" text — together wider than 360px, so
the header overflowed and the page gained horizontal scroll. The
Platform stats grid (`grid-cols-1 sm:2 lg:4`) and the tables
(`overflow-x-auto`) were fine. The bottom nav's longest label,
"الامتحانات والدرجات", also crowded its 7-item row at 360px.

### The fix
Changed:
- `admin-dashboard/src/components/Layout.tsx`
  - Header, mobile only (`<sm`): logout is icon-only — the text
    sits in a `<span className="hidden sm:inline">`, the button
    keeps `aria-label={t.logout}` so the name survives for screen
    readers and tests. Search / theme / language buttons use
    compact padding (`px-2`, `sm:px-3`; language also `text-xs`
    below `sm`). The actions container and the org-name/org-select
    flex children got `min-w-0` so they shrink/truncate instead of
    forcing overflow; icon buttons got `shrink-0`. Desktop is
    byte-identical in behavior (same classes at `sm` and up).
  - Safety net: the root shell div got `overflow-x-clip`, so a
    header overflow can never make the whole page scroll sideways
    again. (`clip`, not `hidden`, so the sticky header keeps
    working — `hidden` would create a scroll container.)
  - Bottom nav: the exams item uses a new short label
    (`t.examsShort`) — "الامتحانات" / "Exams" — bottom nav only;
    the sidebar keeps the full "الامتحانات والدرجات" /
    "Exams & Grades". Label spans got `max-w-full` so `truncate`
    actually constrains them inside their flex item.
- `admin-dashboard/src/lib/i18n.tsx` — new key `examsShort` in
  both locales ("الامتحانات" / "Exams").
- `admin-dashboard/src/__tests__/mobile-overflow.test.tsx` (new,
  4 tests) — logout keeps its accessible name with the text hidden
  below `sm`; root shell has `overflow-x-clip` and the header
  actions row has `min-w-0`; bottom nav shows "الامتحانات" (never
  the long label) in RTL and "Exams" (never "Exams & Grades") in
  LTR, with truncating labels.
- `admin-dashboard/scripts/mobile-overflow-check.mjs` (new) — a
  real-browser rendered check: serves the production build with
  `vite preview`, logs in as SUPER_ADMIN against a
  route-intercepted mock API (no backend needed), and measures in
  Playwright Chromium at 360px and 1280px, RTL + LTR:
  `documentElement.scrollWidth` vs `innerWidth`, header width,
  page-title and bottom-nav-item bounding boxes, stat bounding
  boxes. Exits non-zero on any failure.

### Verification (real rendered check, not claimed)
`node scripts/mobile-overflow-check.mjs` — ALL CHECKS PASSED
(48 checks: 12 per viewport × 360px RTL, 360px LTR, 1280px RTL,
1280px LTR). At 360px: `scrollWidth = innerWidth = 360`, header
width/scrollWidth 360, title "المنصة" fully inside (left 237.7,
right 336), all 6 bottom-nav items inside the viewport, stats
inside. Same at 1280px (header 1024 within the content column
beside the 256px sidebar). Note: at 1280px the bottom nav is
hidden by design (`lg:hidden`), so its item checks there are
vacuous — the meaningful bottom-nav result is the 360px one.
- New tests: 4/4 pass (Vitest).
- Full frontend Vitest suite (final run, after both fixes):
  136 passed / 3 failed out of 139 (21 files). The 3 failures are
  pre-existing parallel-load flakes unrelated to this fix
  (`homework` lists/creates/grades, `speed-h1` optimistic
  mark-all-read, `step9-localization` Students heading) — each
  passed when re-run in isolation (and `teacher-h3`, which also
  flaked in an earlier run, passed 12/12 alone, including the
  bottom-nav test updated for the short label). The baseline
  before these fixes showed the same kind of failures (130–131
  passed out of 132, varying run to run).
- `tsc --noEmit`: clean. `npm run build`: OK.
