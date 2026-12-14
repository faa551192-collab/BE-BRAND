import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Clock, PlayCircle, ShieldCheck } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { formatFileSize } from '../lib/format'
import { lessonEmbedUrl, withEnableJsApi } from '../lib/lessonEmbed'
import {
  useReportWatchSegments,
  useWatchLesson,
  useWatchProgress,
  type WatchSegment,
} from '../lib/queries-student'
import { Button, Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'
import { orgNameOrNeutral, useCurrentOrgIdentity } from '../lib/whiteLabel'

/** Real video duration (seconds from the API) as m:ss, or null. */
function formatDuration(seconds: number | null): string | null {
  if (seconds === null || seconds <= 0) return null
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

type Segment = WatchSegment

/**
 * Phase 20C watch tracker: the player reports only intervals it
 * really played. A seek jumps the segment (the skipped part never
 * gets a segment); a rate change closes the old segment first.
 * Segments shorter than 0.5 s are noise and dropped. The backend
 * unions the segments server-side, so watch % can never be faked
 * by replaying one part or claiming time that was skipped.
 */
class WatchTracker {
  private segStart: number | null = null
  private lastTime = 0
  private lastRate = 1
  private pending: Segment[] = []

  constructor(private report: (segs: Segment[]) => void) {}

  onPlay(time: number, rate: number) {
    this.segStart = time
    this.lastTime = time
    this.lastRate = rate
  }

  onTick(time: number, rate: number) {
    if (this.segStart === null) {
      this.onPlay(time, rate)
      return
    }
    // A jump bigger than normal playback progress is a seek.
    if (Math.abs(time - this.lastTime) > 1.5) {
      this.flush(this.lastTime)
      this.segStart = time
    } else if (rate !== this.lastRate) {
      this.flush(time)
      this.segStart = time
    }
    this.lastTime = time
    this.lastRate = rate
  }

  onPause(time: number) {
    this.flush(time)
    this.send()
  }

  /** Periodic heartbeat while playing: close the open segment at
   *  the current time and report what accumulated. */
  heartbeat(time: number) {
    if (this.segStart === null) return
    this.flush(time)
    this.segStart = time
    this.lastTime = time
    this.send()
  }

  private flush(end: number) {
    if (this.segStart !== null && end - this.segStart >= 0.5) {
      this.pending.push({
        start: this.segStart,
        end,
        playback_rate: this.lastRate,
      })
    }
    this.segStart = null
  }

  private send() {
    if (this.pending.length === 0) return
    const segs = this.pending
    this.pending = []
    this.report(segs)
  }
}

type YouTubePlayer = {
  getCurrentTime: () => number
  getPlaybackRate: () => number
  getPlayerState: () => number
  destroy: () => void
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement,
        opts: {
          events?: { onStateChange?: (e: { data: number }) => void }
        },
      ) => YouTubePlayer
      PlayerState?: { PLAYING: number; PAUSED: number; ENDED: number }
    }
    onYouTubeIframeAPIReady?: () => void
  }
}

/** Load the YouTube IFrame API once (needed for real currentTime /
 *  playbackRate on YouTube lessons — an <iframe> alone reports
 *  nothing). */
function loadYouTubeApi(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve()
  return new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      prev?.()
      resolve()
    }
    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const s = document.createElement('script')
      s.src = 'https://www.youtube.com/iframe_api'
      document.head.appendChild(s)
    }
  })
}

/**
 * WatchLesson (Phase 12, redesigned; Phase 20C: three sources +
 * real watch tracking): the protected video player — warm-light
 * chrome around the (dark) video area, big title, real duration/
 * size meta, and a
 * "next lesson" step built from the real materials list (same group
 * first, otherwise the next item in the list).
 *
 * Sources:
 * - upload: signed, expiring (15 min) watch URL, streamed from
 *   /api/v1/stream/{token}; <video> reports played segments.
 * - youtube: youtube-nocookie embed (rel=0, modestbranding=1) +
 *   IFrame API for real currentTime/playbackRate. The embed cannot
 *   fully block click-through to YouTube — the UI says so honestly.
 *   The embed URL is normalised client-side (lib/lessonEmbed) so a
 *   link lesson plays in-app even if the API returned no embed_url
 *   or a plain watch/view URL. Uploaded lessons keep playing via
 *   the signed URL regardless of the video-upload feature flag.
 * - drive: /preview embed. Drive offers no playback API, so no
 *   segments are reported for it and no % is shown — the UI says
 *   so instead of inventing watch time.
 *
 * Protection model (backend-enforced; the UI is only the display):
 * - The <video> element has controlsList="nodownload" and the
 *   context menu is disabled, so the browser offers no download
 *   affordance.
 * - The student's own name is shown as a visible watermark overlay
 *   on the player. Screenshots/screen recording cannot be fully
 *   blocked on the web — the watermark is the traceability /
 *   deterrent, and the UI copy says so for link lessons.
 */
