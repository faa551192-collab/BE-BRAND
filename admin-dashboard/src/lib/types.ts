// Types mirror the backend response models exactly (see backend/app/routers/*).
// Money is integer piasters; marks are numbers (Decimal serialized as float).

import { formatMoney } from './format'
import type { Lang } from './i18n'

export type Role =
  | 'SUPER_ADMIN'
  | 'ORGANIZATION_OWNER'
  | 'ADMIN'
  | 'TEACHER'
  | 'ASSISTANT'
  | 'STUDENT'
  | 'PARENT'

export interface Membership {
  organization_id: string
  role: Role
  /** Phase 18: the ONE job an assistant account may do
   *  ('attendance' / 'grades' / 'fees' / 'all'); null otherwise. */
  assistant_job?: string | null
}

export interface Me {
  id: string
  email: string | null
  phone?: string | null
  full_name: string
  is_super_admin: boolean
  memberships: Membership[]
}

/** Phase 17 Step 8 (D-03): login/refresh return only
 *  `{ status: 'ok', expires_in: number }` — the tokens travel in
 *  httpOnly cookies and never appear in a JSON body, so there is no
 *  TokenPair type anymore. */
export interface SessionInfo {
  status: string
  expires_in: number
}

export interface Organization {
  id: string
  name: string
  slug: string
  phone: string | null
  address: string | null
  subscription_status: string
  settings: Record<string, unknown>
  // Phase 22B (white label): the org's own identity. logo_url is
  // the hosted link; logo_upload_path is the uploaded file, stored
  // durably (survives redeploys).
  logo_url: string | null
  logo_upload_path: string | null
  primary_color: string | null
  accent_color: string | null
  welcome_line: string | null
  signature_url: string | null
  signature_upload_path?: string | null
  signature_name: string | null
  login_theme: string
  theme_preset: string | null
  landing_public: boolean
  is_brand_org: boolean
  public_links: Record<string, string>
}

export interface Member {
  user_id: string
  email: string | null
  phone?: string | null
  full_name: string
  role: Role
  /** Phase 18: the assistant's ONE job (null for other roles). */
  assistant_job?: string | null
  is_active?: boolean
  joined_at: string | null
}

/** Phase 17 Step 2: one physical location of an organization. */
export interface Branch {
  id: string
  organization_id: string
  name: string
  address: string | null
  phone: string | null
  is_active: boolean
  is_default: boolean
  created_at: string
  updated_at: string
}

export interface Page<T> {
  items: T[]
  total: number
  page: number
  per_page: number
}

export interface Student {
  id: string
  organization_id: string
  /** Phase 17 Step 2: the branch this student belongs to. */
  branch_id: string
  full_name: string
  phone: string | null
  parent_phone: string | null
  /** Phase 17 Step 3: consent for WhatsApp to parent_phone. */
  parent_whatsapp_opted_in?: boolean | null
  grade_level: string
  notes: string | null
  /** Phase 18: the teacher-assigned student code (unique per org). */
  code?: string | null
  /** Phase 20A: relative authenticated photo endpoint, or null. */
  photo_url?: string | null
  /** Phase 20A: set when the student is archived (hidden from the
   *  active list); null when active. */
  archived_at?: string | null
  /** Phase 20A: fee totals for the table's fee-status column.
   *  Null for callers who may not see money (teachers / non-fees
   *  assistants — Phase 13). fee_status: 'paid' | 'partial' |
   *  'unpaid' | 'none' (no fees at all). */
  fee_total_piasters?: number | null
  fee_paid_piasters?: number | null
  fee_remaining_piasters?: number | null
  fee_status?: string | null
  created_at: string
  updated_at: string
}

export interface Guardian {
  student_id: string
  parent_user_id: string
  parent_email: string | null
  parent_full_name: string | null
}

/** Phase 18: one real weekly schedule entry (weekday follows JS
 *  Date.getDay(): 0=Sunday..6=Saturday; times are "HH:MM"). */
export interface GroupSchedule {
  weekday: number
  start_time: string
  end_time: string | null
}

