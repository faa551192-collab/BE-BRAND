import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, roleLabel, subscriptionStatusLabel, useLang } from '../lib/i18n'
import { useBranches } from '../lib/queries'
import {
  useAddMember,
  useChangeMemberRole,
  useCreateBranch,
  useCreateOrganization,
  useIssueMemberResetLink,
  useOrgMembersPage,
  useOrganization,
  useRemoveMember,
  useUpdateBranch,
} from '../lib/queries-admin'
import OrgIdentityForm from '../components/OrgIdentityForm'
import { DataTable } from '../components/DataTable'
import { WhatsAppSettingsCard } from '../components/WhatsAppSettingsCard'
import { WhatsAppAddonCard } from '../components/WhatsAppAddonCard'
import {
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
  SkeletonRows,
} from '../components/ui'
import { ConfirmDialog } from '../components/ConfirmDialog'

const ROLES = ['ORGANIZATION_OWNER', 'ADMIN', 'TEACHER', 'ASSISTANT', 'STUDENT', 'PARENT'] as const

/**
 * Organizations (internals wave, group C): org identity, branches
 * and members. Data is per-section React Query hooks
 * (lib/queries-admin.ts) — members failing never blanks the org
 * card, branches failing never blanks members — and the three
 * forms are react-hook-form + Zod with in-place field errors.
 * Permission gates are unchanged: create-org SUPER_ADMIN only,
 * branch/member writes canManageOrg only, identity form
 * canManageOrg-or-super-admin (backend enforces all of it too).
 */
