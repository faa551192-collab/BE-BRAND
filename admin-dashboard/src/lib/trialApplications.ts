/**
 * Teacher trial applications (owner decision Dec 13, 22:47 EET):
 * the free month is by application only — public form, owner
 * approve/reject queue, approval creates org + owner + trial.
 * Backend: backend/app/routers/trial_applications.py.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'

export interface TrialApplicationRow {
  id: string
  full_name: string
  phone: string
  email: string | null
  subject: string
  grades: string[]
  area: string
  student_count: number
  identity_note: string
  org_name: string | null
  status: 'pending' | 'approved' | 'rejected'
  rejection_reason: string | null
  reviewed_at: string | null
  organization_id: string | null
  created_at: string
}

export interface TrialApplicationsPage {
  items: TrialApplicationRow[]
  total: number
  page: number
  per_page: number
  pending_count: number
}

export interface TrialStatus {
  id: string
  status: 'pending' | 'approved' | 'rejected'
  submitted_at: string
  reviewed_at: string | null
  rejection_reason: string | null
  login_email: string | null
  organization_name: string | null
  organization_slug: string | null
}

export interface SubmitTrialApplication {
  full_name: string
  phone: string
  email: string | null
  password: string
  subject: string
  grades: string[]
  area: string
  student_count: number
  identity_note: string
  org_name?: string | null
  website?: string | null
}

export function submitTrialApplication(body: SubmitTrialApplication) {
  return api<{ id: string; status: string; status_token: string }>(
    '/trial-applications',
    { method: 'POST', body },
  )
}

export function checkTrialStatus(id: string, statusToken: string) {
  return api<TrialStatus>('/trial-applications/status', {
    method: 'POST',
    body: { id, status_token: statusToken },
  })
}

export function useTrialApplications(status: string, enabled: boolean) {
  return useQuery({
    queryKey: ['platform', 'trial-applications', status],
    queryFn: () =>
      api<TrialApplicationsPage>(
        `/platform/trial-applications?status=${encodeURIComponent(status)}&per_page=50`,
      ),
    enabled,
  })
}

export function useApproveTrialApplication() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      api<TrialApplicationRow>(
        `/platform/trial-applications/${id}/approve`,
        { method: 'POST', body: {} },
      ),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ['platform', 'trial-applications'] }),
  })
}

export function useRejectTrialApplication() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api<TrialApplicationRow>(
        `/platform/trial-applications/${id}/reject`,
        { method: 'POST', body: { reason } },
      ),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ['platform', 'trial-applications'] }),
  })
}