export interface Group {
  id: string
  organization_id: string
  /** Phase 17 Step 2: the branch this group meets at. */
  branch_id: string
  teacher_user_id: string | null
  name: string
  grade_level: string
  schedule_note: string | null
  student_count: number
  /** Phase 18: the real weekly schedule. */
  schedules?: GroupSchedule[]
  /** Phase 20A: the group's own per-student price override (null =
   *  org grade price), max students (null = unlimited), and the
   *  resolved per-student price the group actually charges. */
  price_piasters?: number | null
  capacity?: number | null
  effective_price_piasters?: number | null
  created_at: string
  updated_at: string
}

export interface Enrollment {
  group_id: string
  student_id: string
  full_name: string
  grade_level: string
  enrolled_at: string
}

export type AttendanceStatus = 'present' | 'absent' | 'late'

export interface AttendanceRecord {
  id: string
  organization_id: string
  group_id: string
  student_id: string
  student_name: string | null
  group_name: string | null
  session_date: string
  status: AttendanceStatus
  recorded_by: string
  created_at: string
  updated_at: string
}

export interface AttendanceSummaryRow {
  student_id: string
  full_name: string
  grade_level: string
  present: number
  absent: number
  late: number
  total: number
  rate: number | null
}

export interface Exam {
  id: string
  organization_id: string
  group_id: string | null
  group_name: string | null
  title: string
  total_marks: number
  exam_date: string | null
  /** Phase 19: 'manual' (default) | 'forms' (Google Forms link) | 'mcq' (built-in MCQ). */
  mode?: string
  forms_url?: string | null
  question_count?: number
  /** Phase 21C: 'exam' (regular, default) | 'revision' (revision quiz). */
  kind?: string
  created_at: string
  updated_at: string
}

export interface ExamResult {
  id: string
  organization_id: string
  exam_id: string
  student_id: string
  student_name: string | null
  marks: number
  total_marks: number
  percentage: number | null
  exam_date: string | null
  created_at: string
  updated_at: string
}

export interface GradeSummaryExamRow {
  exam_id: string
  title: string
  exam_date: string | null
  total_marks: number
  marks: number
  percentage: number | null
}

export interface GradeSummaryRow {
  student_id: string
  full_name: string
  grade_level: string
  exams_taken: number
  total_marks: number
  total_obtained: number
  average_percentage: number | null
  exams: GradeSummaryExamRow[]
}

export type FeeStatus = 'unpaid' | 'partial' | 'paid'

export interface Fee {
  id: string
  organization_id: string
  student_id: string
  student_name: string | null
  amount: number | null // integer piasters; null = hidden (supervision)
  currency: string
  due_date: string | null
  description: string | null
  status: FeeStatus
  paid: number | null // integer piasters
  /** Phase 20A: what was forgiven (waiver rows, not money in). */
  waived?: number | null
  balance: number | null // integer piasters
  created_at: string
  updated_at: string
}

export interface Payment {
  id: string
  organization_id: string
  fee_id: string
  student_id: string
  student_name: string | null
  amount: number | null // integer piasters (negative = reversal)
  currency: string
  method: string
  received_by: string
  received_at: string
  idempotency_key: string | null
  reversal_of: string | null
  created_at: string
  updated_at: string
}

export interface ArrearsRow {
  fee_id: string
  student_id: string
  student_name: string | null
  /** Phase 20A: for the one-tap WhatsApp reminder. */
  parent_phone?: string | null
  parent_whatsapp_opted_in?: boolean
  amount: number | null
  paid: number | null
  waived?: number | null
  balance: number | null
  due_date: string | null
  days_overdue: number | null
  status: string
}

export interface Arrears {
  items: ArrearsRow[]
  total: number
  total_outstanding: number | null
  page: number
  per_page: number
}

export interface CollectionHistory {
  items: Payment[]
  total: number
  total_collected: number | null
  page: number
  per_page: number
}

/** Phase 20A: one student's money inside a group summary. */
export interface GroupSummaryStudent {
  student_id: string
  full_name: string | null
  total_fees: number | null
  paid: number | null
  /** Phase 21B: what was forgiven (waiver rows, not money in). */
  waived?: number | null
  remaining: number | null
  status: string
}

export interface GroupSummaryMoney {
  expected_piasters: number | null
  collected_piasters: number | null
  remaining_piasters: number | null
  paid_students: number
  unpaid_students: number
  students: GroupSummaryStudent[]
}

/** Phase 20A: GET /groups/{id}/summary — the group on one click.
 *  `money` is null for callers who may not see money (teachers). */