export default function Organizations() {
  const { user, org, canManageOrg } = useAuth()
  const { t } = useLang()
  const [page, setPage] = useState(1)
  const [formError, setFormError] = useState<{section:string;message:string}|null>(null)
  const [pendingConfirm, setPendingConfirm] = useState<{ kind: 'member' | 'branch'; id: string } | null>(null)
  // Staff-issued one-time password-reset link (student/parent only,
  // backend enforces): shown ONCE here to hand over on WhatsApp;
  // staff never set or see the new password.
  const [resetLink, setResetLink] = useState<{ name: string; url: string } | null>(null)
  const [resetBusyId, setResetBusyId] = useState<string | null>(null)

  const orgId = org?.organizationId
  const isSuperAdmin = user?.is_super_admin ?? false

  const orgQ = useOrganization(orgId)
  const membersQ = useOrgMembersPage(orgId, page)
  const branchesQ = useBranches(orgId)
  const orgData = orgQ.data ?? null
  const members = membersQ.data ?? null
  const branches = branchesQ.data

  const createOrgM = useCreateOrganization()
  const addMemberM = useAddMember(orgId)
  const changeRoleM = useChangeMemberRole(orgId)
  const removeMemberM = useRemoveMember(orgId)
  const issueResetLinkM = useIssueMemberResetLink(orgId)
  const createBranchM = useCreateBranch(orgId)
  const updateBranchM = useUpdateBranch(orgId)
  const busy =
    createOrgM.isPending ||
    addMemberM.isPending ||
    createBranchM.isPending ||
    removeMemberM.isPending ||
    updateBranchM.isPending

  const onError = (section: string) => (err: unknown) =>
    setFormError({section, message: err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError})

  // Zod schemas (messages from i18n).
  const required = z.string().trim().min(1, t.fieldRequired)
  const email = required.refine((v) => /^[+0-9\u0660-\u0669\s-]{10,}$/.test(v) && /[0-9\u0660-\u0669]/.test(v), t.loginIdentifierInvalid)
  const password = z.string().min(10, t.passwordTooShort)

  const createOrgForm = useForm({
    resolver: zodResolver(
      z.object({
        name: required,
        slug: required,
        owner_phone: email,
        owner_password: password,
        owner_full_name: required,
      }),
    ),
    defaultValues: { name: '', slug: '', owner_phone: '', owner_password: '', owner_full_name: '' },
  })
  const addMemberForm = useForm({
    resolver: zodResolver(
      z.object({
        email,
        password,
        full_name: required,
        role: z.enum(ROLES),
        assistant_job: z.string(),
      }),
    ),
    defaultValues: { email: '', password: '', full_name: '', role: 'TEACHER' as const, assistant_job: 'attendance' },
  })
  const createBranchForm = useForm({
    resolver: zodResolver(
      z.object({ name: required, address: z.string(), phone: z.string() }),
    ),
    defaultValues: { name: '', address: '', phone: '' },
  })

  const createOrg = createOrgForm.handleSubmit(async (values) => {
    setFormError(null)
    try {
      await createOrgM.mutateAsync(values)
      createOrgForm.reset()
      toast.success(t.orgCreated)
    } catch (err) {
      onError('createOrg')(err)
    }
  })

  const addMember = addMemberForm.handleSubmit(async (values) => {
    if (!orgId) return
    setFormError(null)
    try {
      await addMemberM.mutateAsync({
        phone: values.email,
        password: values.password,
        full_name: values.full_name || undefined,
        role: values.role,
        ...(values.role === 'ASSISTANT' ? { assistant_job: values.assistant_job } : {}),
      })
      addMemberForm.reset()
      toast.success(t.memberAdded)
    } catch (err) {
      onError('member')(err)
    }
  })

  const changeRole = async (userId: string, role: string) => {
    if (!orgId) return
    setFormError(null)
    try {
      await changeRoleM.mutateAsync({ userId, role })
      toast.success(t.roleUpdated)
    } catch (err) {
      onError('member')(err)
    }
  }

  const issueResetLink = async (member: { user_id: string; full_name: string }) => {
    if (!orgId || resetBusyId) return
    setFormError(null)
    setResetBusyId(member.user_id)
    try {
      const res = await issueResetLinkM.mutateAsync(member.user_id)
      setResetLink({
        name: member.full_name,
        url: `${window.location.origin}${res.reset_path}`,
      })
    } catch (err) {
      onError('member')(err)
    } finally {
      setResetBusyId(null)
    }
  }

  const removeMember = async (userId: string) => {
    if (!orgId) return
    setFormError(null)
    try {
      await removeMemberM.mutateAsync(userId)
      toast.success(t.memberRemoved)
    } catch (err) {
      onError('member')(err)
    }
  }

  const createBranch = createBranchForm.handleSubmit(async (values) => {
    if (!orgId) return
    setFormError(null)
    try {
      await createBranchM.mutateAsync({
        name: values.name,
        address: values.address || null,
        phone: values.phone || null,
      })
      createBranchForm.reset()
      toast.success(t.branchCreated)
    } catch (err) {
      onError('branch')(err)
    }
  })

  const setDefaultBranch = async (branchId: string) => {
    if (!orgId) return
    setFormError(null)
    try {
      await updateBranchM.mutateAsync({
        branchId,
        method: 'PATCH',
        body: { is_default: true },
      })
      toast.success(t.branchUpdated)
    } catch (err) {
      onError('branch')(err)
    }
  }

  const deactivateBranch = async (branchId: string) => {
    if (!orgId) return
    setFormError(null)
    try {
      await updateBranchM.mutateAsync({ branchId, method: 'DELETE' })
      toast.success(t.branchUpdated)
    } catch (err) {
      onError('branch')(err)
    }
  }

  if (orgId && orgQ.isPending) return (<div><PageHeader title={t.organizations} /><Skeleton className="h-24 w-full" /><div className="mt-6"><SkeletonRows rows={3} /></div></div>)
  if (orgQ.isError) return <ErrorBox message={orgQ.error instanceof Error ? apiErrorLabel(t, orgQ.error.message) : t.unknownError} onRetry={() => void orgQ.refetch()} />

  return (
    <div>
      <ConfirmDialog open={pendingConfirm !== null} onOpenChange={(o) => !o && setPendingConfirm(null)} title={pendingConfirm?.kind === 'member' ? t.removeMemberConfirm : t.deactivateBranchConfirm} destructive busy={busy} onConfirm={async () => { if (pendingConfirm?.kind === 'member') await removeMember(pendingConfirm.id); else if (pendingConfirm) await deactivateBranch(pendingConfirm.id); setPendingConfirm(null) }} />
      <PageHeader title={t.organizations} subtitle={t.orgSubtitle} />

      {isSuperAdmin && (
        <Card className="mb-6 p-5">
          <h2 className="mb-4 font-bold text-text">{t.createOrgHeading}</h2>
          <form onSubmit={createOrg} noValidate className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t.orgName} error={createOrgForm.formState.errors.name?.message}>
              <Input {...createOrgForm.register('name')} />
            </Field>
            <Field label={t.slugEnglish} error={createOrgForm.formState.errors.slug?.message}>
              <Input {...createOrgForm.register('slug')} dir="ltr" className="ltr text-left" />
            </Field>
            <Field label={t.loginPhone} error={createOrgForm.formState.errors.owner_phone?.message}>
              <Input type="tel" inputMode="tel" placeholder="01012345678" {...createOrgForm.register('owner_phone')} dir="ltr" className="ltr text-left" />
            </Field>
            <Field label={t.orgOwnerName} error={createOrgForm.formState.errors.owner_full_name?.message}>
              <Input {...createOrgForm.register('owner_full_name')} />
            </Field>
            <Field label={t.ownerPassword} error={createOrgForm.formState.errors.owner_password?.message}>
              <Input type="password" {...createOrgForm.register('owner_password')} dir="ltr" className="ltr text-left" />
            </Field>
            <div className="flex items-end">
              <Button type="submit" disabled={busy}>{t.createOrgBtn}</Button>
            </div>
          </form>
          {formError?.section === 'createOrg' && <p role="alert" className="mt-3 text-sm font-medium text-danger-text">{formError.message}</p>}
        </Card>
      )}

      {!orgData && (
        <Card className="p-5">
          <EmptyState message={t.noOrgSelected} />
        </Card>
      )}

      {orgData && (
        <>
          <Card variant="hero" className="animate-fade-up mb-6 p-5">
            <h2 className="break-words text-lg font-bold text-text">{orgData.name}</h2>
            <div className="mt-2 grid grid-cols-1 gap-2 text-sm text-muted sm:grid-cols-3">
              <p>
                {t.planSlug}: <span className="ltr font-mono" dir="ltr">{orgData.slug}</span>
              </p>
              <p>{t.phone}: {orgData.phone ? <bdi dir="ltr">{orgData.phone}</bdi> : '—'}</p>
              <p>{t.subscription}: {subscriptionStatusLabel(t, orgData.subscription_status)}</p>
              <p className="break-words sm:col-span-3">{t.address}: {orgData.address ?? '—'}</p>
            </div>
          </Card>

          {/* Phase 22B (white label): the org's own identity — the
              owner/admin edits it here; the super admin edits any
              org's identity from this same form. */}
          {(canManageOrg || isSuperAdmin) && (
            <OrgIdentityForm
              org={orgData}
              isSuperAdmin={isSuperAdmin}
              onSaved={() => void orgQ.refetch()}
            />
          )}

          {/* Per-teacher WhatsApp: the owner/admin connects THEIR
              OWN number so messages come from it, not the platform.
              Deliberately NOT shown to the super admin — nobody else
              should hold a teacher's WhatsApp token. */}
          {canManageOrg && orgId && <WhatsAppSettingsCard orgId={orgId} />}
          {/* Manual wa.me free; automation optional paid add-on. */}
          {canManageOrg && orgId && (
            <WhatsAppAddonCard orgId={orgId} showPayLink />
          )}

          {/* Phase 17 Step 2: branches — every org has one default
              branch; new students/groups without a branch land there. */}
          <Card className="mb-6 p-5">
            <h2 className="mb-4 font-bold text-text">{t.branchesHeading}</h2>
            {branchesQ.isPending ? (
              <SkeletonRows rows={2} />
            ) : branchesQ.isError ? (
              <ErrorBox message={branchesQ.error instanceof Error ? apiErrorLabel(t, branchesQ.error.message) : t.unknownError} onRetry={() => void branchesQ.refetch()} />
            ) : branches && branches.items.length > 0 ? (
              <ul className="space-y-2">
                {branches.items.map((b) => (
                  <li
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 break-words font-medium text-text">
                      {b.name === 'Main' || b.name === 'Main branch' ? t.mainBranch : b.name}
                      {b.is_default && (
                        <span className="ms-2 rounded-full bg-surface-muted px-2 py-0.5 text-xs text-muted">
                          {t.isDefault}
                        </span>
                      )}
                      {!b.is_active && (
                        <span className="ms-2 rounded-full bg-danger-soft px-2 py-0.5 text-xs text-danger-soft-text">
                          {t.inactive}
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 break-words text-muted">
                      {b.address ?? '—'}
                      {b.phone ? <> · <bdi dir="ltr">{b.phone}</bdi></> : ''}
                    </span>
                    {canManageOrg && (
                      <span className="flex flex-wrap gap-2">
                        {!b.is_default && b.is_active && (
                          <Button variant="secondary" onClick={() => void setDefaultBranch(b.id)}>
                            {t.setDefault}
                          </Button>
                        )}
                        {b.is_active && !b.is_default && (
                          <Button variant="danger" onClick={() => setPendingConfirm({ kind: 'branch', id: b.id })}>
                            {t.deactivateBranch}
                          </Button>
                        )}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState message={t.noBranches} />
            )}

            {canManageOrg && (
              <form onSubmit={createBranch} noValidate className="mt-6 border-t border-border pt-4">
                <h3 className="mb-3 font-semibold text-text">{t.addBranchHeading}</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label={t.branchName} error={createBranchForm.formState.errors.name?.message}>
                    <Input {...createBranchForm.register('name')} />
                  </Field>
                  <Field label={t.address}>
                    <Input {...createBranchForm.register('address')} />
                  </Field>
                  <Field label={t.phone}>
                    <Input {...createBranchForm.register('phone')} dir="ltr" className="ltr text-left" />
                  </Field>
                </div>
                <Button type="submit" className="mt-3" disabled={busy}>
                  {t.addBranchBtn}
                </Button>
              </form>
            )}
            {formError?.section === 'branch' && <p role="alert" className="mt-3 text-sm font-medium text-danger-text">{formError.message}</p>}
          </Card>

          <Card className="p-5">
            <h2 className="mb-4 font-bold text-text">{t.membersHeading}</h2>
            {resetLink && (
              <div role="status" className="mb-4 rounded-[1.5rem] border border-border bg-surface-muted px-4 py-3 text-sm">
                <p className="font-bold text-text">
                  {t.memberResetLinkTitle} — {resetLink.name}
                </p>
                <p className="mt-1 text-muted">{t.memberResetLinkHint}</p>
                <p dir="ltr" className="ltr mt-2 break-all text-left font-mono text-xs text-text">
                  {resetLink.url}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    className="min-h-12"
                    onClick={async () => {
                      await navigator.clipboard.writeText(resetLink.url)
                      toast.success(t.memberResetLinkCopied)
                    }}
                  >
                    {t.copyLink}
                  </Button>
                  <Button variant="ghost" className="min-h-12" onClick={() => setResetLink(null)}>
                    {t.close}
                  </Button>
                </div>
              </div>
            )}
            {membersQ.isPending ? (
              <SkeletonRows rows={3} />
            ) : membersQ.isError ? (
              <ErrorBox message={membersQ.error instanceof Error ? apiErrorLabel(t, membersQ.error.message) : t.unknownError} onRetry={() => void membersQ.refetch()} />
            ) : members && members.items.length > 0 ? (
              <>
                <DataTable label={t.membersHeading} minWidthClassName="min-w-[640px]">
                    <thead>
                      <tr className="border-b border-border text-start text-muted">
                        <th scope="col" className="py-2 pe-3 text-start font-medium">{t.nameHeader}</th>
                        <th scope="col" className="py-2 pe-3 text-start font-medium">{t.email}</th>
                        <th scope="col" className="py-2 pe-3 text-start font-medium">{t.roleHeader}</th>
                        <th scope="col" className="py-2 text-start font-medium">{t.actions}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {members.items.map((m) => (
                        <tr key={m.user_id} className="border-b border-border">
                          <td className="break-words py-2 pe-3 font-medium text-text">{m.full_name}</td>
                          <td className="break-all py-2 pe-3 ltr text-left" dir="ltr">
                            {m.phone ?? m.email ?? '—'}
                          </td>
                          <td className="py-2">
                            {canManageOrg ? (
                              <Select
                                aria-label={t.roleHeader}
                                value={m.role}
                                onChange={(e) => void changeRole(m.user_id, e.target.value)}
                                className="w-44"
                              >
                                {ROLES.map((r) => (
                                  <option key={r} value={r}>
                                    {roleLabel(t, r)}
                                  </option>
                                ))}
                              </Select>
                            ) : (
                              roleLabel(t, m.role)
                            )}
                          </td>
                          <td className="py-2">
                            <div className="flex flex-wrap gap-2">
                              {canManageOrg &&
                                (m.role === 'STUDENT' || m.role === 'PARENT') && m.is_active !== false && (
                                  <Button
                                    variant="ghost"
                                    className="min-h-12"
                                    disabled={resetBusyId !== null}
                                    onClick={() => void issueResetLink(m)}
                                  >
                                    {resetBusyId === m.user_id
                                      ? t.memberResetLinkCreating
                                      : t.memberResetLinkBtn}
                                  </Button>
                                )}
                              {canManageOrg && m.user_id !== user?.id && (
                                <Button variant="danger" onClick={() => setPendingConfirm({ kind: 'member', id: m.user_id })}>
                                  {t.delete}
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                </DataTable>
                <Pagination page={page} perPage={20} total={members.total} onPage={setPage} />
              </>
            ) : (
              <EmptyState />
            )}

            {canManageOrg && (
              <form onSubmit={addMember} noValidate className="mt-6 border-t border-border pt-4">
                <h3 className="mb-3 font-semibold text-text">{t.addMemberHeading}</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label={t.loginPhone} error={addMemberForm.formState.errors.email?.message}>
                    <Input type="tel" inputMode="tel" placeholder="01012345678" {...addMemberForm.register('email')} dir="ltr" className="ltr text-left" />
                  </Field>
                  <Field label={t.passwordLabel} error={addMemberForm.formState.errors.password?.message}>
                    <Input type="password" {...addMemberForm.register('password')} dir="ltr" className="ltr text-left" />
                  </Field>
                  <Field label={t.fullNameLabel}>
                    <Input {...addMemberForm.register('full_name')} />
                  </Field>
                  <Field label={t.roleHeader}>
                    <Select {...addMemberForm.register('role')}>
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {roleLabel(t, r)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {addMemberForm.watch('role') === 'ASSISTANT' && (
                    <Field label={t.roleHeader}>
                      <Select {...addMemberForm.register('assistant_job')}>
                        <option value="attendance">attendance</option>
                        <option value="grades">grades</option>
                        <option value="fees">fees</option>
                        <option value="all">all</option>
                      </Select>
                    </Field>
                  )}
                </div>
                <Button type="submit" className="mt-3" disabled={busy}>
                  {t.addMemberBtn}
                </Button>
              </form>
            )}
            {formError?.section === 'member' && <p role="alert" className="mt-3 text-sm font-medium text-danger-text">{formError.message}</p>}
          </Card>
        </>
      )}
    </div>
  )
}
