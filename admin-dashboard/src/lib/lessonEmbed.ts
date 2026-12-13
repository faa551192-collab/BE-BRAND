/**
 * Embedded-player URL for link lessons (YouTube / Google Drive).
 *
 * The backend normally derives `embed_url` when the link lesson is
 * created. This client-side normalisation is the safety net so a
 * link lesson still plays inside the app when `embed_url` is missing
 * or points at the plain watch/view page:
 * - YouTube always embeds via youtube-nocookie.com (no tracking
 *   cookies until play), whatever shape the teacher pasted
 *   (watch?v=, youtu.be/, shorts/, live/, or an embed URL).
 * - Drive always embeds via /file/d/<id>/preview, whatever shape
 *   was pasted (/view, /edit, open?id=, uc?id=).
 * Returns null for uploads and for links whose id cannot be found
 * (the caller then shows the broken-video state instead of an
 * iframe that would 404 or bounce the student out of the app).
 * A backend-derived embed_url we cannot parse is passed through
 * unchanged — the server already validated it at creation time.
 */

const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,}$/
const DRIVE_ID = /^[A-Za-z0-9_-]{10,}$/

function youtubeId(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  const host = url.hostname.replace(/^(www\.|m\.)/, '')
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0] ?? ''
    return YOUTUBE_ID.test(id) ? id : null
  }
  if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return null
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts[0] === 'watch') {
    const id = url.searchParams.get('v') ?? ''
    return YOUTUBE_ID.test(id) ? id : null
  }
  if (['embed', 'shorts', 'live', 'v'].includes(parts[0] ?? '')) {
    const id = parts[1] ?? ''
    return YOUTUBE_ID.test(id) ? id : null
  }
  return null
}

function driveId(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  const host = url.hostname.replace(/^www\./, '')
  if (host !== 'drive.google.com' && host !== 'docs.google.com') return null
  const parts = url.pathname.split('/').filter(Boolean)
  // /file/d/<id>/view|preview|edit
  if (parts[0] === 'file' && parts[1] === 'd') {
    const id = parts[2] ?? ''
    return DRIVE_ID.test(id) ? id : null
  }
  // /open?id=<id>, /uc?id=<id>
  const id = url.searchParams.get('id') ?? ''
  return DRIVE_ID.test(id) ? id : null
}

export function lessonEmbedUrl(
  sourceType: string,
  embedUrl: string | null,
  sourceUrl: string | null,
): string | null {
  if (sourceType === 'youtube') {
    const id =
      (embedUrl ? youtubeId(embedUrl) : null) ??
      (sourceUrl ? youtubeId(sourceUrl) : null)
    if (id) {
      return `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1`
    }
    return embedUrl
  }
  if (sourceType === 'drive') {
    const id =
      (embedUrl ? driveId(embedUrl) : null) ??
      (sourceUrl ? driveId(sourceUrl) : null)
    if (id) return `https://drive.google.com/file/d/${id}/preview`
    return embedUrl
  }
  return null
}

/** Append enablejsapi=1 (YouTube IFrame API) with the right separator. */
export function withEnableJsApi(embedUrl: string): string {
  if (/[?&]enablejsapi=/.test(embedUrl)) return embedUrl
  return `${embedUrl}${embedUrl.includes('?') ? '&' : '?'}enablejsapi=1`
}
