/**
 * Playwright global setup (Phase H5, fixed Phase 17 Step 10) — seed one
 * fresh org + owner + students + group + fee through the REAL backend
 * API, so the journeys below drive the real app against real data (no
 * mocks, no fixtures baked into the tests).
 *
 * The seed is written to e2e/.seed.json (git-ignored; throwaway test
 * account on the TEST database only). The org slug/email carry a unique
 * suffix per run so re-runs never collide with old seed data.
 *
 * Auth (Phase 17 Step 8, D-03): login returns NO token in the JSON
 * body — the access/refresh tokens travel only in httpOnly cookies.
 * This setup therefore keeps a cookie jar across its API calls and
 * sends the CSRF header on writes (cookie-authenticated writes
 * require it). The old code read `access_token` from the login JSON,
 * which is `undefined` since Step 8, so every seeded call 401'd.
 */
import { writeFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { seedHeaders } from './seed-headers'

const __dirname = dirname(fileURLToPath(import.meta.url))

const API = process.env.E2E_API_URL ?? `http://localhost:${process.env.E2E_BACKEND_PORT ?? 8001}/api/v1`

// Cookie names (see backend/app/cookies.py) — names, not secrets.
const CSRF_COOKIE = 'be-brand-csrf'
const CSRF_HEADER = 'X-CSRF-Token'

interface Seed {
  apiUrl: string
  email: string
  password: string
  orgId: string
  groupId: string
  studentNames: string[]
  feeId: string
  /** Wave 2A: one login per role (7 roles) for roles.spec.ts. */
  roles: Record<string, { identifier: string; password: string }>
}

/** Minimal cookie jar: Node fetch does not persist cookies itself. */
const jar = new Map<string, string>()

function storeCookies(res: Response): void {
  for (const raw of res.headers.getSetCookie()) {
    const [pair] = raw.split(';')
    const eq = pair.indexOf('=')
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim())
  }
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = seedHeaders()
  if (jar.size > 0) {
    headers.Cookie = [...jar.entries()]
      .map(([k, v]) => `${k}=${v}`)
      .join('; ')
  }
  const csrf = jar.get(CSRF_COOKIE)
  if (csrf) headers[CSRF_HEADER] = csrf
  return headers
}

async function post(
  path: string,
  body: unknown,
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify(body),
  })
  storeCookies(res)
  const text = await res.text()
  let json: any = null
  try {
    json = JSON.parse(text)
  } catch {
    /* non-JSON error body */
  }
  if (!res.ok) {
    throw new Error(`POST ${path} → ${res.status}: ${text.slice(0, 300)}`)
  }
  return { status: res.status, json }
}

async function login(email: string, password: string): Promise<void> {
  await post('/auth/login', { email, password })
  // Login sets the auth cookies; mint/confirm the CSRF token so the
  // writes below pass the Step 8 CSRF check. The endpoint also
  // returns the token in the body for clients that cannot read
  // cookies — the jar already holds it from the Set-Cookie header.
  const res = await fetch(`${API}/auth/csrf`, { headers: authHeaders() })
  storeCookies(res)
  if (!res.ok) {
    throw new Error(`GET /auth/csrf → ${res.status}`)
  }
}

