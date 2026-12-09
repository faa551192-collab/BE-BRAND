/**
 * Playwright global setup (Phase H5) — seed one fresh org + owner +
 * students + group + fee through the REAL backend API, so the journeys
 * below drive the real app against real data (no mocks, no fixtures
 * baked into the tests).
 *
 * The seed is written to e2e/.seed.json (git-ignored; throwaway test
 * account on the TEST database only). The org slug/email carry a unique
 * suffix per run so re-runs never collide with old seed data.
 */
import { writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const API = process.env.E2E_API_URL ?? 'http://localhost:8001/api/v1'

interface Seed {
  apiUrl: string
  email: string
  password: string
  orgId: string
  groupId: string
  studentNames: string[]
  feeId: string
}

async function post(
  path: string,
  body: unknown,
  token?: string,
): Promise<{ status: number; json: any }> {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  })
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

async function globalSetup(): Promise<void> {
  const suffix = Date.now().toString(36)
  const email = `e2e-owner-${suffix}@example.com`
  const password = 'E2ePass123!'
  const orgName = `E2E Center ${suffix}`

  // Org creation needs a SUPER_ADMIN caller. The e2e super admin is a
  // fixed throwaway account on the TEST database only (same pattern as
  // the demo seed script): register it once, then just log in on later
  // runs — the register 401s when it already exists, which is fine.
  const adminEmail = 'e2e-admin@example.com'
  const adminPassword = 'E2eAdmin123!'
  const reg = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: adminEmail,
      password: adminPassword,
      full_name: 'E2E Admin',
      is_super_admin: true,
    }),
  })
  if (!reg.ok && reg.status !== 401) {
    throw new Error(`POST /auth/register (admin) → ${reg.status}: ${(await reg.text()).slice(0, 200)}`)
  }
  const { json: adminTokens } = await post('/auth/login', {
    email: adminEmail,
    password: adminPassword,
  })
  const adminToken: string = adminTokens.access_token

  // One call creates the org AND its owner account.
  const { json: org } = await post(
    '/organizations',
    {
      name: orgName,
      slug: `e2e-${suffix}`,
      owner_email: email,
      owner_password: password,
      owner_full_name: 'E2E Owner',
    },
    adminToken,
  )
  const orgId: string = org.id
  const { json: tokens } = await post('/auth/login', { email, password })
  const token: string = tokens.access_token
  const qs = `?organization_id=${orgId}`

  const studentNames = ['E2E Student One', 'E2E Student Two']
  const studentIds: string[] = []
  for (const full_name of studentNames) {
    const { json: s } = await post(`/students${qs}`, {
      full_name,
      grade_level: 'prep1',
    }, token)
    studentIds.push(s.id)
  }

  const { json: group } = await post(`/groups${qs}`, {
    name: 'E2E Group',
    grade_level: 'prep1',
  }, token)
  const groupId: string = group.id
  for (const student_id of studentIds) {
    await post(`/groups/${groupId}/enrollments${qs}`, { student_id }, token)
  }

  // 500 EGP fee (money is integer piasters: 50000) on the first student.
  const { json: fee } = await post(`/fees${qs}`, {
    student_id: studentIds[0],
    amount: 50000,
    description: 'E2E fee',
  }, token)

  const seed: Seed = {
    apiUrl: API,
    email,
    password,
    orgId,
    groupId,
    studentNames,
    feeId: fee.id,
  }
  writeFileSync(join(__dirname, '.seed.json'), JSON.stringify(seed, null, 2))
  console.log(`e2e seed: org ${orgId}, group ${groupId}, fee ${fee.id}`)
}

export default globalSetup
