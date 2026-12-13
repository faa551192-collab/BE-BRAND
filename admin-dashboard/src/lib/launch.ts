/**
 * Launch blockers: guardian consent + 2FA enrollment hooks.
 *
 * Consent backend (backend/app/consent.py):
 *   GET  /me/consents?organization_id=            parent: children status
 *   POST /me/consents?organization_id=            parent: grant
 *   POST /me/consents/{id}/withdraw?organization_id=
 *   GET  /students/{id}/consents?organization_id= staff: status+history
 *   POST /students/{id}/consents?organization_id= staff: record in-person
 *   POST /students/{id}/consents/{cid}/withdraw?organization_id= owner/admin
 * Invite registration carries consent on POST /invites/{token}/redeem.
 *
 * 2FA backend (backend/app/totp.py, opt-in owner/admin/super-admin):
 *   GET  /auth/2fa/status  POST /auth/2fa/enroll (secret+QR+recovery
 *   codes, shown once)  POST /auth/2fa/confirm  POST /auth/2fa/disable
 *   Login challenge: POST /auth/login may answer
 *   { status: 'totp_required', challenge_token } and the session is
 *   only issued by POST /auth/login/totp { challenge_token, code }.
 */
import { useMutation, useQuery } from '@tanstack/react-query'
import { api, qs } from './api'
import { queryClient } from './queryClient'

export interface ConsentText {
  version: string
  text_ar: string
  text_en: string
}

export type ConsentStatus = 'granted' | 'outdated' | 'withdrawn' | 'missing'

export interface GuardianConsent {
  id: string
  organization_id: string
  student_id: string
  parent_user_id: string | null
  guardian_name: string
  guardian_phone: string
  relationship: string | null
  consent_version: string
  whatsapp_opt_in: boolean
  source: 'invite' | 'parent_account' | 'staff_recorded'
  status: 'granted' | 'outdated' | 'withdrawn'
  granted_at: string
  withdrawn_at: string | null
  created_at: string
}

export interface ChildConsent {
  student_id: string
  student_name: string
  status: ConsentStatus
  consent: GuardianConsent | null
}

export interface ParentConsents {
  consent: ConsentText
  children: ChildConsent[]
}

export interface StudentConsents {
  consent: ConsentText
  student_id: string
  student_name: string
  status: ConsentStatus
  history: GuardianConsent[]
}

export function useParentConsents(orgId: string | undefined) {
  return useQuery(
    {
      queryKey: ['parent-consents', orgId],
      queryFn: () =>
        api<ParentConsents>(`/me/consents${qs({ organization_id: orgId })}`),
      enabled: !!orgId,
      retry: false,
    },
    queryClient,
  )
}

export function useGrantConsent(orgId: string | undefined) {
  return useMutation(
    {
      mutationFn: (input: {
        student_id: string
        guardian_phone: string
        relationship: string | null
        consent_version: string
        consent_accepted: boolean
        whatsapp_opt_in: boolean
      }) =>
        api<GuardianConsent>(`/me/consents${qs({ organization_id: orgId })}`, {
          method: 'POST',
          body: input,
        }),
      retry: false,
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: ['parent-consents', orgId] }),
    },
    queryClient,
  )
}

export function useWithdrawConsent(orgId: string | undefined) {
  return useMutation(
    {
      mutationFn: (consentId: string) =>
        api<GuardianConsent>(
          `/me/consents/${consentId}/withdraw${qs({ organization_id: orgId })}`,
          { method: 'POST' },
        ),
      retry: false,
      onSuccess: () =>
        queryClient.invalidateQueries({ queryKey: ['parent-consents', orgId] }),
    },
    queryClient,
  )
}

export function useStudentConsents(
  orgId: string | undefined,
  studentId: string | undefined,
  enabled = true,
) {
  return useQuery(
    {
      queryKey: ['student-consents', orgId, studentId],
      queryFn: () =>
        api<StudentConsents>(
          `/students/${studentId}/consents${qs({ organization_id: orgId })}`,
        ),
      enabled: !!orgId && !!studentId && enabled,
      retry: false,
    },
    queryClient,
  )
}

export function useRecordStudentConsent(
  orgId: string | undefined,
  studentId: string | undefined,
) {
  return useMutation(
    {
      mutationFn: (input: {
        guardian_name: string
        guardian_phone: string
        relationship: string | null
        consent_version: string
        attested: boolean
        whatsapp_opt_in: boolean
      }) =>
        api<GuardianConsent>(
          `/students/${studentId}/consents${qs({ organization_id: orgId })}`,
          { method: 'POST', body: input },
        ),
      retry: false,
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: ['student-consents', orgId, studentId],
        }),
    },
    queryClient,
  )
}

export function useStaffWithdrawConsent(
  orgId: string | undefined,
  studentId: string | undefined,
) {
  return useMutation(
    {
      mutationFn: (consentId: string) =>
        api<GuardianConsent>(
          `/students/${studentId}/consents/${consentId}/withdraw${qs({
            organization_id: orgId,
          })}`,
          { method: 'POST' },
        ),
      retry: false,
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: ['student-consents', orgId, studentId],
        }),
    },
    queryClient,
  )
}

// --- 2FA ---------------------------------------------------------------------

export interface TwoFactorStatus {
  enabled: boolean
  pending: boolean
  eligible: boolean
}

export interface TwoFactorEnrollment {
  secret: string
  otpauth_uri: string
  qr_svg: string
  recovery_codes: string[]
}

export function useTwoFactorStatus(enabled = true) {
  return useQuery(
    {
      queryKey: ['two-factor-status'],
      queryFn: () => api<TwoFactorStatus>('/auth/2fa/status'),
      enabled,
      retry: false,
    },
    queryClient,
  )
}

function invalidateTwoFactor() {
  return queryClient.invalidateQueries({ queryKey: ['two-factor-status'] })
}

export function useTwoFactorEnroll() {
  return useMutation(
    {
      mutationFn: (password: string) =>
        api<TwoFactorEnrollment>('/auth/2fa/enroll', {
          method: 'POST',
          body: { password },
        }),
      retry: false,
      onSuccess: invalidateTwoFactor,
    },
    queryClient,
  )
}

export function useTwoFactorConfirm() {
  return useMutation(
    {
      mutationFn: (code: string) =>
        api<{ enabled: boolean }>('/auth/2fa/confirm', {
          method: 'POST',
          body: { code },
        }),
      retry: false,
      onSuccess: invalidateTwoFactor,
    },
    queryClient,
  )
}

export function useTwoFactorDisable() {
  return useMutation(
    {
      mutationFn: (input: { password: string; code: string }) =>
        api<{ enabled: boolean }>('/auth/2fa/disable', {
          method: 'POST',
          body: input,
        }),
      retry: false,
      onSuccess: invalidateTwoFactor,
    },
    queryClient,
  )
}