export interface GroupSummary {
  group: Group
  student_count: number
  attendance_rate_pct: number | null
  attendance_total: number
  present: number
  absent: number
  late: number
  average_percentage: number | null
  exams_taken: number
  money: GroupSummaryMoney | null
}

/** Phase 20A: GET /fees/{id}/receipt — printable / WhatsApp receipt. */
export interface FeeReceipt {
  organization_name: string | null
  organization_phone: string | null
  student_id: string
  student_name: string | null
  parent_phone: string | null
  parent_whatsapp_opted_in: boolean
  fee: Fee
  payments: Payment[]
  issued_at: string
}

/** Phase 20A: GET /finance/monthly-summary. */
export interface MonthlySummaryGroup {
  group_id: string
  group_name: string
  collected_this_month_piasters: number
  expected_piasters: number
  collected_piasters: number
  remaining_piasters: number
}

export interface MonthlySummary {
  year: number
  month: number
  income_piasters: number
  total_expected_piasters: number
  total_collected_piasters: number
  total_remaining_piasters: number
  per_group: MonthlySummaryGroup[]
}

/** Money helpers: the API uses integer piasters everywhere.
 *  Conversion lives in lib/format.ts (the one formatting layer);
 *  re-exported here so existing imports keep working. */
export { piastersToEgp, egpToPiasters } from './format'

/**
 * Phase H2: delegates to the Intl-based formatter in lib/format.ts.
 * The `lang` parameter defaults to Arabic, so the 38 existing call
 * sites keep working unchanged; pages that already know the current
 * language pass it to render money correctly in English too.
 */
export function formatEgp(
  piasters: number | null | undefined,
  lang: Lang = 'ar',
): string {
  // Dec 12 payment privacy: null = amount hidden from supervision.
  if (piasters == null) return '—'
  return formatMoney(piasters, lang)
}

/** Phase 17 Step 7 (D-06): homework + submissions. Grades are
 * numbers out of the homework's total_marks. */
export interface Homework {
  id: string
  organization_id: string
  group_id: string
  group_name: string | null
  title: string
  description: string | null
  due_date: string | null
  total_marks: number
  /** Phase 23B (§23.8): null for students until the deadline
   * (server-enforced); has_model_answer only says one exists. */
  model_answer?: string | null
  has_model_answer?: boolean
  model_answer_available?: boolean
  model_answer_visible_at?: string | null
  created_by: string
  created_at: string
  updated_at: string
  /** Retention (Dec 12): the homework's month + honest state. */
  month?: string | null
  month_state?: 'open' | 'closed' | 'archived'
}

/** Retention (Dec 12): one month of a group's homework. */
export interface HomeworkMonth {
  group_id: string
  month: string
  state: 'open' | 'closed' | 'archived'
  homework_count: number
  closed_at: string | null
  archived_at: string | null
}

export type HomeworkSubmissionStatus = 'pending' | 'submitted' | 'graded'

/** Gap wave (owner spec Dec 12): exactly two teacher mark states. */
export type HomeworkMark = 'pass' | 'fail'
/** Derived per-student state: mark, or submitted-pending, or missing. */
export type HomeworkState =
  | 'submitted_pending'
  | 'pass'
  | 'fail'
  | 'missing'

export interface HomeworkSubmissionFile {
  id: string
  mime_type: string
  original_name: string | null
  size_bytes: number
  created_at: string
}

export interface HomeworkRosterStudent {
  student_id: string
  student_name: string
  student_code: string | null
  parent_phone: string | null
  state: HomeworkState
  submission: HomeworkSubmission | null
}

export interface HomeworkRoster {
  homework_id: string
  group_id: string
  group_name: string | null
  counts: {
    submitted_pending: number
    pass: number
    fail: number
    missing: number
    total: number
  }
  students: HomeworkRosterStudent[]
}

export interface HomeworkNotifyParentResult {
  student_id: string
  state: HomeworkState
  message: string
  in_app_recipients: number
  whatsapp_url: string | null
  parent_phone_present: boolean
}