export default function WatchLesson() {
  const { materialId } = useParams<{ materialId: string }>()
  const { org, user, isStudent } = useAuth()
  const { t, lang } = useLang()
  const [videoBroken, setVideoBroken] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const ytFrameRef = useRef<HTMLIFrameElement | null>(null)
  const trackerRef = useRef<WatchTracker | null>(null)

  const orgId = org?.organizationId

  const lessonQ = useWatchLesson(orgId, materialId, user?.full_name)
  // Identity-leak fix (Dec 14): the diagonal watermark is the
  // student + THEIR org (traceability stays, wrong brand goes).
  const { identity } = useCurrentOrgIdentity(orgId)
  const watermarkOrg = identity
    ? orgNameOrNeutral(identity, '')
    : ''
  const material = lessonQ.data?.material ?? null
  const watchUrl = lessonQ.data?.watchUrl ?? null
  const materials = lessonQ.data?.materials ?? []
  const studentName = lessonQ.data?.studentName ?? null
  const loading = !!orgId && !!materialId && lessonQ.isPending
  const error = lessonQ.isError
    ? lessonQ.error instanceof Error
      ? apiErrorLabel(t, lessonQ.error.message)
      : t.unknownError
    : null
  const load = async () => {
    setVideoBroken(false)
    await lessonQ.refetch()
  }

  // Progress is a nice-to-have; a failure never blocks watching
  // (the hook degrades to null).
  const progressQ = useWatchProgress(orgId, materialId, isStudent)
  const progress = progressQ.data ?? null

  const reportMutation = useReportWatchSegments(orgId, materialId)
  const reportSegments = useCallback(
    (segs: Segment[]) => {
      if (!orgId || !materialId) return
      // A failed heartbeat is dropped, not retried — the next
      // heartbeat reports the segments played after it.
      reportMutation.mutate(segs)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orgId, materialId],
  )

  useEffect(() => {
    trackerRef.current = new WatchTracker((segs) => reportSegments(segs))
  }, [reportSegments])

  // Upload player: heartbeat every 10 s while playing so a long
  // watch is reported even if the tab never pauses.
  useEffect(() => {
    if (!material || material.source_type !== 'upload') return
    const id = window.setInterval(() => {
      const v = videoRef.current
      const tracker = trackerRef.current
      if (v && tracker && !v.paused && !v.ended) {
        tracker.heartbeat(v.currentTime)
      }
    }, 10000)
    return () => window.clearInterval(id)
  }, [material, watchUrl])

  // Normalised in-app embed for link lessons (youtube-nocookie /
  // drive /preview), derived from embed_url or the pasted link.
  const embedUrl = material
    ? lessonEmbedUrl(material.source_type, material.embed_url, material.source_url)
    : null

  // YouTube player: IFrame API + 1 s poll while playing (the API
  // gives real currentTime/playbackRate; the plain iframe gives
  // nothing). The iframe keeps the nocookie embed URL with
  // enablejsapi=1 appended.
  useEffect(() => {
    if (!material || material.source_type !== 'youtube' || !embedUrl) return
    let player: YouTubePlayer | null = null
    let poll: number | undefined
    let heartbeat: number | undefined
    let cancelled = false
    void loadYouTubeApi().then(() => {
      if (cancelled || !ytFrameRef.current || !window.YT) return
      player = new window.YT.Player(ytFrameRef.current, {
        events: {
          onStateChange: (e) => {
            const tracker = trackerRef.current
            if (!tracker || !player) return
            if (e.data === 1) {
              tracker.onPlay(player.getCurrentTime(), player.getPlaybackRate())
            } else if (e.data === 2 || e.data === 0) {
              tracker.onPause(player.getCurrentTime())
            }
          },
        },
      })
      poll = window.setInterval(() => {
        if (!player) return
        try {
          if (player.getPlayerState() === 1) {
            trackerRef.current?.onTick(
              player.getCurrentTime(),
              player.getPlaybackRate(),
            )
          }
        } catch {
          // Player not ready yet; the next poll retries.
        }
      }, 1000)
      heartbeat = window.setInterval(() => {
        if (!player) return
        try {
          if (player.getPlayerState() === 1) {
            trackerRef.current?.heartbeat(player.getCurrentTime())
          }
        } catch {
          // Not ready yet.
        }
      }, 15000)
    })
    return () => {
      cancelled = true
      if (poll !== undefined) window.clearInterval(poll)
      if (heartbeat !== undefined) window.clearInterval(heartbeat)
      try {
        // Report the final played interval instead of losing it
        // between heartbeats when the student leaves the page.
        if (player && player.getPlayerState() === 1) {
          trackerRef.current?.onPause(player.getCurrentTime())
        }
        player?.destroy()
      } catch {
        // Already gone.
      }
    }
  }, [material, embedUrl])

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
  // A material without source_type is an upload (pre-20C shape).
  const sourceType = material?.source_type ?? 'upload'
  // Step 5: a lesson whose source is a direct external video URL
  // (e.g. a sample/seed .mp4) plays in the same protected player
  // with the watermark, even without an embed URL.
  const externalVideoUrl =
    material && !material.embed_url && material.source_url &&
    /\.(mp4|webm|mov)(\?|$)/i.test(material.source_url)
      ? material.source_url
      : null
  const playable =
    material !== null &&
    (sourceType === 'upload'
      ? watchUrl !== null || externalVideoUrl !== null
      : embedUrl !== null || externalVideoUrl !== null)
  if (!material || !playable) {
    return (
      <div>
        <PageHeader title={t.watchLessonTitle} />
        <Card className="p-6">
          <EmptyState
            message={t.videoBrokenEmpty}
          />
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button onClick={() => void load()}>{t.retry}</Button>
            <Link to={isStudent ? '/?section=learn' : '/'}>
              <Button variant="secondary">{t.backToMyPage}</Button>
            </Link>
          </div>
        </Card>
      </div>
    )
  }

  const duration = formatDuration(material.duration_seconds)
  const isUpload = sourceType === 'upload'
  const isYoutube = sourceType === 'youtube'

  return (
    <div className="animate-fade-up space-y-5">
      {/* Warm header: peach hero card, dark text */}
      <div className="bb-hero animate-fade-up relative overflow-hidden p-6 sm:p-8">
        <span className="cinema-word absolute -bottom-5 start-0 whitespace-nowrap text-[72px] leading-none sm:text-[110px]" aria-hidden="true">
          LESSON
        </span>
        <div className="relative">
          <Link
            to={isStudent ? '/?section=learn' : '/'}
            className="inline-flex min-h-12 items-center gap-1.5 text-sm font-semibold text-text underline-offset-4 transition hover:underline"
          >
            {lang === 'ar' ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
            {t.backToMyPage}
          </Link>
          <h1 className="mt-3 break-words text-2xl font-black leading-snug sm:text-3xl">
            {material.title}
            <span className="text-accent" aria-hidden="true">.</span>
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-medium text-text">
            <span className="bb-chip rounded-full bg-surface/70 px-3 py-1.5">
              {material.group_name ?? t.generalLesson}
            </span>
            <span className="bb-chip rounded-full bg-surface/70 px-3 py-1.5">
              {material.source_type === 'drive'
                ? t.sourceDrive
                : isYoutube
                  ? t.sourceYoutube
                  : t.sourceUpload}
            </span>
            {duration && (
              <span className="bb-chip inline-flex items-center gap-1 rounded-full bg-surface/70 px-3 py-1.5 ltr" dir="ltr">
                <Clock className="h-3.5 w-3.5" />
                {duration}
              </span>
            )}
            {material.file_size_bytes !== null && material.file_size_bytes > 0 && (
              <span className="bb-chip rounded-full bg-surface/70 px-3 py-1.5 ltr" dir="ltr">
                {formatFileSize(material.file_size_bytes, lang)}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Player */}
      <div className="overflow-hidden rounded-[2rem] border border-border bg-black shadow-lg">
        <div
          className="relative aspect-video w-full"
          data-testid="lesson-player"
          onContextMenu={(e) => e.preventDefault()}
        >
          {videoBroken ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="font-bold text-white">
                {t.videoBrokenTitle}
              </p>
              <p className="max-w-md text-sm text-on-media-muted">
                {t.videoBrokenBody}
              </p>
              <Button onClick={() => void load()}>{t.retry}</Button>
            </div>
          ) : (isUpload && watchUrl) || externalVideoUrl ? (
            <video
              ref={videoRef}
              key={watchUrl ?? externalVideoUrl ?? ''}
              src={watchUrl ?? externalVideoUrl ?? undefined}
              onError={() => setVideoBroken(true)}
              controls
              controlsList="nodownload"
              disablePictureInPicture
              className="h-full w-full"
              data-testid="lesson-video"
              onPlay={(e) =>
                trackerRef.current?.onPlay(e.currentTarget.currentTime, e.currentTarget.playbackRate)
              }
              onPause={(e) =>
                trackerRef.current?.onPause(e.currentTarget.currentTime)
              }
              onEnded={(e) =>
                trackerRef.current?.onPause(e.currentTarget.currentTime)
              }
              onTimeUpdate={(e) =>
                trackerRef.current?.onTick(e.currentTarget.currentTime, e.currentTarget.playbackRate)
              }
            />
          ) : embedUrl ? (
            <iframe
              ref={isYoutube ? ytFrameRef : undefined}
              key={embedUrl}
              src={isYoutube ? withEnableJsApi(embedUrl) : embedUrl}
              title={material.title}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="h-full w-full border-0"
              data-testid="lesson-embed"
            />
          ) : null}
          {/* Visible watermark: the student's own name, bottom corner + faint diagonal. */}
          {studentName && (
            <>
              <span
                data-testid="lesson-watermark"
                className="pointer-events-none absolute bottom-3 end-3 max-w-[75%] truncate rounded-md bg-black/55 px-2.5 py-1 text-xs font-bold text-white/90"
              >
                {studentName}
              </span>
              <span className="pointer-events-none absolute left-1/2 top-1/2 max-w-full -translate-x-1/2 -translate-y-1/2 -rotate-12 select-none truncate px-4 text-2xl font-extrabold text-white/10">
                {watermarkOrg ? `${studentName} · ${watermarkOrg}` : studentName}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Watch progress (students see their own real progress). */}
      {isStudent && progress && (
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="font-bold text-text">{t.watchProgress}</span>
            <span className="text-muted">
              {fmt(t.watchedSeconds, { seconds: Math.round(progress.watched_seconds) })}
              {progress.watch_pct !== null &&
                ` · ${fmt(t.watchPct, { pct: Math.round(progress.watch_pct) })}`}
              {progress.high_speed ? ` · ${t.highSpeedFlag}` : ''}
            </span>
          </div>
          {progress.watch_pct !== null && (
            <div className="bb-progress mt-3" aria-hidden="true">
              <i style={{ width: `${Math.min(100, progress.watch_pct)}%` }} />
            </div>
          )}
        </Card>
      )}

      {/* Under the player: protection note + next lesson */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <p className="flex items-center gap-2 text-xs text-muted">
            <ShieldCheck className="h-4 w-4 shrink-0 text-success" />
            {isUpload ? t.watchProtectionNote : t.lessonLinkWatchNote}
          </p>
          {isYoutube && (
            <p className="text-xs text-muted">{t.youtubeWatchNote}</p>
          )}
          {material.source_type === 'drive' && (
            <p className="text-xs text-muted">{t.driveWatchNote}</p>
          )}
        </div>
        {nextLesson && (
          <Link to={`/watch/${nextLesson.id}`} className="min-w-0 max-w-full">
            <Button className="max-w-full">
              <PlayCircle className="h-4 w-4 shrink-0" />
              <span className="min-w-0 truncate">{fmt(t.nextLesson, { title: nextLesson.title })}</span>
              {lang === 'ar' ? <ArrowLeft className="h-4 w-4 shrink-0" /> : <ArrowRight className="h-4 w-4 shrink-0" />}
            </Button>
          </Link>
        )}
      </div>
    </div>
  )
}