async function globalSetup(): Promise<void> {
  const suffix = Date.now().toString(36)
  const email = `e2e-owner-${suffix}@example.com`
  const password = 'E2ePass123!'
  const orgName = 'مركز النور'

  // Org creation needs a SUPER_ADMIN caller. The e2e super admin is a
  // fixed throwaway account on the TEST database only (same pattern as
  // the demo seed script): register it once, then just log in on later
  // runs — the register 401s when it already exists, which is fine.
  const adminEmail = 'e2e-admin@example.com'
  const adminPassword = 'E2eAdmin123!'
  const reg = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: seedHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      email: adminEmail,
      password: adminPassword,
      full_name: 'أستاذة منى حسن',
      is_super_admin: true,
    }),
  })
  if (!reg.ok && reg.status !== 401) {
    throw new Error(`POST /auth/register (admin) → ${reg.status}: ${(await reg.text()).slice(0, 200)}`)
  }
  await login(adminEmail, adminPassword)

  // One call creates the org AND its owner account.
  const { json: org } = await post('/organizations', {
    name: orgName,
    slug: `e2e-${suffix}`,
    owner_email: email,
    owner_password: password,
    owner_full_name: 'أستاذ كريم سامي',
  })
  const orgId: string = org.id
  await login(email, password)
  const qs = `?organization_id=${orgId}`

  const studentNames = ['أحمد محمد', 'سارة علي']
  const studentIds: string[] = []
  for (const full_name of studentNames) {
    const { json: s } = await post(`/students${qs}`, {
      full_name,
      grade_level: 'prep1',
    })
    studentIds.push(s.id)
  }

  const { json: group } = await post(`/groups${qs}`, {
    name: 'مجموعة السبت',
    grade_level: 'prep1',
  })
  const groupId: string = group.id
  for (const student_id of studentIds) {
    await post(`/groups/${groupId}/enrollments${qs}`, { student_id })
  }

  // 500 EGP fee (money is integer piasters: 50000) on the first student.
  const { json: fee } = await post(`/fees${qs}`, {
    student_id: studentIds[0],
    amount: 50000,
    description: 'رسوم شهرية',
  })
  // Distinctive second fee for finance-visibility assertions.
  await post(`/fees${qs}`, {
    student_id: studentIds[1],
    amount: 888800,
    description: 'رسوم شهرية',
  })

  // Wave 2A: one member per remaining role, phone-first like real
  // accounts. Phones are suffix-unique per run so re-runs on the same
  // test DB never collide and link_demo_accounts (env-overridden
  // QA_*_PHONE) always sees exactly one shared org.
  const rolePassword = 'E2eRole123!'
  const phoneBase = `011${String(Date.now()).slice(-7)}`
  const memberDefs: [string, string, string | undefined][] = [
    ['ADMIN', `${phoneBase}1`, undefined],
    ['TEACHER', `${phoneBase}3`, undefined],
    ['ASSISTANT', `${phoneBase}4`, 'attendance'],
    ['STUDENT', `${phoneBase}5`, undefined],
    ['PARENT', `${phoneBase}6`, undefined],
  ]
  const roles: Seed['roles'] = {
    SUPER_ADMIN: { identifier: adminEmail, password: adminPassword },
    ORGANIZATION_OWNER: { identifier: email, password },
  }
  for (const [role, phone, assistant_job] of memberDefs) {
    await post(`/organizations/${orgId}/members`, {
      phone,
      role,
      password: rolePassword,
      full_name: ({ ADMIN: 'أستاذة هبة عمر', TEACHER: 'أستاذ عمر خالد', ASSISTANT: 'أستاذة سارة محمود', STUDENT: 'يوسف أحمد', PARENT: 'محمد أحمد' } as Record<string, string>)[role],
      ...(assistant_job ? { assistant_job } : {}),
    })
    roles[role] = { identifier: phone, password: rolePassword }
  }

  // Link the synthetic QA accounts to real records (student record +
  // enrollment, guardian link, teacher on group + schedule) through
  // the real backend script — the same one used for the demo org.
  // Only against an explicit test database: never guess a DATABASE_URL.
  const dbUrl = process.env.E2E_DATABASE_URL
  if (!dbUrl) {
    throw new Error(
      'Wave 2A e2e seed needs E2E_DATABASE_URL (temp test DB) for link_demo_accounts',
    )
  }
  const backendDir = join(__dirname, '..', '..', 'backend')
  const python = existsSync(join(backendDir, 'venv', 'bin', 'python'))
    ? join(backendDir, 'venv', 'bin', 'python')
    : 'python3'
  let linkOut: string
  try {
    linkOut = execFileSync(
      python,
      ['-m', 'scripts.link_demo_accounts', '--apply'],
      {
      cwd: backendDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        DATABASE_URL: dbUrl,
        DEMO_LINK_CONFIRM: 'yes',
        // Phones are stored normalized (+20…); the link script
        // compares User.phone verbatim, so pass the stored form.
        QA_STUDENT_PHONE: `+2${roles.STUDENT.identifier}`,
        QA_PARENT_PHONE: `+2${roles.PARENT.identifier}`,
        QA_TEACHER_PHONE: `+2${roles.TEACHER.identifier}`,
      },
      },
    )
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string }
    throw new Error(
      `link_demo_accounts failed: ${err.stdout ?? ''} ${err.stderr ?? ''}`,
      { cause: e },
    )
  }
  console.log(`link_demo_accounts: ${linkOut.trim().split('\n').join(' | ')}`)

  // Fee on the linked QA student (code 9999) so STUDENT/PARENT finance
  // visibility is assertable: 7,777 EGP, theirs and nobody else's.
  const listRes = await fetch(`${API}/students${qs}&per_page=50`, {
    headers: authHeaders(),
  })
  storeCookies(listRes)
  const list = (await listRes.json()) as { items?: { id: string; code?: string }[] }
  const qaStudent = (list.items ?? []).find((r) => r.code === '9999')
  if (!qaStudent) throw new Error('linked QA student (code 9999) not found after link')
  await post(`/fees${qs}`, {
    student_id: qaStudent.id,
    amount: 777700,
    description: 'رسوم شهرية',
  })

  const seed: Seed = {
    apiUrl: API,
    email,
    password,
    orgId,
    groupId,
    studentNames,
    feeId: fee.id,
    roles,
  }
  writeFileSync(join(__dirname, '.seed.json'), JSON.stringify(seed, null, 2))
  console.log(`e2e seed: org ${orgId}, group ${groupId}, fee ${fee.id}`)
}

export default globalSetup