export interface HomeworkSubmission {
  id: string
  organization_id: string
  homework_id: string
  student_id: string
  student_name: string | null
  status: HomeworkSubmissionStatus
  content: string | null
  grade: number | null
  feedback: string | null
  graded_by: string | null
  graded_at: string | null
  /** Gap wave: two-state mark + derived state + all files. */
  mark?: HomeworkMark | null
  marked_by?: string | null
  marked_at?: string | null
  state?: HomeworkState
  files?: HomeworkSubmissionFile[]
  /** Phase 20C: file submission (photo/PDF). */
  file_available: boolean
  file_mime_type: string | null
  file_original_name: string | null
  file_size_bytes: number | null
  created_at: string
  updated_at: string
}

/** Phase 12: learning materials (videos) + signed watch URLs. */
export type MaterialSource = 'upload' | 'drive' | 'youtube'

export interface LearningMaterial {
  id: string
  organization_id: string
  group_id: string | null
  group_name: string | null
  title: string
  /** Phase 20C: upload / drive / youtube. Link materials have no file. */
  source_type: MaterialSource
  source_url: string | null
  /** Server-derived in-app embed URL for drive/youtube, null for uploads. */
  embed_url: string | null
  mime_type: string | null
  file_size_bytes: number | null
  duration_seconds: number | null
  created_by: string
  created_at: string
  updated_at: string
}

/** Phase 20C: one student's real watch progress on one lesson. */
export interface WatchProgress {
  material_id: string
  student_id: string
  student_name: string | null
  duration_seconds: number | null
  watched_seconds: number
  watch_pct: number | null
  segments_count: number
  high_speed: boolean
}

export interface WatchUrl {
  watch_url: string
  expires_in_seconds: number
  mime_type: string
  title: string
}

/** Resolve a backend-issued relative watch URL against the API origin. */
export function resolveWatchUrl(watchUrl: string, apiBase: string): string {
  try {
    return new URL(watchUrl, apiBase).toString()
  } catch {
    return watchUrl
  }
}

/** Phase 13: in-app notifications (server-created by domain events). */
export interface NotificationItem {
  id: string
  organization_id: string
  user_id: string
  type: string
  title: string
  body: string
  entity_type: string | null
  entity_id: string | null
  is_read: boolean
  read_at: string | null
  created_at: string
  updated_at: string
}

/** Phase 13: student report (GET /reports/students/{id}). */
export interface StudentReportFinance {
  total_fees: number | null
  total_paid: number | null
  total_outstanding: number | null
  fees: Fee[]
}

export interface StudentReport {
  student: Student
  groups: { id: string; name: string; grade_level: string }[]
  attendance: AttendanceSummaryRow
  grades: GradeSummaryRow
  recent_attendance: AttendanceRecord[]
  finance: StudentReportFinance | null
}

/** Phase 13: group report (GET /reports/groups/{id}). */
export interface GroupRosterRow {
  student_id: string
  full_name: string
  grade_level: string
  attendance_rate: number | null
  attendance_total: number
  present: number
  absent: number
  late: number
  exams_taken: number
  average_percentage: number | null
}

export interface GroupReport {
  group: Group
  roster: GroupRosterRow[]
  exams: Exam[]
  finance: { total_fees: number | null; total_paid: number | null; total_outstanding: number | null } | null
}

/** Phase 13: audit log row (GET /audit-logs). */
export interface AuditLogEntry {
  id: string
  organization_id: string | null
  actor_user_id: string | null
  action: string
  target_type: string | null
  target_id: string | null
  details: Record<string, unknown>
  created_at: string
}

/**
 * Phase 21B: at-risk thresholds — one definition shared by backend
 * and frontend. A student is flagged when their attendance rate is
 * below 75% and/or their grade average is below 50%.
 */
export const AT_RISK_ATTENDANCE_PCT = 75
export const AT_RISK_AVERAGE_PCT = 50

/** Phase 21B: GET /reports/at-risk — one flagged student. */
export interface AtRiskStudent {
  student_id: string
  full_name: string | null
  grade_level: string
  attendance_rate: number | null
  attendance_total: number
  present: number
  absent: number
  exams_taken: number
  average_percentage: number | null
  reasons: ('low_attendance' | 'low_grades')[]
}

/** Phase 21B: GET /reports/groups/compare — one group, side by side. */
export interface GroupCompareRow {
  group_id: string
  group_name: string
  grade_level: string
  student_count: number
  attendance_rate_pct: number | null
  average_percentage: number | null
  exams_taken: number
  finance: { total_fees: number | null; total_paid: number | null; total_outstanding: number | null } | null
}

