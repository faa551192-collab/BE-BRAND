import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowRight, ShieldCheck } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { API_URL, api, qs } from '../lib/api'
import type { LearningMaterial, Student, WatchUrl } from '../lib/types'
import { resolveWatchUrl } from '../lib/types'
import { Button, Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'

/**
 * WatchLesson (Phase 12): the protected video player.
 *
 * Protection model (backend-enforced; the UI is only the display):
 * - The video is never served from a public file path. The page mints a
 *   signed, expiring (15 min) watch URL through the API, and the browser
 *   streams it from /api/v1/stream/{token} — the token is HMAC-signed,
 *   purpose-bound, and re-checked against the student's scope at stream
 *   time, so unenrolling a student kills outstanding links.
 * - The <video> element has controlsList="nodownload" and the context
 *   menu is disabled, so the browser offers no download affordance.
 * - The student's own name is shown as a visible watermark overlay on
 *   the player (a client-side deterrent; a server-side burned-in
 *   watermark is a later phase).
 */
export default function WatchLesson() {
  const { materialId } = useParams<{ materialId: string }>()
  const { org, user } = useAuth()
  const [material, setMaterial] = useState<LearningMaterial | null>(null)
  const [watchUrl, setWatchUrl] = useState<string | null>(null)
  const [studentName, setStudentName] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const orgId = org?.organizationId

  const load = useCallback(async () => {
    if (!orgId || !materialId) return
    setLoading(true)
    setError(null)
    try {
      const [m, w] = await Promise.all([
        api<LearningMaterial>(
          `/learning-materials/${materialId}${qs({ organization_id: orgId })}`,
        ),
        api<WatchUrl>(
          `/learning-materials/${materialId}/watch${qs({ organization_id: orgId })}`,
        ),
      ])
      setMaterial(m)
      setWatchUrl(resolveWatchUrl(w.watch_url, API_URL))
      // The watermark carries the student's own name; fall back to the
      // account name for roles that are not linked students (teachers).
      try {
        const me = await api<Student>(`/me/student${qs({ organization_id: orgId })}`)
        setStudentName(me.full_name)
      } catch {
        setStudentName(user?.full_name ?? null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    } finally {
      setLoading(false)
    }
  }, [orgId, materialId, user?.full_name])

  useEffect(() => {
    void load()
  }, [load])

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />
  if (!material || !watchUrl) {
    return (
      <div>
        <PageHeader title="مشاهدة الدرس" />
        <Card className="p-5">
          <EmptyState message="الدرس ده مش متاح ليك." />
          <div className="mt-4 text-center">
            <Link to="/">
              <Button variant="secondary">رجوع لصفحتي</Button>
            </Link>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div>
      <PageHeader title={material.title} subtitle={material.group_name ?? 'درس عام'} />

      <Card className="overflow-hidden">
        <div
          className="relative aspect-video w-full bg-black"
          data-testid="lesson-player"
          onContextMenu={(e) => e.preventDefault()}
        >
          <video
            key={watchUrl}
            src={watchUrl}
            controls
            controlsList="nodownload"
            disablePictureInPicture
            className="h-full w-full"
            data-testid="lesson-video"
          />
          {/* Visible watermark: the student's own name, bottom corner + faint diagonal. */}
          {studentName && (
            <>
              <span className="pointer-events-none absolute bottom-3 end-3 rounded-md bg-black/55 px-2.5 py-1 text-xs font-bold text-white/90">
                {studentName}
              </span>
              <span className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-12 select-none whitespace-nowrap text-2xl font-extrabold text-white/10">
                {studentName} · Be Brand
              </span>
            </>
          )}
        </div>
      </Card>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          رابط المشاهدة ده مؤقت ومربوط بحسابك — مينفعش يتنسخ أو يتحمّل.
        </p>
        <Link to="/">
          <Button variant="secondary">
            <ArrowRight className="h-4 w-4" /> رجوع لصفحتي
          </Button>
        </Link>
      </div>
    </div>
  )
}
