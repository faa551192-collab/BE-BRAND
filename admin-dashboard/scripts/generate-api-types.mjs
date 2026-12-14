#!/usr/bin/env node
/**
 * OpenAPI contract codegen (Phase B, Dec 14 2026 — review item C2).
 *
 * Generates src/lib/api-types.generated.ts from the BACKEND's OpenAPI
 * schema, fully offline: it imports the FastAPI app in Python (no
 * server, no network, no database — dummy env vars, the engine is
 * lazy) and feeds app.openapi() to openapi-typescript.
 *
 * Why: src/lib/types.ts is ~958 lines of hand-written types that
 * "mirror" the backend. A renamed FastAPI field used to drift
 * silently. The generated file is the contract of record; manual
 * types stay (no big rewrite) but CI runs `--check`, so any backend
 * contract change that isn't regenerated fails the build loudly.
 *
 * Usage:
 *   npm run generate:api-types   # rewrite the generated file
 *   npm run check:api-types      # exit 1 if committed file is stale
 *
 * Python resolution: $PYTHON, else backend/venv/bin/python, else
 * python3 (CI installs backend deps into the system Python).
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import openapiTS, { astToString } from 'openapi-typescript'

const __dirname = dirname(fileURLToPath(import.meta.url))
const dashboardDir = join(__dirname, '..')
const backendDir = join(dashboardDir, '..', 'backend')
const outPath = join(dashboardDir, 'src', 'lib', 'api-types.generated.ts')
const checkOnly = process.argv.includes('--check')

function pythonBin() {
  if (process.env.PYTHON) return process.env.PYTHON
  const venv = join(backendDir, 'venv', 'bin', 'python')
  return existsSync(venv) ? venv : 'python3'
}

// sort_keys=True: stable, alphabetical output so contract diffs in
// review show only real changes, never dict-ordering noise.
const dumpScript = `
import json, os, sys
os.environ.setdefault("APP_ENVIRONMENT", "development")
os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://codegen:codegen@localhost:5432/codegen")
os.environ.setdefault("JWT_SECRET_KEY", "codegen-only-not-a-secret")
sys.path.insert(0, ${JSON.stringify(backendDir)})
from app.main import app
json.dump(app.openapi(), sys.stdout, sort_keys=True)
`

const raw = execFileSync(pythonBin(), ['-c', dumpScript], {
  cwd: backendDir,
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
  env: {
    ...process.env,
    // Force (not setdefault) isolation from any local backend/.env:
    // codegen must never depend on, or leak, real configuration.
    APP_ENVIRONMENT: 'development',
    DATABASE_URL: 'postgresql+asyncpg://codegen:codegen@localhost:5432/codegen',
    JWT_SECRET_KEY: 'codegen-only-not-a-secret',
  },
})
const schema = JSON.parse(raw)
const pathCount = Object.keys(schema.paths ?? {}).length
const schemaCount = Object.keys(schema.components?.schemas ?? {}).length

const ast = await openapiTS(schema)
const banner = `/**
 * GENERATED FILE — DO NOT EDIT BY HAND.
 *
 * Source: backend FastAPI OpenAPI schema (${pathCount} paths, ${schemaCount} schemas),
 * generated offline by scripts/generate-api-types.mjs.
 * Regenerate after any backend contract change:
 *   cd admin-dashboard && npm run generate:api-types
 * CI enforces freshness via: npm run check:api-types
 *
 * Manual types in ./types.ts remain the app's working types; this
 * file is the contract of record they must not drift from. New code
 * should prefer types from here (components['schemas'][...]).
 */

`
const contents = banner + astToString(ast)

if (checkOnly) {
  const current = existsSync(outPath) ? readFileSync(outPath, 'utf8') : ''
  if (current !== contents) {
    console.error(
      'api-types.generated.ts is STALE vs the backend OpenAPI contract.\n' +
        'Run: cd admin-dashboard && npm run generate:api-types\n' +
        'then review the diff — it is a real frontend/backend contract change.',
    )
    process.exit(1)
  }
  console.log(
    `api-types.generated.ts up to date (${pathCount} paths, ${schemaCount} schemas).`,
  )
} else {
  writeFileSync(outPath, contents)
  console.log(
    `Wrote src/lib/api-types.generated.ts (${pathCount} paths, ${schemaCount} schemas, ${contents.split('\n').length} lines).`,
  )
}
