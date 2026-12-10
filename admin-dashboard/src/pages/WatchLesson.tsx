import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Clock, PlayCircle, ShieldCheck } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { API_URL, api, qs } from '../lib/api'
import { fmt, useLang } from '../lib/i18n'
import type { LearningMaterial, Page, Student, WatchUrl } from '../lib/types'
import { resolveWatchUrl } from '../lib/types'
import { Button, Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'

/** Real video duration (seconds from the API) as m:ss, or null. */
function formatDuration(seconds: number | null): string | null {
  if (seconds === null || seconds <= 0) return null
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/**
 * WatchLesson (Phase 12, redesigned): the protected video player as a
 * small theater — dark stage, big title, real duration/size meta, and
 * a "next lesson" step built from the real materials list (same group
 * first, otherwise the next item in the list).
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
  const { t } = useLang()
  const [material, setMaterial] = useState<LearningMaterial | null>(null)
  const [watchUrl, setWatchUrl] = useState<string | null>(null)
  const [studentName, setStudentName] = useState<string | null>(null)
  const [materials, setMaterials] = useState<LearningMaterial[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const orgId = org?.organizationId

  const load = useCallback(async () => {
    if (!orgId || !materialId) return
    setLoading(true)
    setError(null)
    try {
      const [m, w, list] = await Promise.all([
        api<LearningMaterial>(
          `/learning-materials/${materialId}${qs({ organization_id: orgId })}`,
        ),
        api<WatchUrl>(
          `/learning-materials/${materialId}/watch${qs({ organization_id: orgId })}`,
        ),
        api<Page<LearningMaterial>>(
          `/learning-materials${qs({ organization_id: orgId, per_page: 20 })}`,
        ),
      ])
      setMaterial(m)
      setWatchUrl(resolveWatchUrl(w.watch_url, API_URL))
      setMaterials(list.items)
      // The watermark carries the student's own name; fall back to the
      // account name for roles that are not linked students (teachers).
      try {
        const me = await api<Student>(`/me/student${qs({ organization_id: orgId })}`)
        setStudentName(me.full_name)
      } catch {
        setStudentName(user?.full_name ?? null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, materialId, user?.full_name])

  useEffect(() => {
    void load()
  }, [load])

  // Next lesson after the current one: same group first, otherwise the
  // next item in the list. Purely from the real materials list.
  const nextLesson = useMemo(() => {
    if (!material) return null
    const idx = materials.findIndex((x) => x.id === material.id)
    if (idx === -1) return null
    const sameGroup = materials
      .slice(idx + 1)
      .find((x) => x.group_id === material.group_id)
    return sameGroup ?? materials[idx + 1] ?? null
  }, [materials, material])

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />
  if (!material || !watchUrl) {
    return (
      <div>
        <PageHeader title={t.watchLessonTitle} />
        <Card className="p-6">
          <EmptyState message={t.lessonNotAvailable} />
          <div className="mt-4 text-center">
            <Link to="/">
              <Button variant="secondary">{t.backToMyPage}</Button>
            </Link>
          </div>
        </Card>
      </div>
    )
  }

  const duration = formatDuration(material.duration_seconds)

  return (
    <div className="animate-fade-up space-y-5">
      {/* Theater header */}
      <div className="relative overflow-hidden rounded-3xl border border-border bg-[#101012] p-6 text-white shadow-2xl sm:p-8">
        <span className="cinema-word absolute -bottom-5 start-0 whitespace-nowrap text-[72px] leading-none sm:text-[110px]" aria-hidden="true">
          LESSON
        </span>
        <div className="cinema-glow pointer-events-none absolute -top-20 end-0 h-64 w-64 rounded-full" aria-hidden="true" />
        <div className="relative">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-300 transition hover:text-white"
          >
            <ArrowRight className="h-4 w-4" />
            {t.backToMyPage}
          </Link>
          <h1 className="mt-3 text-2xl font-black leading-snug sm:text-3xl">
            {material.title}
            <span className="text-accent" aria-hidden="true">.</span>
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-300">
            <span className="rounded-full bg-white/10 px-3 py-1.5">
              {material.group_name ?? t.generalLesson}
            </span>
            {duration && (
              <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 ltr" dir="ltr">
                <Clock className="h-3.5 w-3.5" />
                {duration}
              </span>
            )}
            {material.file_size_bytes > 0 && (
              <span className="rounded-full bg-white/10 px-3 py-1.5 ltr" dir="ltr">
                {(material.file_size_bytes / 1024 / 1024).toFixed(1)} MB
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Player */}
      <div className="overflow-hidden rounded-3xl border border-border bg-black shadow-lg">
        <div
          className="relative aspect-video w-full"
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
      </div>

      {/* Under the player: protection note + next lesson */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-xs text-muted">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
          {t.watchProtectionNote}
        </p>
        {nextLesson ? (
          <Link to={`/watch/${nextLesson.id}`}>
            <Button>
              <PlayCircle className="h-4 w-4" />
              {fmt(t.nextLesson, { title: nextLesson.title })}
              <ArrowLeft className="h-4 w-4" />
            </Button>
          </Link>
        ) : (
          <Link to="/">
            <Button variant="secondary">
              <ArrowRight className="h-4 w-4" /> {t.backToMyPage}
            </Button>
          </Link>
        )}
      </div>
    </div>
  )
}
