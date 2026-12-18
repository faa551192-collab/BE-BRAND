# Documentation index — BE BRAND SaaS

Every document below is mandatory. A document must describe only what exists;
anything unimplemented is marked `NOT VERIFIED` / `NOT STARTED` inside the file.

| Document | Owning phase | Status |
|---|---|---|
| PHASE0_AUDIT.md | 0 | Done (2026-12-07) |
| PRODUCT_REQUIREMENTS.md | 1 | Approved by owner 2026-12-07 |
| BUSINESS_MODEL.md | 1 | Not started |
| SYSTEM_ARCHITECTURE.md | 2 | Approved by owner 2026-12-07 |
| DATABASE_SCHEMA.md | 2 | Approved by owner 2026-12-07 |
| API_SPECIFICATION.md | 2 | Approved by owner 2026-12-07 |
| SECURITY_REQUIREMENTS.md | 2 | Approved by owner 2026-12-07 |
| THREAT_MODEL.md | 2 | Approved by owner 2026-12-07 |
| RBAC_MATRIX.md | 2 | Approved by owner 2026-12-07 |
| TEST_STRATEGY.md | 2 | Approved by owner 2026-12-07 |
| PHASE3_FOUNDATION.md | 3 | Done (2026-12-07) — real commands, results, test output |
| TEST_RESULTS.md | 3+ | Not started (filled per phase, real results only) |
| DEPLOYMENT_GUIDE.md | 16 | Not started |
| BACKUP_AND_RECOVERY.md | 16 | Not started |
| USER_GUIDE.md | 10+ | Not started |
| CHANGELOG.md | 3+ | Not started |
| KNOWN_ISSUES.md | 3+ | Not started (defects live here + Defect Register) |
| DECISION_LOG.md | 1+ | Started — 9 decisions recorded (Phases 1–2) |
| RELEASE_CHECKLIST.md | 15–16 | Not started |
| RUNBOOK.md | Ops | Current — health, deploy, backup/restore, incidents, limits |
| ROLLBACK_PLAN.md | Ops | Current — code/migration/restore rollback, drill NOT_MEASURED |
| ENVIRONMENT_VARIABLES.md | Ops | Current — names only, never values |
| REAL_DEVICE_MEASUREMENT_PLAN.md | QA | Plan only — real-device INP/PWA NOT_MEASURED |

## Historical decisions (records, not proof of code)

These phases were approved in the project's earlier history. The old code is
**not available**; each phase must be re-verified when re-implemented:

- Foundation — approved
- Phase 2A Authentication / RBAC — approved
- Phase 3A-2 Archive and Ownership — approved
- Admin Dashboard Foundation — approved
- Phase 3A-4 Testing — approved
- Phase 3A-5 Teacher Studio Blueprint
- Phase 3A-6 Security and Ownership — closed/approved after fixing TOCTOU with `SELECT FOR UPDATE`
- Phase 3B Mobile Design System — approved
- Phase 3B-4 Architecture — approved
- Vertical Slice 1 Secret Door — implemented per reports

Nothing from the above is assumed to exist. Rebuilding starts from these
decisions as requirements, with fresh verification at each phase gate.
