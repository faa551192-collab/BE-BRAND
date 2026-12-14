#!/usr/bin/env bash
# Full local gate after every phase (owner Dec 14: full automation +
# full system check after each phase, approvals batched).
# Usage: scripts/gate.sh [--e2e] [--skip-backend-tests]
set -euo pipefail
cd "$(dirname "$0")/.."

E2E=0
SKIP_BACKEND_TESTS=0
for arg in "$@"; do
  case "$arg" in
    --e2e) E2E=1 ;;
    --skip-backend-tests) SKIP_BACKEND_TESTS=1 ;;
    *) echo "unknown arg: $arg" >&2; exit 2 ;;
  esac
done

echo "== backend: ruff =="
(cd backend && venv/bin/ruff check app tests scripts)
echo "== backend: mypy =="
(cd backend && venv/bin/mypy app)
if [ "$SKIP_BACKEND_TESTS" -eq 0 ]; then
  echo "== backend: pytest (needs local Postgres test DB; see backend/tests/conftest.py) =="
  if command -v pg_isready >/dev/null 2>&1 && ! pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1; then
    echo "Postgres not accepting connections on 127.0.0.1:5432 — start it first (service postgresql start)" >&2
    exit 1
  fi
  (cd backend && venv/bin/pytest -q -p no:cacheprovider)
fi

echo "== frontend: lint =="
(cd admin-dashboard && npm run lint)
echo "== frontend: typecheck =="
(cd admin-dashboard && npm run typecheck)
echo "== frontend: tests =="
(cd admin-dashboard && npm test -- --reporter=dot)
echo "== frontend: build =="
(cd admin-dashboard && npm run build)
if [ "$E2E" -eq 1 ]; then
  echo "== frontend: e2e =="
  (cd admin-dashboard && npm run test:e2e)
fi

echo "GATE PASS"
