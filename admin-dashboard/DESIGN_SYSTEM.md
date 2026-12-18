# BE BRAND Design System — Visual DNA (Batch F Wave 1, Dec 16 2026)

Approved target: `phase35-dec16/batchF-dna-mockups/` (Brain Gate PASS,
tag `brain-spec-f-dna-pass`). This document is the Wave 1 foundation:
tokens, typography, iconography, density, RTL/bidi, role worlds.
Motion system, 5-states per route and micro-interactions are Wave 2;
onboarding/trust/micro-copy overhaul is Wave 3.

## Measured routes (W1.1)

Counted from the actual router (`src/App.tsx`, `<Route path=...>`):
**39 routes = 38 named + 1 catch-all (`*`)**. Not assumed.

| # | Route | # | Route | # | Route |
|---|---|---|---|---|---|
| 1 | `/login` | 14 | `/homework` | 27 | `/students/import` |
| 2 | `/o/:slug/login` | 15 | `/lessons` | 28 | `/whatsapp` |
| 3 | `/o/:slug` | 16 | `/watch/:materialId` | 29 | `/leaderboard` |
| 4 | `/apply` | 17 | `/finance` | 30 | `/branches` |
| 5 | `/invite/:token` | 18 | `/reports` | 31 | `/exports` |
| 6 | `/reset` | 19 | `/revision` | 32 | `/exams/:examId/take` |
| 7 | `/reset-password` | 20 | `/smart` | 33 | `/exams/:examId/results` |
| 8 | `/` (role home) | 21 | `/platform` | 34 | `/my-results` |
| 9 | `/students` | 22 | `/subscription` | 35 | `/identity` |
| 10 | `/groups` | 23 | `/organizations` | 36 | `/payment-methods` |
| 11 | `/attendance` | 24 | `/notifications` | 37 | `/profile` |
| 12 | `/calendar` | 25 | `/attendance/scan` | 38 | `/groups/print` |
| 13 | `/exams` | 26 | `/exams/editor` | 39 | `*` (not found) |

## Role worlds (W1.7) — 7 roles → 4 visual worlds (Option A)

| World | Roles | Palette (dark → light) | Mood |
|---|---|---|---|
| parent | PARENT | Navy/Slate `#06141B → #CCD0CF` | calm, enter → see → leave |
| student | STUDENT | Purple/Cream `#190019 → #FBE4D8` | playful, age-appropriate |
| staff | ORGANIZATION_OWNER, ADMIN, ASSISTANT, TEACHER | Green Mono `#051F20 → #DAF1DE` | premium workday |
| super | SUPER_ADMIN | Dark Navy `#021024 → #C1E8FF` | command center |

Staff differentiation is **role badge + dock items + content scope**,
never colour. **Money amounts are owner-only**: ADMIN, ASSISTANT and
TEACHER never see amounts (standing rule; backend 403 + UI hidden).
Assistant home is task-scoped. Student/parent see only their own fee.

Shell sets `data-world` per role; every surface resolves through
`--w-*` world tokens, so all 39 routes inherit the world. Deep
per-screen polish beyond shell/home/shared components is Wave 2/3.

## Tokens (W1.2)

Single colour source: `src/design/tokens.css` (OKLCH values, approved
hex in comments) + `src/design/tokens.ts` (TS mirror for tests and
the identity colour-picker default). **Zero raw hex** in app code
outside those files — guarded by `src/__tests__/palette.test.ts`.

Scoped exception (honest PARTIAL): `src/motion/**` legacy presets
still carry **819 hex occurrences in 412 files** (5 legacy blue
values). Wave 2 owns the motion-token migration; the guard counts
and caps the exception so it can only shrink.

Each world defines surface/border/text tokens
(`--w-bg, --w-surface, --w-tint, --w-text, --w-muted, --w-line,
--w-primary, --w-primary-deep, --w-accent, --w-hero-grad, --w-dock-*,
--w-glass`) in light **and** dark (`html[data-theme="dark"]` parity;
SUPER is dark by design in both themes).

Semantic colours — meaning only, **never a role accent**, always
icon + text + shade (never colour alone):
success `#047857`, warning `#B45309`, error `#DC2626`, info `#0369A1`,
each with a tint background and a strong text variant.

### Contrast (WCAG AA, recomputed in tests)

Every text/background pair actually used is ≥ 4.5:1. The full table
lives in `CONTRAST_PAIRS` (`src/design/tokens.ts`) and is asserted
by recomputation in `palette.test.ts`. Examples: parent text on bg
17.05, student primary on surface 10.89, staff muted on surface
5.66, super muted on card 7.45, white on error 4.83. Staff palette
step 4 (`#3E8E7E`, 3.91:1 on white) is large-text/icon only; body
muted text uses the derived AA step `#2F7264`.

## Typography (W1.3)

