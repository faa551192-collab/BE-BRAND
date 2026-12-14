/**
 * UploadField (internals wave I1) — THE one upload surface.
 * Adapted from the owner's reel reference (drag feedback, progress,
 * retry) into Be Brand identity; not copied.
 *
 * Every detail the owner rule demands («تظبيط الشغل أهم من الشغل
 * نفسه»):
 *  - big >=48px tap target, Arabic labels, phone-first;
 *  - drag-over feedback: border + glow + label change, so the
 *    teacher sees the drop will land before letting go;
 *  - per-file rows: thumbnail (images) or type icon, name, type +
 *    human size, live progress % + bar while uploading;
 *  - failure keeps the file in place with an Arabic error and a
 *    «حاول تاني» retry — never re-pick the photo from the gallery;
 *  - client-side type/size validation with Arabic messages before
 *    any bytes move;
 *  - success is shown only after the parent's upload promise
 *    resolves (100% sent is not success).
 *
 * The parent owns the actual request: `onUpload(file, onProgress)`
 * (use uploadWithProgress from lib/api for real progress). This
 * component owns queue state, so single and multi uploads share
 * one behaviour. `prepare` lets a caller shrink an image first
 * (resizeImageFile) — the row shows the prepared file's size.
 */
import { useEffect, useId, useRef, useState } from 'react'
import {
  CheckCircle2,
  FileText,
  ImagePlus,
  Loader2,
  RotateCcw,
  Trash2,
  TriangleAlert,
  UploadCloud,
} from 'lucide-react'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { formatFileSize } from '../lib/format'
import { cn } from '../lib/utils'

export type UploadStatus = 'uploading' | 'done' | 'error'

export interface UploadItem {
  id: string
  file: File
  status: UploadStatus
  /** 0–100 while uploading. */
  progress: number
  /** Estimated seconds remaining (owner upload standard), from the
   *  observed transfer rate; null until progress moves. */
  etaSeconds: number | null
  error: string | null
  previewUrl: string | null
}

export interface UploadFieldProps {
  /** Button label, e.g. «ارفع اللوجو من موبايلك». */
  label: string
  /** input accept attribute, e.g. "image/*" or ".pdf,image/*". */
  accept?: string
  /** input capture attribute — "environment" opens the phone
   *  camera directly (homework photos); omit for gallery/files. */
  capture?: 'user' | 'environment'
  multiple?: boolean
  /** Client-side cap; larger files are refused in Arabic. */
  maxBytes?: number
  disabled?: boolean
  /** Perform the upload; report 0–100 via onProgress; throw on failure. */
  onUpload: (file: File, onProgress: (percent: number) => void) => Promise<void>
  /** Optional pre-upload transform (e.g. resizeImageFile). */
  prepare?: (file: File) => Promise<File>
  /** Map a thrown error to display text (default: err.message). */
  formatError?: (err: unknown) => string
  /** Hide finished rows (single-image fields whose preview lives
   *  elsewhere, e.g. OrgIdentityForm's logo preview). */
  hideDone?: boolean
  className?: string
}

let nextId = 0

function typeLabel(file: File): string {
  const ext = file.name.includes('.')
    ? file.name.split('.').pop()?.toUpperCase()
    : undefined
  if (ext) return ext
  return (file.type.split('/').pop() || 'FILE').toUpperCase()
}

function accepts(file: File, accept?: string): boolean {
  if (!accept) return true
  return accept
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .some((part) => {
      if (!part) return false
      if (part.startsWith('.')) return file.name.toLowerCase().endsWith(part)
      if (part.endsWith('/*')) return file.type.toLowerCase().startsWith(part.slice(0, -1))
      return file.type.toLowerCase() === part
    })
}

