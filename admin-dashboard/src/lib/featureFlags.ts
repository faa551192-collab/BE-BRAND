/**
 * Feature flags (build-time, Vite env).
 *
 * Video upload: DISABLED by default (owner decision). Teachers add
 * lessons from YouTube / Google Drive links only; the upload code
 * (form option, file field, useUploadLesson, POST
 * /learning-materials/upload) stays in the codebase untouched so it
 * can be switched back on by setting VITE_VIDEO_UPLOAD_ENABLED=true
 * in the host dashboard and rebuilding — no code change needed.
 * Already-uploaded lessons are unaffected either way: they keep
 * listing and playing through the signed watch URL.
 *
 * Read at call time (not cached at module load) so tests can stub
 * the env per case; in production the value is inlined by Vite.
 */
export function isVideoUploadEnabled(
  env: { VITE_VIDEO_UPLOAD_ENABLED?: string } = import.meta.env,
): boolean {
  const value = env.VITE_VIDEO_UPLOAD_ENABLED?.trim().toLowerCase()
  return value === 'true' || value === '1' || value === 'yes' || value === 'on'
}
