/**
 * Phase 23B API + parsers (§23 items 5-7, 9; Worker B).
 *
 * Contacts import: the web Contact Picker API exists only in some
 * browsers (Chrome on Android, secure context) — where it is absent
 * the honest fallback is a CSV/vCard file the teacher exported from
 * the phone. Either way rows go to the backend preview first
 * (validate + dedupe, creates nothing); import is a second,
 * explicit step.
 *
 * Scheduled messages: NO automatic WhatsApp send exists (needs
 * WhatsApp Business, step 7). At due time the teacher gets an
 * in-app notification + a ready wa.me link and sends manually.
 */
import { api, qs, API_URL } from './api'

export interface ContactRow {
  full_name: string
  grade_level?: string | null
  phone?: string | null
  parent_phone?: string | null
  code?: string | null
  notes?: string | null
}

export interface ContactPreviewRow extends ContactRow {
  index: number
  status: 'ready' | 'duplicate' | 'invalid'
  reasons: string[]
}

export interface ContactsPreview {
  rows: ContactPreviewRow[]
  counts: { ready: number; duplicate: number; invalid: number }
}

export interface ContactsImportResult extends ContactsPreview {
  created: number
  student_ids: string[]
}

export async function previewContacts(
  orgId: string,
  rows: ContactRow[],
  defaultGrade: string,
): Promise<ContactsPreview> {
  return api<ContactsPreview>(
    `/students/contacts/preview${qs({ organization_id: orgId })}`,
    { method: 'POST', body: { rows, default_grade_level: defaultGrade } },
  )
}

export async function importContacts(
  orgId: string,
  rows: ContactRow[],
  defaultGrade: string,
  groupId: string | null,
): Promise<ContactsImportResult> {
  return api<ContactsImportResult>(
    `/students/contacts/import${qs({ organization_id: orgId })}`,
    {
      method: 'POST',
      body: { rows, default_grade_level: defaultGrade, group_id: groupId },
    },
  )
}

// --- Contact Picker (where available) ---------------------------------------

interface PickerContact {
  name?: string[]
  tel?: string[]
}

interface ContactsManager {
  select: (
    properties: string[],
    options?: { multiple?: boolean },
  ) => Promise<PickerContact[]>
}

/** True only where the browser really supports picking contacts
 * (Chrome/Android + secure context today). Never faked. */
export function contactPickerAvailable(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'contacts' in navigator &&
    typeof (navigator as unknown as { contacts?: ContactsManager }).contacts?.select ===
      'function'
  )
}

export async function pickPhoneContacts(): Promise<ContactRow[]> {
  const manager = (navigator as unknown as { contacts: ContactsManager }).contacts
  const picked = await manager.select(['name', 'tel'], { multiple: true })
  return picked.map((c) => ({
    full_name: c.name?.[0] ?? '',
    phone: c.tel?.[0] ?? null,
    parent_phone: c.tel?.[1] ?? null,
  }))
}

// --- CSV / vCard fallback parsers (pure, unit-tested) ------------------------

function splitCsvLine(line: string): string[] {
  const cells: string[] = []
  let current = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"'
        i++
      } else if (ch === '"') {
        quoted = false
      } else {
        current += ch
      }
    } else if (ch === '"') {
      quoted = true
    } else if (ch === ',' || ch === ';') {
      cells.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  cells.push(current.trim())
  return cells
}

const HEADER_ALIASES: Record<string, keyof ContactRow> = {
  full_name: 'full_name',
  name: 'full_name',
  'الاسم': 'full_name',
  phone: 'phone',
  tel: 'phone',
  mobile: 'phone',
  'الهاتف': 'phone',
  'التليفون': 'phone',
  parent_phone: 'parent_phone',
  'هاتف ولي الأمر': 'parent_phone',
  grade_level: 'grade_level',
  grade: 'grade_level',
  code: 'code',
  'الكود': 'code',
  notes: 'notes',
}

/** Parse a contacts CSV. With a header row, columns are matched by
 * name (English/Arabic aliases); without one, columns are read as
 * name, phone, parent_phone, code. */
export function parseCsvContacts(text: string): ContactRow[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim())
  if (lines.length === 0) return []
  const first = splitCsvLine(lines[0]).map((c) => c.toLowerCase())
  const headerMap = first.map((h) => HEADER_ALIASES[h])
  const hasHeader = headerMap.some(Boolean)
  const rows: ContactRow[] = []
  for (const line of lines.slice(hasHeader ? 1 : 0)) {
    const cells = splitCsvLine(line)
    if (hasHeader) {
      const row: ContactRow = { full_name: '' }
      headerMap.forEach((key, i) => {
        if (key && cells[i]) row[key] = cells[i]
      })
      if (row.full_name || row.phone) rows.push(row)
    } else {
      rows.push({
        full_name: cells[0] ?? '',
        phone: cells[1] || null,
        parent_phone: cells[2] || null,
        code: cells[3] || null,
      })
    }
  }
  return rows
}