export function UploadField({
  label,
  accept,
  capture,
  multiple = false,
  maxBytes,
  disabled = false,
  onUpload,
  prepare,
  formatError,
  hideDone = false,
  className = '',
}: UploadFieldProps) {
  const { t, lang } = useLang()
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [items, setItems] = useState<UploadItem[]>([])
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)

  // Revoke object URLs on unmount so previews don't leak memory.
  const itemsRef = useRef(items)
  itemsRef.current = items
  useEffect(
    () => () => {
      for (const item of itemsRef.current) {
        if (item.previewUrl && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(item.previewUrl)
        }
      }
    },
    [],
  )

  const patch = (id: string, changes: Partial<UploadItem>) =>
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...changes } : item)),
    )

  const runUpload = async (item: UploadItem) => {
    patch(item.id, {
      status: 'uploading',
      progress: 0,
      etaSeconds: null,
      error: null,
    })
    try {
      const ready = prepare ? await prepare(item.file) : item.file
      if (ready !== item.file) patch(item.id, { file: ready })
      const startedAt = Date.now()
      await onUpload(ready, (percent) => {
        const progress = Math.max(0, Math.min(100, percent))
        const elapsed = (Date.now() - startedAt) / 1000
        const etaSeconds =
          progress > 0 && progress < 100 && elapsed > 0.3
            ? Math.max(1, Math.ceil((elapsed * (100 - progress)) / progress))
            : null
        patch(item.id, { progress, etaSeconds })
      })
      patch(item.id, {
        status: 'done',
        progress: 100,
        etaSeconds: null,
        error: null,
      })
    } catch (err) {
      patch(item.id, {
        status: 'error',
        error:
          formatError?.(err) ??
          (err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError),
      })
    }
  }

  const addFiles = (files: File[]) => {
    if (disabled || files.length === 0) return
    const picked = multiple ? files : files.slice(0, 1)
    const fresh: UploadItem[] = picked.map((file) => {
      const id = `upload-${++nextId}`
      const base: UploadItem = {
        id,
        file,
        status: 'uploading',
        progress: 0,
        etaSeconds: null,
        error: null,
        previewUrl:
          file.type.startsWith('image/') &&
          typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(file)
            : null,
      }
      if (!accepts(file, accept)) {
        return { ...base, status: 'error' as const, error: t.uploadBadType }
      }
      if (maxBytes && file.size > maxBytes) {
        return {
          ...base,
          status: 'error' as const,
          error: fmt(t.uploadTooLarge, { max: formatFileSize(maxBytes, lang) }),
        }
      }
      return base
    })
    setItems((prev) => (multiple ? [...prev, ...fresh] : fresh))
    for (const item of fresh) {
      if (item.status === 'uploading') void runUpload(item)
    }
  }

  const remove = (item: UploadItem) => {
    if (item.previewUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(item.previewUrl)
    }
    setItems((prev) => prev.filter((i) => i.id !== item.id))
  }

  const visible = hideDone ? items.filter((i) => i.status !== 'done') : items
  const busy = items.some((i) => i.status === 'uploading')

  return (
    <div className={className}>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || busy}
        aria-label={label}
        data-dragging={dragging || undefined}
        onClick={() => !disabled && !busy && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !disabled && !busy) {
            e.preventDefault()
            inputRef.current?.click()
          }
        }}
        onDragEnter={(e) => {
          e.preventDefault()
          dragDepth.current += 1
          if (!disabled) setDragging(true)
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={() => {
          dragDepth.current = Math.max(0, dragDepth.current - 1)
          if (dragDepth.current === 0) setDragging(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          dragDepth.current = 0
          setDragging(false)
          addFiles(Array.from(e.dataTransfer.files))
        }}
        className={cn(
          'flex min-h-14 w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-5 py-4 text-center transition',
          dragging
            ? 'border-accent bg-accent-soft shadow-[0_0_0_4px_var(--accent-soft)]'
            : 'border-border bg-surface hover:border-accent/60 hover:bg-surface-muted',
          (disabled || busy) && 'pointer-events-none opacity-60',
        )}
      >
        <span
          className={cn(
            'flex items-center gap-2 text-base font-bold',
            dragging ? 'text-accent-soft-text' : 'text-text',
          )}
        >
          {dragging ? (
            <UploadCloud className="h-6 w-6 shrink-0" aria-hidden="true" />
          ) : (
            <ImagePlus className="h-6 w-6 shrink-0 text-accent" aria-hidden="true" />
          )}
          {dragging ? t.uploadDropActive : label}
        </span>
        {!dragging && (
          <span className="text-sm text-muted">
            {t.uploadChoose} · {t.uploadDropHere}
          </span>
        )}
      </div>
      <input
        ref={inputRef}
        id={inputId}
        aria-hidden="true"
        tabIndex={-1}
        type="file"
        accept={accept}
        capture={capture}
        multiple={multiple}
        disabled={disabled}
        className="hidden"
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />

      {visible.length > 0 && (
        <ul className="mt-3 space-y-2">
          {visible.map((item) => (
            <li
              key={item.id}
              className={cn(
                'flex items-center gap-3 rounded-2xl border p-3',
                item.status === 'error'
                  ? 'border-danger/40 bg-danger-soft'
                  : 'border-border bg-surface',
              )}
            >
              {item.previewUrl ? (
                <img
                  src={item.previewUrl}
                  alt=""
                  className="h-14 w-14 shrink-0 rounded-xl border border-border object-cover"
                />
              ) : (
                <span
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-muted"
                  aria-hidden="true"
                >
                  <FileText className="h-6 w-6" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-text" dir="auto">
                  {item.file.name}
                </p>
                <p className="text-xs text-muted">
                  <bdi>{typeLabel(item.file)}</bdi> ·{' '}
                  <bdi>{formatFileSize(item.file.size, lang)}</bdi>
                </p>
                {item.status === 'uploading' && (
                  <div className="mt-2">
                    <div
                      role="progressbar"
                      aria-valuenow={item.progress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={fmt(t.uploadUploading, { pct: item.progress })}
                      className="h-2 overflow-hidden rounded-full bg-surface-muted"
                    >
                      <div
                        className="h-full rounded-full bg-accent transition-[width] duration-200"
                        style={{ width: `${item.progress}%` }}
                      />
                    </div>
                    <p className="mt-1 text-xs font-medium text-muted">
                      {fmt(t.uploadUploading, { pct: item.progress })}
                      {item.etaSeconds !== null &&
                        ` · ${fmt(t.uploadEta, { seconds: item.etaSeconds })}`}
                    </p>
                  </div>
                )}
                {item.status === 'done' && (
                  <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-success-soft-text">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    {t.uploadDone}
                  </p>
                )}
                {item.status === 'error' && (
                  <p role="alert" className="mt-1 flex items-start gap-1 text-sm font-medium text-danger">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      {t.uploadFailed}
                      {item.error ? `: ${item.error}` : ''}
                    </span>
                  </p>
                )}
              </div>
              {item.status === 'uploading' && (
                <Loader2
                  className="h-5 w-5 shrink-0 animate-spin text-accent"
                  aria-hidden="true"
                />
              )}
              {item.status === 'error' && (
                <button
                  type="button"
                  onClick={() => void runUpload(item)}
                  className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-sm font-bold text-on-accent hover:bg-accent-strong"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  {t.uploadRetry}
                </button>
              )}
              {item.status !== 'uploading' && (
                <button
                  type="button"
                  aria-label={t.uploadRemove}
                  onClick={() => remove(item)}
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-muted hover:bg-surface-muted hover:text-danger"
                >
                  <Trash2 className="h-5 w-5" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