/** Phase 21B: GET /reports/weekly-trend — one Egyptian week. */
export interface WeeklyTrendWeek {
  week_start: string
  week_end: string
  attendance_rate_pct: number | null
  sessions: number
  collected_piasters: number | null
}

/** Phase 21B: top student of the current week. */
export interface WeeklyTopStudent {
  student_id: string
  full_name: string | null
  attendance_rate_pct: number
  sessions: number
  average_percentage: number | null
}

export interface WeeklyTrend {
  weeks: WeeklyTrendWeek[]
  top_students: WeeklyTopStudent[]
}

/** Phase 21B: GET /reports/attention — what needs doing. */
export interface AttentionItems {
  groups_without_video: { group_id: string; group_name: string; grade_level: string }[]
  students_without_fees: { student_id: string; full_name: string; grade_level: string }[]
  ungraded_exams: {
    exam_id: string
    title: string
    group_id: string
    group_name: string | null
    missing_count: number
  }[]
}

/** Phase 14: subscription plans + subscriptions. Money is integer
 * piasters; a NULL limit means unlimited. Phase 17 Step 1: a plan's
 * grade_level is NULL for org-wide plans or 'prep1' / 'prep2' /
 * 'prep3' for a grade plan (130 EGP Prep 1/2, 150 EGP Prep 3). */
export interface SubscriptionPlan {
  id: string
  name: string
  slug: string
  description: string | null
  grade_level: string | null
  price_monthly_piasters: number
  currency: string
  trial_days: number
  max_students: number | null
  max_groups: number | null
  max_teachers: number | null
  max_video_lessons: number | null
  max_storage_mb?: number | null
  max_assistants?: number | null
  identity_level?: string
  reports_enabled?: boolean
  custom_domain_enabled?: boolean
  priority_support?: boolean
  included_whatsapp_messages?: number | null
  extra_student_price_piasters?: number | null
  is_active: boolean
  is_default: boolean
  created_at: string
  updated_at: string
}

export interface PlanEntitlements {
  identity_level: string
  reports_enabled: boolean
  custom_domain_enabled: boolean
  priority_support: boolean
  max_assistants: number | null
  included_whatsapp_messages: number | null
  extra_student_price_piasters: number | null
}

export interface CataloguePlan extends SubscriptionPlan {
  cycles: Record<
    string,
    { amount_piasters: number; period_days: number; multiplier: number }
  >
}

export interface UsageEntry {
  used: number
  limit: number | null
}

export interface Subscription {
  id: string
  organization_id: string
  plan_id: string
  plan_name: string
  plan_slug: string
  plan_grade_level: string | null
  status: string
  effective_status: string
  provider: string
  trial_ends_at: string | null
  current_period_start: string | null
  current_period_end: string | null
  cancelled_at: string | null
  trial_days_left: number | null
  entitlements?: PlanEntitlements
  usage: Record<string, UsageEntry>
  created_at: string
  updated_at: string
}

/** Phase 17 Step 1b: the org's own per-grade student prices.
 * Money is integer piasters (100 = 1 EGP). `override_piasters`
 * null means "use the platform default for this grade"
 * (130 EGP Prep 1/2, 150 EGP Prep 3); `source` is
 * "org_override" or "platform_default". */
export interface OrgGradePrice {
  override_piasters: number | null
  effective_piasters: number
  source: string
}

export interface OrgPricing {
  organization_id: string
  prices: Record<string, OrgGradePrice>
}

export interface PlatformOrgRow {
  organization_id: string
  name: string
  slug: string
  subscription_status: string
  stored_status: string
  plan_name: string
  plan_slug: string
  trial_ends_at: string | null
  students_count: number
  // Phase 22B (white label): whether the org's public landing page
  // is visible; the super admin hides it from the Platform page.
  landing_public: boolean
  created_at: string
}

export interface PlatformStats {
  total_organizations: number
  organizations_by_status: Record<string, number>
  total_users: number
  total_students: number
  total_groups: number
  total_teachers: number
  total_payments_received_piasters: number
  total_plans: number
}

/** Phase 22A: Super Admin command center. Money is integer piasters;
 * EGP only at the display boundary (formatEgp). */