/** Parse a vCard (.vcf) export — FN + TEL lines, one card per
 * contact. Folded lines and params (TEL;TYPE=CELL:) are handled. */
export function parseVCardContacts(text: string): ContactRow[] {
  const unfolded = text.replace(/\r?\n[ \t]/g, '')
  const rows: ContactRow[] = []
  for (const card of unfolded.split(/BEGIN:VCARD/i).slice(1)) {
    const nameMatch = card.match(/^FN[^:]*:(.+)$/im)
    const tels = [...card.matchAll(/^TEL[^:]*:(.+)$/gim)].map((m) =>
      m[1].trim(),
    )
    const fullName = nameMatch ? nameMatch[1].trim() : ''
    if (!fullName && tels.length === 0) continue
    rows.push({
      full_name: fullName,
      phone: tels[0] ?? null,
      parent_phone: tels[1] ?? null,
    })
  }
  return rows
}

export function parseContactsFile(filename: string, text: string): ContactRow[] {
  return filename.toLowerCase().endsWith('.vcf')
    ? parseVCardContacts(text)
    : parseCsvContacts(text)
}

// --- Scheduled messages -------------------------------------------------------

export interface ScheduledMessage {
  id: string
  organization_id: string
  created_by: string
  group_id: string | null
  student_id: string | null
  recipient_phone: string | null
  title: string
  body: string
  send_at: string
  status: 'scheduled' | 'due' | 'sent' | 'cancelled'
  surfaced_at: string | null
  sent_at: string | null
  wa_link: string | null
  created_at: string
  updated_at: string
}

export async function listScheduledMessages(
  orgId: string,
): Promise<ScheduledMessage[]> {
  return api<ScheduledMessage[]>(
    `/scheduled-messages${qs({ organization_id: orgId })}`,
  )
}

export async function createScheduledMessage(
  orgId: string,
  payload: {
    title: string
    body: string
    send_at: string
    group_id: string | null
    student_id: string | null
    recipient_phone: string | null
  },
): Promise<ScheduledMessage> {
  return api<ScheduledMessage>(
    `/scheduled-messages${qs({ organization_id: orgId })}`,
    { method: 'POST', body: payload },
  )
}

export async function scheduledMessageAction(
  orgId: string,
  id: string,
  action: 'cancel' | 'mark-sent',
): Promise<ScheduledMessage> {
  return api<ScheduledMessage>(
    `/scheduled-messages/${id}/${action}${qs({ organization_id: orgId })}`,
    { method: 'POST' },
  )
}

// --- Cheating flags (flag only, never auto-punish) ----------------------------

export interface CheatingFlag {
  type: 'fast_answers' | 'identical_answers' | 'same_device'
  duration_seconds?: number
  threshold_seconds?: number
  question_count?: number
  peer_names?: (string | null)[]
}

export interface CheatingFlags {
  exam_id: string
  exam_title: string
  question_count: number
  thresholds: {
    fast_seconds_per_question: number
    min_questions: number
    same_device_min_students: number
  }
  flagged: { student_id: string; student_name: string | null; flags: CheatingFlag[] }[]
  action: string
}

export async function getCheatingFlags(
  orgId: string,
  examId: string,
): Promise<CheatingFlags> {
  return api<CheatingFlags>(
    `/exams/${examId}/cheating-flags${qs({ organization_id: orgId })}`,
  )
}

/** Stable per-device id for same-device flags. A random id kept in
 * localStorage; the server stores only its SHA-256 hash. */
export function deviceFingerprint(): string {
  const KEY = 'be-brand-device-id'
  try {
    let id = localStorage.getItem(KEY)
    if (!id) {
      id =
        typeof crypto !== 'undefined' && 'randomUUID' in crypto
          ? crypto.randomUUID()
          : `dev-${Date.now()}-${Math.random().toString(36).slice(2)}`
      localStorage.setItem(KEY, id)
    }
    return id
  } catch {
    return 'unknown-device'
  }
}

// --- Org Excel export -----------------------------------------------------------

/** Download the full org export. A plain <a href> cannot send the
 * CSRF/cookie dance cross-origin, so fetch the blob with credentials
 * and save it — same pattern as other file downloads. */
export async function downloadOrgExport(orgId: string): Promise<void> {
  // GET download: cookie auth only, no CSRF header needed (CSRF
  // guards writes). Deliberately no api.ts CSRF-helper dependency.
  const res = await fetch(
    `${API_URL}/org-export.xlsx${qs({ organization_id: orgId })}`,
    { credentials: 'include' },
  )
  if (!res.ok) {
    throw new Error(`export failed (${res.status})`)
  }
  const blob = await res.blob()
  const disposition = res.headers.get('content-disposition') ?? ''
  const match = disposition.match(/filename="([^"]+)"/)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = match?.[1] ?? 'org-export.xlsx'
  a.click()
  URL.revokeObjectURL(url)
}
