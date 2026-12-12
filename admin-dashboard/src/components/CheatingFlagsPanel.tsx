/**
 * Cheating-signals panel (Phase 23B, §23.7).
 * Flags for the teacher's review ONLY — fast answers, identical
 * answer patterns, same device. Marks are never changed and nobody
 * is auto-punished; the panel says so in plain words.
 */
import { toast } from 'sonner'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { useCheatingFlags } from '../lib/queries-finance'
import { Button, Spinner } from './ui'

export default function CheatingFlagsPanel({
  orgId,
  examId,
}: {
  orgId: string
  examId: string
}) {
  const { t } = useLang()
  const flagsM = useCheatingFlags(orgId, examId)
  const flags = flagsM.data ?? null
  const loading = flagsM.isPending

  const load = async () => {
    try {
      await flagsM.mutateAsync()
    } catch (err) {
      toast.error(
        err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError,
      )
    }
  }

  return (
    <div className="rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text">{t.cheatingFlagsTitle}</h3>
        <Button variant="secondary" onClick={() => void load()} disabled={loading}>
          {t.cheatingCheckBtn}
        </Button>
      </div>
      <p className="mt-1 text-sm text-muted">{t.cheatingFlagsHint}</p>
      {loading && <Spinner />}
      {flags &&
        (flags.flagged.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t.cheatingFlagsNone}</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {flags.flagged.map((row) => (
              <li key={row.student_id} className="rounded-xl bg-surface-muted/50 p-3">
                <p className="font-medium text-text">{row.student_name ?? '—'}</p>
                <ul className="mt-1 list-inside list-disc text-sm text-muted">
                  {row.flags.map((flag, i) => (
                    <li key={i}>
                      {flag.type === 'fast_answers'
                        ? fmt(t.cheatingFast, { seconds: flag.duration_seconds ?? 0 })
                        : flag.type === 'identical_answers'
                          ? fmt(t.cheatingIdentical, {
                              peers: (flag.peer_names ?? []).filter(Boolean).join('، '),
                            })
                          : fmt(t.cheatingSameDevice, {
                              peers: (flag.peer_names ?? []).filter(Boolean).join('، '),
                            })}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        ))}
    </div>
  )
}
