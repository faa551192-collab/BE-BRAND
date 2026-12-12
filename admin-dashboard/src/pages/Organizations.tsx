import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { apiErrorLabel, roleLabel, subscriptionStatusLabel, useLang } from '../lib/i18n'
import { useBranches, useInvalidateBranches } from '../lib/queries'
import type { Branch, Member, Organization, Page } from '../lib/types'
import OrgIdentityForm from '../components/OrgIdentityForm'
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
  Spinner,
} from '../components/ui'
import { ConfirmDialog } from '../components/ConfirmDialog'

const ROLES = ['ORGANIZATION_OWNER', 'ADMIN', 'TEACHER', 'ASSISTANT', 'STUDENT', 'PARENT'] as const

export default function Organizations() {
  const { user, org, canManageOrg } = useAuth()
  const { t } = useLang()
  const [orgData, setOrgData] = useState<Organization | null>(null)
  const [members, setMembers] = useState<Page<Member> | null>(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pendingConfirm, setPendingConfirm] = useState<{ kind: 'member' | 'branch'; id: string } | null>(null)

  // Create-org form (SUPER_ADMIN only).
  const [newName, setNewName] = useState('')
  const [newSlug, setNewSlug] = useState('')
  const [ownerEmail, setOwnerEmail] = useState('')
  const [ownerPassword, setOwnerPassword] = useState('')
  const [ownerName, setOwnerName] = useState('')

  // Add-member form.
  const [memberEmail, setMemberEmail] = useState('')
  const [memberPassword, setMemberPassword] = useState('')
  const [memberName, setMemberName] = useState('')
  const [memberRole, setMemberRole] = useState<string>('TEACHER')

  const orgId = org?.organizationId
  const isSuperAdmin = user?.is_super_admin ?? false

  // Phase 17 Step 2: branches (list + create + deactivate + default).
  const { data: branches } = useBranches(orgId)
  const invalidateBranches = useInvalidateBranches()
  const [branchName, setBranchName] = useState('')
  const [branchAddress, setBranchAddress] = useState('')
  const [branchPhone, setBranchPhone] = useState('')

  const load = useCallback(async () => {
    if (!orgId) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const [o, m] = await Promise.all([
        api<Organization>(`/organizations/${orgId}`),
        api<Page<Member>>(
          `/organizations/${orgId}/members${qs({ page, per_page: 20 })}`,
        ).catch(() => null),
      ])
      setOrgData(o)
      setMembers(m)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, page])

  useEffect(() => {
    void load()
  }, [load])

  const createOrg = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setFormError(null)
    try {
      await api<Organization>('/organizations', {
        method: 'POST',
        body: {
          name: newName,
          slug: newSlug,
          owner_email: ownerEmail,
          owner_password: ownerPassword,
          owner_full_name: ownerName,
        },
      })
      setNewName('')
      setNewSlug('')
      setOwnerEmail('')
      setOwnerPassword('')
      setOwnerName('')
      // Phase H4: a Sonner toast replaces the blocking window.alert().
      toast.success(t.orgCreated)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const addMember = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !orgId) return
    setBusy(true)
    setFormError(null)
    try {
      await api(`/organizations/${orgId}/members`, {
        method: 'POST',
        body: {
          email: memberEmail,
          password: memberPassword,
          full_name: memberName || undefined,
          role: memberRole,
        },
      })
      setMemberEmail('')
      setMemberPassword('')
      setMemberName('')
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const changeRole = async (userId: string, role: string) => {
    if (!orgId) return
    setFormError(null)
    try {
      await api(`/organizations/${orgId}/members/${userId}`, {
        method: 'PATCH',
        body: { role },
      })
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const removeMember = async (userId: string) => {
    if (!orgId) return
    setFormError(null)
    try {
      await api(`/organizations/${orgId}/members/${userId}`, { method: 'DELETE' })
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  // Phase 17 Step 2: branches.
  const createBranch = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !orgId) return
    setBusy(true)
    setFormError(null)
    try {
      await api<Branch>(`/organizations/${orgId}/branches`, {
        method: 'POST',
        body: {
          name: branchName,
          address: branchAddress || null,
          phone: branchPhone || null,
        },
      })
      setBranchName('')
      setBranchAddress('')
      setBranchPhone('')
      void invalidateBranches(orgId)
      toast.success(t.branchCreated)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setBusy(false)
    }
  }

  const setDefaultBranch = async (branchId: string) => {
    if (!orgId) return
    setFormError(null)
    try {
      await api(`/organizations/${orgId}/branches/${branchId}`, {
        method: 'PATCH',
        body: { is_default: true },
      })
      void invalidateBranches(orgId)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  const deactivateBranch = async (branchId: string) => {
    if (!orgId) return
    setFormError(null)
    try {
      await api(`/organizations/${orgId}/branches/${branchId}`, { method: 'DELETE' })
      void invalidateBranches(orgId)
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    }
  }

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />

  return (
    <div>
      <ConfirmDialog open={pendingConfirm !== null} onOpenChange={(o) => !o && setPendingConfirm(null)} title={pendingConfirm?.kind === 'member' ? t.removeMemberConfirm : t.deactivateBranchConfirm} destructive busy={busy} onConfirm={async () => { if (pendingConfirm?.kind === 'member') await removeMember(pendingConfirm.id); else if (pendingConfirm) await deactivateBranch(pendingConfirm.id); setPendingConfirm(null) }} />
      <PageHeader title={t.organizations} subtitle={t.orgSubtitle} />

      {isSuperAdmin && (
        <Card className="mb-6 p-5">
          <h2 className="mb-4 font-bold text-text">{t.createOrgHeading}</h2>
          <form onSubmit={createOrg} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={t.orgName}>
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} required />
            </Field>
            <Field label={t.slugEnglish}>
              <Input
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                required
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label={t.orgOwnerEmail}>
              <Input
                type="email"
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                required
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label={t.orgOwnerName}>
              <Input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required />
            </Field>
            <Field label={t.ownerPassword}>
              <Input
                type="password"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                required
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <div className="flex items-end">
              <Button type="submit" disabled={busy}>{t.createOrgBtn}</Button>
            </div>
          </form>
          {formError && <p role="alert" className="mt-3 text-sm font-medium text-danger">{formError}</p>}
        </Card>
      )}

      {!orgData && (
        <Card className="p-5">
          <EmptyState message={t.noOrgSelected} />
        </Card>
      )}

      {orgData && (
        <>
          <Card className="mb-6 p-5">
            <h2 className="text-lg font-bold text-text">{orgData.name}</h2>
            <div className="mt-2 grid grid-cols-1 gap-2 text-sm text-muted sm:grid-cols-3">
              <p>
                {t.planSlug}: <span className="ltr font-mono" dir="ltr">{orgData.slug}</span>
              </p>
              <p>{t.phone}: {orgData.phone ? <bdi dir="ltr">{orgData.phone}</bdi> : '—'}</p>
              <p>{t.subscription}: {subscriptionStatusLabel(t, orgData.subscription_status)}</p>
              <p className="sm:col-span-3">{t.address}: {orgData.address ?? '—'}</p>
            </div>
          </Card>

          {/* Phase 22B (white label): the org's own identity — the
              owner/admin edits it here; the super admin edits any
              org's identity from this same form. */}
          {(canManageOrg || isSuperAdmin) && (
            <OrgIdentityForm
              org={orgData}
              isSuperAdmin={isSuperAdmin}
              onSaved={() => void load()}
            />
          )}

          {/* Phase 17 Step 2: branches — every org has one default
              branch; new students/groups without a branch land there. */}
          <Card className="mb-6 p-5">
            <h2 className="mb-4 font-bold text-text">{t.branchesHeading}</h2>
            {branches && branches.items.length > 0 ? (
              <ul className="space-y-2">
                {branches.items.map((b) => (
                  <li
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm"
                  >
                    <span className="font-medium text-text">
                      {b.name === 'Main' || b.name === 'Main branch' ? t.mainBranch : b.name}
                      {b.is_default && (
                        <span className="ms-2 rounded-full bg-surface-muted px-2 py-0.5 text-xs text-muted">
                          {t.isDefault}
                        </span>
                      )}
                      {!b.is_active && (
                        <span className="ms-2 rounded-full bg-danger-soft px-2 py-0.5 text-xs text-danger">
                          {t.inactive}
                        </span>
                      )}
                    </span>
                    <span className="text-muted">
                      {b.address ?? '—'}
                      {b.phone ? <> · <bdi dir="ltr">{b.phone}</bdi></> : ''}
                    </span>
                    {canManageOrg && (
                      <span className="flex gap-2">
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
              <form onSubmit={createBranch} className="mt-6 border-t border-border pt-4">
                <h3 className="mb-3 font-semibold text-text">{t.addBranchHeading}</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field label={t.branchName}>
                    <Input
                      value={branchName}
                      onChange={(e) => setBranchName(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label={t.address}>
                    <Input value={branchAddress} onChange={(e) => setBranchAddress(e.target.value)} />
                  </Field>
                  <Field label={t.phone}>
                    <Input
                      value={branchPhone}
                      onChange={(e) => setBranchPhone(e.target.value)}
                      dir="ltr"
                      className="ltr text-left"
                    />
                  </Field>
                </div>
                <Button type="submit" className="mt-3" disabled={busy}>
                  {t.addBranchBtn}
                </Button>
              </form>
            )}
            {formError && <p role="alert" className="mt-3 text-sm font-medium text-danger">{formError}</p>}
          </Card>

          <Card className="p-5">
            <h2 className="mb-4 font-bold text-text">{t.membersHeading}</h2>
            {members && members.items.length > 0 ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-start text-muted">
                        <th className="py-2 text-start font-medium">{t.nameHeader}</th>
                        <th className="py-2 text-start font-medium">{t.email}</th>
                        <th className="py-2 text-start font-medium">{t.roleHeader}</th>
                        <th className="py-2 text-start font-medium">{t.actions}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {members.items.map((m) => (
                        <tr key={m.user_id} className="border-b border-border">
                          <td className="py-2 font-medium text-text">{m.full_name}</td>
                          <td className="py-2 ltr text-left" dir="ltr">
                            {m.email}
                          </td>
                          <td className="py-2">
                            {canManageOrg ? (
                              <Select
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
                            {canManageOrg && m.user_id !== user?.id && (
                              <Button variant="danger" onClick={() => setPendingConfirm({ kind: 'member', id: m.user_id })}>
                                {t.delete}
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination page={page} perPage={20} total={members.total} onPage={setPage} />
              </>
            ) : (
              <EmptyState />
            )}

            {canManageOrg && (
              <form onSubmit={addMember} className="mt-6 border-t border-border pt-4">
                <h3 className="mb-3 font-semibold text-text">{t.addMemberHeading}</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label={t.email}>
                    <Input
                      type="email"
                      value={memberEmail}
                      onChange={(e) => setMemberEmail(e.target.value)}
                      required
                      dir="ltr"
                      className="ltr text-left"
                    />
                  </Field>
                  <Field label={t.passwordLabel}>
                    <Input
                      type="password"
                      value={memberPassword}
                      onChange={(e) => setMemberPassword(e.target.value)}
                      required
                      dir="ltr"
                      className="ltr text-left"
                    />
                  </Field>
                  <Field label={t.fullNameLabel}>
                    <Input value={memberName} onChange={(e) => setMemberName(e.target.value)} />
                  </Field>
                  <Field label={t.roleHeader}>
                    <Select value={memberRole} onChange={(e) => setMemberRole(e.target.value)}>
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {roleLabel(t, r)}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Button type="submit" className="mt-3" disabled={busy}>
                  {t.addMemberBtn}
                </Button>
              </form>
            )}
            {formError && <p role="alert" className="mt-3 text-sm font-medium text-danger">{formError}</p>}
          </Card>
        </>
      )}
    </div>
  )
}
