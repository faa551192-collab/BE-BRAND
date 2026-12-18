# Real-device measurement plan — INP + PWA install (owner's phone)

Status: **NOT_MEASURED.** Nothing in this document is a measurement.
Headless numbers from the VM (worst INP 136ms in the last local run)
are a comparison baseline only; they do not prove anything about the
owner's phone, network, or the live build. This plan is executed at
"break-the-system" time, on the owner's Android phone, against the
live candidate build.

## What is measured

1. **INP (Interaction to Next Paint)** per interaction: time from tap
   to the next painted frame showing the response. Acceptance gate:
   **INP < 200ms** for every measured interaction (worst run counts,
   not the average).
2. **PWA install**: install prompt/menu entry, home-screen icon,
   standalone launch (no browser chrome), offline behaviour, and
   update behaviour after a new deploy.

## Prerequisites (before touching the phone)

- The candidate build is **live** on the production frontend URL and
  `scripts/live_smoke.py` passes with its build marker. Measuring an
  older live build measures the wrong thing — record the marker.
- Synthetic QA accounts only (one per role tested). No real student
  data on the device during measurement.
- Phone: owner's Android, Chrome updated, battery above 50%, other
  heavy apps closed, screen brightness normal. Record: device model,
  Android version, Chrome version.
- Two network passes: (a) home Wi-Fi, (b) mobile data (4G). Record
  which pass each run belongs to. No VPN.
- Clear site data once before pass (a) so first-load and install are
  measured cold; do not clear between runs inside a pass.

## Part 1 — PWA install (once per network pass a)

1. Open the live frontend URL in Chrome. Wait for full load.
2. Observe: does Chrome show an install prompt/banner? Screenshot it
   (or its absence after 30s of interaction).
3. If no prompt: Chrome menu (⋮) → look for "Install app" /
   "Add to Home screen". Record the exact label shown, or its absence.
4. Install. Check the home-screen icon and name; screenshot.
5. Launch from the icon: must open standalone (no address bar), land
   on login/home, Arabic RTL correct. Screenshot.
6. Log in with a synthetic owner account; confirm the role home loads.
7. Airplane mode ON → force-close the app → relaunch from icon.
   Expected: Arabic offline/connection-error screen with retry, **no
   blank white screen, no cached student data**. Screenshot.
8. Airplane mode OFF → tap retry → app recovers without reinstall.
9. Update behaviour (only if a newer deploy exists during the
   session): reload and record whether the new shell appears without
   manual cache clearing. If no newer deploy exists, mark
   update-behaviour **NOT_MEASURED** for this session.

Pass criteria: installable (prompt or menu), standalone launch,
offline screen as above, recovery on retry. Any blank white screen =
FAIL, stop and report before INP runs.

## Part 2 — INP interactions

True INP needs instrumentation; eyeballing "feels fast" is not INP.
Use one of these, in order of preference:

- **Method A (true INP, needs a computer once):** USB debugging on the
  phone → `chrome://inspect` on the computer → inspect the live tab →
  Performance panel, record while performing each interaction, read
  the interaction duration (Event Timing) per tap. Alternatively run
  the Event Timing snippet in the inspected console
  (`PerformanceObserver` on `event` entries,
  `durationThreshold: 16`) and read the worst duration per
  interaction — the same method as the headless baseline.
- **Method B (owner phone only, no computer):** screen-record each
  interaction and count frames between tap indicator and visible
  response. This is an approximation (frame-quantised, recording
  overhead) and must be labelled **approximate — not true INP** in the
  results. It can catch gross jank (>300ms) but cannot prove the
  <200ms gate.

Interactions (mirror the headless baseline so numbers are comparable),
3 runs each, worst run recorded:

| # | Interaction | Role |
|---|---|---|
| 1 | Bottom-nav → Students | Owner |
| 2 | Bottom-nav → Groups | Owner |
| 3 | Bottom-nav → Attendance | Owner |
| 4 | Bottom-nav → Home | Owner |
| 5 | Open global search | Owner |
| 6 | Type a 4-letter Arabic query in search | Owner |
| 7 | Open "add student" form | Owner |
| 8 | Submit a valid synthetic student (save) | Owner |
| 9 | Open a student profile from the list | Owner |
| 10 | Role-home first load after login | Teacher, Student, Parent (one run each) |

Rules: wait for the previous screen to fully settle before each tap;
first run after install includes lazy-chunk loading — keep it, label
it "cold", do not discard it; if a tap produces no visible response,
that run is a FAIL regardless of timing.

## Acceptance thresholds

| Result | Verdict |
|---|---|
| Every interaction worst-run INP < 200ms | PASS |
| Any interaction 200–500ms | Needs improvement — fix round before pilot |
| Any interaction > 500ms, or no visible response | FAIL |
| PWA: installable + standalone + offline screen + recovery | PASS (all four required) |

## Recording the result

Fill one row per interaction per network pass; attach screenshots and
the screen recording / Performance trace. Save under the phase
evidence folder with the build marker in the filename.

```text
Date/time (Cairo):        Build marker (live_smoke): 
Device / Android / Chrome: Network pass: Wi-Fi | 4G
Method: A (true INP) | B (approximate, frame-counted)

#  Interaction        Run1  Run2  Run3  Worst  Verdict
1  Nav → Students     ___   ___   ___   ___    PASS/FAIL
...
PWA install: prompt/menu/absent | standalone Y/N | offline screen Y/N | recovery Y/N
Notes / defects seen:
```

## Limits of this measurement (state them with any result)

- One device, one Chrome version, two networks: not a population
  metric (no field/CrUX data). A pass means "fast on the owner's
  phone", not "fast for every student".
- Synthetic data volume is far below a real centre (e.g. ~3,000
  students); list/search INP at real scale remains NOT_MEASURED until
  pilot data exists.
- Method B cannot prove the <200ms gate; only Method A numbers may be
  compared against it.
- INP covers tap-to-paint only; it says nothing about API latency on
  slow networks, which the 4G pass only samples anecdotally.