- Alexandria (Arabic) + Outfit (Latin/numbers), **self-hosted**
  variable woff2 (`public/fonts/`, `src/design/fonts.css`), weights
  400–700 only, precached for offline. No Google Fonts request.
- Scale: 12 / 14 / 16 / 18 / 24 / 32 / 40; hero KPI 38px (36–39
  accepted for the single hero number).
- Arabic body line-height ≥ 1.6; headings 1.35; Arabic
  letter-spacing 0. `tabular-nums` everywhere (money tables align).
- `font-extrabold`/`font-black` utilities resolve to 700 so only
  {400, 500, 600, 700} ever render.

## Iconography (W1.4)

- **Lucide only** (+ the BE BRAND "B" mark). Guard proves zero other
  icon libraries. Sizes {16, 20, 24, 32}; stroke 1.5 uniform;
  icon–label gap 8px.
- Circular icon badges ≥ **44px** strictly (`.icon-badge`, 52px
  `.icon-badge-lg`) — fixes the mockups' 43–45px compression note.
- Directional icons flip in RTL (`.icon-flip`); non-directional
  icons never flip.

## Density (W1.5)

8pt main grid, 4pt micro. Card min-height 72px (`.card-dna`, radius
24), list row ≥ 56px (`.row-dna`, radius 20), header 56px
(`.app-header`), tap targets ≥ 48px (owner rule), primary CTAs in
the thumb zone. Floating detached dock (one style, all roles;
4 items, teacher/owner/admin 5 with More) never covers content:
`--dock-total` clearance + safe-area, proven in screenshots.

## RTL / bidi (W1.6)

- Arabic RTL default, English LTR toggle; both directions tested.
- Free-text inputs/textareas and displayed free text: `dir="auto"`.
  Phone/email/URL/numbers/money: LTR-isolated (`dir="ltr"`, `<bdi>`,
  `.bidi-isolate`). Western numerals via central formatters only.
- Per-route checklist: all 39 measured routes inherit shell RTL,
  dock, header and token surfaces; home + shell are screenshot-
  verified AR+EN in Wave 1. Deep per-route RTL/state audit is
  Wave 2 (F4/F6) — stated honestly, not claimed here.

## DNA rules (do / don't)

Do: card-on-card (white/dark-navy cards on tinted world bg, radius
20–24, subtle shadow) · bold KPI numbers with muted labels ·
circular icon badges · gradient hero + big white number + badge ·
floating detached dock · BE BRAND + B mark in every header ·
simplified Fusha copy · clean realistic names in screenshots.

Don't: glass anywhere except the **search bar** (teacher/owner/
super only; parent/student/admin/assistant have no glass) ·
semantic colour as decoration/accent · raw hex outside tokens ·
emoji as icons · mascot · equal-weight AI-template card grids ·
money amounts for any staff role except the owner.

## Wave 2a (Dec 16 2026): motion tokens, micro-interactions, five states

- Motion tokens: `--bb-dur-150/250/350`, `--bb-ease-enter` (ease-out),
  `--bb-ease-exit` (ease-in) in `src/design/tokens.css`. Transform/opacity
  only. `prefers-reduced-motion` global kill-switch in `index.css`
  (proven by Playwright `emulateMedia`, e2e/wave2a.spec.ts).
- Micro-interactions (`src/components/micro.tsx`, wired in resource +
  public screens): press scale 0.97 + shadow collapse 150ms (all
  `.btn/.tile/.row-card/.chip`), success checkmark draw + green pulse,
  error shake 3px×2 + red halo 250ms, inline button spinner,
  `navigator.vibrate(10)` haptic on destructive (silent fallback),
  RTL-mirrored swipe row action, pull-to-refresh on resource lists.
  RTL slide-in from right (`.slide-in`), LTR mirrored.
- Motion library colours: zero hex in `src/motion/**` (W2.1, cap guard
  819→567→315→63→0 in palette.test.ts); presets use per-world
  `--motion-accent/deep/tint/ink` tokens.
- Five states: shared `EmptyState` (F4b teaching: 48px
  `--icon-empty-size` icon, 18px semibold title, what/why/next body,
  one CTA), `ErrorState` (message + retry), `PageSkeleton` in
  `src/components/states.tsx`, used via `States` on data routes.
  Edge: shell offline banner, skeleton for slow, Guard permission
  screen. Audit: 39 routes × 5 states = 195 cells below.

### Five-states audit table (41 × 5 = 205 cells; Wave 2c added /collection + /audit-logs)

