import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import type { Member, Organization, Page } from '../lib/types'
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

const ROLES = ['ORGANIZATION_OWNER', 'ADMIN', 'TEACHER', 'ASSISTANT', 'STUDENT', 'PARENT'] as const

export default function Organizations() {
  const { user, org, canManageOrg } = useAuth()
  const [orgData, setOrgData] = useState<Organization | null>(null)
  const [members, setMembers] = useState<Page<Member> | null>(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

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
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    } finally {
      setLoading(false)
    }
  }, [orgId, page])

  useEffect(() => {
    void load()
  }, [load])

  const createOrg = async (e: FormEvent) => {
    e.preventDefault()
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
      toast.success('تم إنشاء المنظمة')
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const addMember = async (e: FormEvent) => {
    e.preventDefault()
    if (!orgId) return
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
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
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
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  const removeMember = async (userId: string) => {
    if (!orgId) return
    if (!window.confirm('حذف هذا العضو من المنظمة؟')) return
    setFormError(null)
    try {
      await api(`/organizations/${orgId}/members/${userId}`, { method: 'DELETE' })
      await load()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'خطأ غير معروف')
    }
  }

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />

  return (
    <div>
      <PageHeader title="المنظمات" subtitle="تفاصيل منظمتك وأعضاؤها" />

      {isSuperAdmin && (
        <Card className="mb-6 p-5">
          <h2 className="mb-4 font-bold text-text">إنشاء منظمة جديدة</h2>
          <form onSubmit={createOrg} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="اسم المنظمة">
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} required />
            </Field>
            <Field label="Slug (بالإنجليزية، بدون مسافات)">
              <Input
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                required
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label="بريد مالك المنظمة">
              <Input
                type="email"
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                required
                dir="ltr"
                className="ltr text-left"
              />
            </Field>
            <Field label="اسم مالك المنظمة">
              <Input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required />
            </Field>
            <Field label="كلمة مرور المالك">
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
              <Button type="submit">إنشاء المنظمة</Button>
            </div>
          </form>
          {formError && <p className="mt-3 text-sm text-danger">{formError}</p>}
        </Card>
      )}

      {!orgData && (
        <Card className="p-5">
          <EmptyState message="لا توجد منظمة محددة — سجّل الدخول بحساب عضو في منظمة، أو أنشئ منظمة جديدة كـ SUPER_ADMIN." />
        </Card>
      )}

      {orgData && (
        <>
          <Card className="mb-6 p-5">
            <h2 className="text-lg font-bold text-text">{orgData.name}</h2>
            <div className="mt-2 grid grid-cols-1 gap-2 text-sm text-muted sm:grid-cols-3">
              <p>
                Slug: <span className="ltr font-mono" dir="ltr">{orgData.slug}</span>
              </p>
              <p>الهاتف: {orgData.phone ?? '—'}</p>
              <p>الاشتراك: {orgData.subscription_status}</p>
              <p className="sm:col-span-3">العنوان: {orgData.address ?? '—'}</p>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="mb-4 font-bold text-text">الأعضاء</h2>
            {members && members.items.length > 0 ? (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-start text-muted">
                        <th className="py-2 text-start font-medium">الاسم</th>
                        <th className="py-2 text-start font-medium">البريد</th>
                        <th className="py-2 text-start font-medium">الدور</th>
                        <th className="py-2 text-start font-medium">إجراءات</th>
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
                                    {r}
                                  </option>
                                ))}
                              </Select>
                            ) : (
                              m.role
                            )}
                          </td>
                          <td className="py-2">
                            {canManageOrg && m.user_id !== user?.id && (
                              <Button variant="danger" onClick={() => void removeMember(m.user_id)}>
                                حذف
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
                <h3 className="mb-3 font-semibold text-text">إضافة عضو</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="البريد الإلكتروني">
                    <Input
                      type="email"
                      value={memberEmail}
                      onChange={(e) => setMemberEmail(e.target.value)}
                      required
                      dir="ltr"
                      className="ltr text-left"
                    />
                  </Field>
                  <Field label="كلمة المرور">
                    <Input
                      type="password"
                      value={memberPassword}
                      onChange={(e) => setMemberPassword(e.target.value)}
                      required
                      dir="ltr"
                      className="ltr text-left"
                    />
                  </Field>
                  <Field label="الاسم الكامل">
                    <Input value={memberName} onChange={(e) => setMemberName(e.target.value)} />
                  </Field>
                  <Field label="الدور">
                    <Select value={memberRole} onChange={(e) => setMemberRole(e.target.value)}>
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Button type="submit" className="mt-3">
                  إضافة العضو
                </Button>
              </form>
            )}
            {formError && <p className="mt-3 text-sm text-danger">{formError}</p>}
          </Card>
        </>
      )}
    </div>
  )
}