export interface MoneyOverview {
  mrr_piasters: number
  // Step 5 money clarity (backend platform_admin): explicit names so
  // platform SaaS revenue is never confused with student fees.
  platform_saas_mrr_piasters?: number
  student_fees_collected_piasters?: number
  trial_to_paid_conversion_status?: 'ok' | 'no_trial_ended_yet' | string
  paid_organizations: number
  trial_organizations: number
  total_organizations: number
  trial_to_paid_conversion_rate: number | null
  trial_ended_organizations: number
  converted_organizations: number
  churned_last_30d: number
  churn_rate_30d: number | null
  top_paying_organizations: {
    organization_id: string
    name: string
    monthly_piasters: number
  }[]
}

export interface OrgHealthRow {
  organization_id: string
  name: string
  slug: string
  health_score: number
  status: 'live' | 'dead' | 'at_risk' | string
  subscription_status: string
  students_count: number
  groups_count: number
  last_activity_at: string | null
  trial_ends_at: string | null
  created_at: string
}

export interface ChurnRow {
  organization_id: string
  name: string
  health_score: number
  reason: string
  suggested_action: string
  subscription_status: string
  last_activity_at: string | null
  trial_ends_at: string | null
}

export interface OnboardingFunnel {
  stages: Record<string, number>
  total: number
  organizations: { organization_id: string; name: string; stage: string; created_at: string }[]
}

export interface StarTeacherRow {
  organization_id: string
  organization_name: string
  teacher_name: string
  activity_score: number
  attendance_marks: number
  exams_created: number
  homework_created: number
  lessons_uploaded: number
}

export interface SupportTicket {
  id: string
  organization_id: string
  organization_name: string
  subject: string
  note: string | null
  status: string
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface SupportGrant {
  organization_id: string | null
  organization_name: string
  granted_by: string | null
  granted_by_name: string
  starts_at: string | null
  ends_at: string | null
  reason: string
}

export interface AbuseFlags {
  flagged_organizations: {
    organization_id: string
    name: string
    students_count: number
    reasons: string[]
    created_at: string
  }[]
  login_lockouts_24h: number
}

export interface PlatformAnnouncement {
  id: string
  title: string
  body: string
  audience: string
  is_active: boolean
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface SystemHealth {
  database_ok: boolean
  jobs: {
    failed_count: number
    queued_count: number
    running_count: number
    failed: {
      id: string
      organization_id: string | null
      job_name: string
      error: string | null
      attempts: number
      created_at: string
    }[]
  }
  recent_errors: { job_id: string; job_name: string; error: string | null; created_at: string }[]
  storage: {
    path: string
    disk_total_bytes: number
    disk_used_bytes: number
    disk_free_bytes: number
    storage_dir_bytes: number
    storage_dir_files: number
    storage_dir_truncated: boolean
  }
}

export interface PlatformAuditLogRow {
  id: string
  organization_id: string | null
  organization_name: string
  actor_user_id: string | null
  actor_name: string | null
  actor_email: string | null
  action: string
  target_type: string | null
  target_id: string | null
  details: Record<string, unknown>
  created_at: string
}

export interface OrgPricing {
  organization_id: string
  prices: Record<string, { override_piasters: number | null; effective_piasters: number; source: string }>
}


export interface PlatformPaymentConfig {
  rails: {
    method: string
    configured: boolean
    invalid: boolean
    masked_tail: string | null
    link_configured?: boolean
    env_vars: string[]
  }[]
  any_configured: boolean
  any_invalid: boolean
  card_payments_enabled: boolean
  subscription_price_configured: boolean
  whatsapp_addon_price_configured?: boolean
  whatsapp_addon_price_piasters?: number | null
  whatsapp_addon_period_days?: number
  priced_org_wide_plans: {
    id: string
    name: string
    slug: string
    price_monthly_piasters: number
    currency: string
    is_default: boolean
  }[]
  ready_to_collect: boolean
}

export interface PendingInvoiceClaim {
  id: string
  /** 'subscription' | 'whatsapp_addon' — what confirming buys. */
  kind?: string
  organization_id: string
  organization_name: string
  invoice_number: string
  amount_piasters: number
  currency: string
  claim_method: string | null
  claim_reference: string | null
  claim_status: string | null
  has_claim_screenshot: boolean
  claim_submitted_at: string | null
  created_at: string
}