| # | Route | Loading | Empty | Error | Success | Edge (offline/slow/permission) |
|---|---|---|---|---|---|---|
| 1 | `/login` | ✓ busy btn+Spinner | N/A form, no list | ✓ shake notice | ✓ navigate home / TOTP step | ✓ offline→form error msg; slow=busy state; permission N/A public |
| 2 | `/o/:slug/login` | ✓ busy btn+Spinner | N/A form | ✓ shake notice | ✓ navigate home | ✓ same as /login |
| 3 | `/o/:slug` | ✓ States SK | ✓ TE no-groups | ✓ ER+retry | ✓ WhatsApp CTA | ✓ offline→ER; slow=SK; public N/A permission |
| 4 | `/apply` | ✓ busy btn+Spinner | N/A form | ✓ notice | ✓ success notice | ✓ offline→notice; slow=busy |
| 5 | `/invite/:token` | ✓ States SK | N/A form (invite errors distinct) | ✓ ER/notice 404/410 | ✓ success state | ✓ expired/used/invalid distinct; offline→ER |
| 6 | `/reset` | ✓ busy btn | N/A form | ✓ notice | ✓ conditional success copy (no-mint honest) | ✓ offline→notice |
| 7 | `/reset-password` | ✓ busy btn | N/A form | ✓ notice | ✓ success→login | ✓ expired/used token refused |
| 8 | `/` | ✓ Guard SK + finance States SK | ✓ content-card honest empty rows | ✓ ER (finance) + GuardError | ✓ live data cards | ✓ OB offline; slow=SK; role worlds |
| 9 | `/students` | ✓ SK (States) | ✓ TE +CTA/search-copy | ✓ ER+retry | ✓ NT+SuccessCheck | ✓ OB offline, slow=SK, GD permission |
| 10 | `/groups` | ✓ SK (States) | ✓ TE +CTA/search-copy | ✓ ER+retry | ✓ NT+SuccessCheck | ✓ OB offline, slow=SK, GD permission |
| 11 | `/exams` | ✓ SK (States) | ✓ TE +CTA/search-copy | ✓ ER+retry | ✓ NT+SuccessCheck | ✓ OB offline, slow=SK, GD permission |
| 12 | `/homework` | ✓ SK (States) | ✓ TE +CTA/search-copy | ✓ ER+retry | ✓ NT+SuccessCheck | ✓ OB offline, slow=SK, GD permission |
| 13 | `/lessons` | ✓ SK (States) | ✓ TE +CTA/search-copy | ✓ ER+retry | ✓ NT+SuccessCheck | ✓ OB offline, slow=SK, GD permission |
| 14 | `/finance` | ✓ SK (States) | ✓ TE +CTA/search-copy | ✓ ER+retry | ✓ NT+SuccessCheck | ✓ OB offline, slow=SK, GD permission |
| 15 | `/reports` | ✓ SK (States) | ✓ TE +CTA/search-copy | ✓ ER+retry | ✓ NT+SuccessCheck | ✓ OB offline, slow=SK, GD permission |
| 16 | `/revision` | ✓ SK (States) | ✓ TE +CTA/search-copy | ✓ ER+retry | ✓ NT+SuccessCheck | ✓ OB offline, slow=SK, GD permission |
| 17 | `/notifications` | ✓ SK (States) | ✓ TE +CTA/search-copy | ✓ ER+retry | ✓ NT+SuccessCheck | ✓ OB offline, slow=SK, GD permission |
| 18 | `/attendance` | ✓ States SK | ✓ States TE (no groups/day) | ✓ ER+retry | ✓ NT save success | ✓ OB+GD; slow=SK |
| 19 | `/calendar` | ✓ States SK | ✓ States TE (no events today) | ✓ ER+retry | ✓ events timeline | ✓ OB; slow=SK |
| 20 | `/watch/:materialId` | ✓ States SK | N/A single lesson | ✓ ER+retry | ✓ video/link plays | ✓ offline→ER; permission=Guard |
| 21 | `/smart` | ✓ States SK | ✓ TE/rows honest | ✓ ER+retry | ✓ digest rows | ✓ OB+GD |
| 22 | `/platform` | ✓ States SK | ✓ States TE (no trials) | ✓ ER+retry | ✓ approve/reject NT | ✓ GD SUPER only; OB |
| 23 | `/subscription` | ✓ static coming-soon (no fetch) | N/A honest coming-soon | N/A no fetch (zero-call test) | N/A no purchase (D-018) | ✓ GD owner/admin |
| 24 | `/organizations` | ✓ States SK | ✓ States TE (no members) | ✓ ER+retry | ✓ NT save | ✓ OB+GD |
| 25 | `/attendance/scan` | ✓ camera start state | N/A scanner | ✓ camera-denied msg | ✓ scan success NT | ✓ permission=camera denied handled; GD staff |
| 26 | `/exams/editor` | ✓ States SK (edit load) | ✓ editor empty state + add-question CTA | ✓ inline validation + notice | ✓ save/publish NT | ✓ OB+GD; publish validation |
| 27 | `/groups/print` | ✓ States SK | ✓ States TE (no group selected) | ✓ ER+retry | ✓ print sheet | ✓ OB+GD |
| 28 | `/students/import` | ✓ busy btn | N/A upload form | ✓ row-error report | ✓ import result NT | ✓ OB+GD owner/admin |
| 29 | `/whatsapp` | ✓ States SK | ✓ TE no templates | ✓ ER+retry + NT | ✓ connect/test NT | ✓ OB+GD; addon review=2c |
| 30 | `/leaderboard` | ✓ States SK | ✓ States TE (no champions) | ✓ ER+retry | ✓ ranked list | ✓ OB |
| 31 | `/branches` | ✓ States/Resource SK | ✓ TE | ✓ ER+retry | ✓ NT save | ✓ OB+GD |
| 32 | `/exports` | ✓ busy btn | N/A actions screen | ✓ NT error | ✓ download/2FA NT | ✓ OB+GD; 2FA states |
| 33 | `/exams/:examId/take` | ✓ States SK | ✓ States TE (no questions) | ✓ ER+retry | ✓ submit→result NT | ✓ draft/future 403 hidden; OB |
| 34 | `/exams/:examId/results` | ✓ States SK | ✓ States TE (no results) | ✓ ER+retry | ✓ grade entry NT | ✓ IDOR 403; OB+GD |
| 35 | `/my-results` | ✓ States SK | ✓ States TE (no results) | ✓ ER+retry | ✓ results list | ✓ own/linked only; OB |
| 36 | `/identity` | ✓ States SK | N/A form | ✓ NT error | ✓ NT save success | ✓ OB+GD |
| 37 | `/payment-methods` | ✓ States SK | N/A form | ✓ NT error | ✓ NT save success | ✓ owner only GD; OB |
| 38 | `/profile` | ✓ States SK | N/A form | ✓ NT error | ✓ NT save success | ✓ OB |
| 39 | `/collection` | ✓ States SK | ✓ States TE (no payments / no arrears) | ✓ ER+retry | ✓ receipt dialog + PDF download | ✓ owner-only GD; amounts owner-only backend |
| 40 | `/audit-logs` | ✓ States SK | ✓ States TE (no operations) | ✓ ER+retry | ✓ before/after rows | ✓ owner-only GD; admin redacted backend |
| 41 | `* (NotFound)` | ✓ static | N/A | ✓ 404 page + home link | N/A | ✓ unknown route edge itself |

