# Security Exceptions

## EX-001 — Pillow 13.0.0 (medium · ImageMath division)

- **Advisory:** CVE-2026-137940 / GHSA-rr9w-vmjp-9cg9
- **Severity:** Medium (CVSS 4.0 = 5.7, CVSS 3.1 = 4.7; Pillow classifies Low)
- **Type:** Division/modulo crash (SIGFPE) in `ImageMath` — no data leak, no code execution
- **Affected:** Pillow 13.0.0 (`backend/requirements.txt:27`, direct production dependency), function `PIL.ImageMath`
- **Fixed version:** 13.1.0 (expected 2027-01-02; not yet on PyPI as of 2026-12-22)
- **Dependency path:** direct runtime; user images are resized/re-encoded at one choke point, `backend/app/storage.py:86` (`from PIL import Image, ImageOps`)
- **Why not exploitable in our code:**
  * `ImageMath` is not imported or called anywhere in our code.
  * Grep proof (2026-12-22): `grep -rn "ImageMath" backend/app backend/tests admin-dashboard/src` → 0 hits, exit 1. The only PIL imports are `Image, ImageOps` in `backend/app/storage.py:86` and `Image` in `backend/tests/test_upload_cost_controls.py:9`.
  * Image path: upload → caller magic-bytes/type validation → resize/re-encode (no ImageMath, no eval, no arithmetic on image objects).
- **Compensating controls:**
  * Max upload size: images 2 MB, homework 10 MB (`KIND_MAX_BYTES` in `backend/app/storage.py`), plus a DB CHECK bounding any stored row at 10 MB
  * Magic-bytes validation by callers before storage
  * Whitelist of allowed formats: JPEG/PNG/WebP only (`_IMAGE_MIMES`)
  * No `ImageMath` usage anywhere
- **CI handling:** `pip-audit --ignore-vuln CVE-2026-137940` for this advisory only; all other advisories still fail CI. No global skip, no weakening of any other check.
- **Owner:** Muse (بقلظ)
- **Expiry:** 2027-01-05 (14 days from 2026-12-22; note: DeepSeek's verdict text wrote 2026-01-05, a typo — 14 days after approval is 2027-01-05)
- **Recheck cadence:** weekly
- **Upgrade trigger:** Pillow 13.1.0 release → immediate upgrade, remove the `--ignore-vuln` flag, and confirm `pip-audit` clean
- **Wave 3 ticket:** W3-SEC-PILLOW-UPGRADE
- **Review:** Brain Gate (DeepSeek) approved 2026-12-22, time-boxed documented exception; no new dependencies during the exception
