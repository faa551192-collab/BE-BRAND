/**
 * Phone-first image upload helper (logo/signature/student photo/
 * homework photo). A phone photo is often 3–8 MB and 4000px wide;
 * the server caps logo/signature/student photos at 2 MB, so the
 * image is shrunk ON THE PHONE (canvas) before upload — the
 * teacher never sees a size error for a normal gallery photo.
 *
 * HEIC/HEIF (iPhone default) cannot be decoded by most browsers'
 * canvas and the server rejects it too, so it fails here with a
 * typed error the UI turns into plain Arabic guidance.
 */

export class UnsupportedImageError extends Error {
  constructor() {
    super('unsupported-image')
    this.name = 'UnsupportedImageError'
  }
}

const SUPPORTED = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
])

/** True for HEIC/HEIF by MIME type or file extension (some
 * Android pickers report an empty type for .heic files). */
export function isHeic(file: Pick<File, 'name' | 'type'>): boolean {
  const type = (file.type || '').toLowerCase()
  if (type === 'image/heic' || type === 'image/heif') return true
  return /\.(heic|heif)$/i.test(file.name || '')
}

export function isSupportedImage(
  file: Pick<File, 'name' | 'type'>,
): boolean {
  return SUPPORTED.has((file.type || '').toLowerCase())
}

/** Fit (w,h) inside maxDim×maxDim keeping aspect; never upscale. */
export function scaledDimensions(
  width: number,
  height: number,
  maxDim: number,
): { width: number; height: number } {
  if (width <= maxDim && height <= maxDim) return { width, height }
  const scale = maxDim / Math.max(width, height)
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

async function decode(
  file: File,
): Promise<{ source: CanvasImageSource; width: number; height: number; close?: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file)
      return {
        source: bmp,
        width: bmp.width,
        height: bmp.height,
        close: () => bmp.close(),
      }
    } catch {
      throw new UnsupportedImageError()
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new UnsupportedImageError())
      img.src = url
    })
    return { source: img, width: img.naturalWidth, height: img.naturalHeight }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Return a File ready to upload: already-small supported images
 * pass through untouched; larger ones are redrawn at most
 * maxDim×maxDim and re-encoded (PNG keeps transparency for
 * logos/signatures, JPEG otherwise). Throws UnsupportedImageError
 * for HEIC/HEIF and anything the browser cannot decode.
 */
export async function resizeImageFile(
  file: File,
  maxDim = 512,
  maxBytes = 2 * 1024 * 1024,
): Promise<File> {
  if (isHeic(file) || !isSupportedImage(file)) {
    throw new UnsupportedImageError()
  }
  let decoded: Awaited<ReturnType<typeof decode>>
  try {
    decoded = await decode(file)
  } catch (err) {
    // Browser cannot decode it but it already fits the server's
    // byte cap: let the server validate instead of blocking the
    // upload outright (a valid photo some browsers fail to decode
    // for canvas would otherwise be unuploadable).
    if (file.size <= maxBytes) return file
    throw err
  }
  const { source, width, height, close } = decoded
  try {
    const target = scaledDimensions(width, height, maxDim)
    const unchanged =
      target.width === width &&
      target.height === height &&
      file.size <= maxBytes
    if (unchanged) return file
    const canvas = document.createElement('canvas')
    canvas.width = target.width
    canvas.height = target.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new UnsupportedImageError()
    ctx.drawImage(source, 0, 0, target.width, target.height)
    const keepPng = file.type === 'image/png' || file.type === 'image/gif'
    const type = keepPng ? 'image/png' : 'image/jpeg'
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, type, 0.85),
    )
    if (!blob) throw new UnsupportedImageError()
    const base = (file.name || 'image').replace(/\.[^.]+$/, '')
    return new File([blob], `${base}.${keepPng ? 'png' : 'jpg'}`, { type })
  } finally {
    close?.()
  }
}