## Wave 2b — interactions, error recovery, width regression

- **Tap ≥48px everywhere** (owner rule): automated Playwright audit
  over home/students/calendar/exam-editor counts every visible
  button/link/input/select/tab/menuitem; checkbox/radio measured by
  wrapping label; sr-only skip link excluded (expands on focus).
  Result: 100 targets per language, 0 violations.
- **Progressive disclosure (F5b):** primary action in the row,
  secondary/destructive in the keyboard-navigable "..." menu
  (`components/menu.tsx`: arrows/Home/End/Escape+refocus), details
  in the drawer. Exam editor edit mode: primary save + menu.
  Publish/schedule disabled with empty title + inline reason.
- **Error recovery (F7b):** `lib/errors.ts` classifies network /
  timeout / server / validation / permission from status +
  backend `message_key`; every error state shows what happened,
  why, and a specific fix button. Timeout is distinct from network
  in the API client. Partial-save copy claims only real counts.
- **Width regression (W2.10):** ratio thresholds — form inputs
  ≥90% of container, key elements ≥50%, skeleton ≥90%, chips/
  day-strip/avatar ≥48px. The old 100%→10% bug (ratio 0.10) fails
  by construction. AR + EN.
- **Parent fee row:** `/me/children` returns real `fee_status` +
  totals for the parent's own linked children only; UI shows the
  remaining amount, and no row when there are no fees.

## Wave 2c — trust screens + sticky bar

- **W2.11 Audit log** (`/audit-logs`, owner-only route): actor name,
  action label (never raw code), timestamp, before/after (fee amount,
  role change); filters entity type, actor, date range. Backend
  contract kept: ADMIN may read with amounts redacted, teacher/
  assistant/student/parent 403, cross-org 403.
- **W2.12 Collection** (`/collection`, owner-only): history with
  group/method/status/date filters, receipt dialog + real
  downloadable PDF (canvas-shaped Arabic/English embedded in a
  minimal PDF, no library), arrears tab distinguishing
  unpaid/partial/overdue sorted by balance desc.
- **W2.13 Sticky bar**: `scroll-margin-top/bottom` on all
  input/select/textarea so a focused field and its label clear the
  sticky action bar and dock.
- **W2.6 deep screens re-verified**: admin/parity/deep/attendance/
  calendar/public/resources — no raw hex in pages/components, no
  sub-48px interactive targets found (decorative 40/44px discs are
  aria-hidden spans, not controls), F7b error states threaded in 2b.
