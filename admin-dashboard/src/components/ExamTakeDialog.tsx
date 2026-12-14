// Student exam take flow (Phase 19) — GET /exams/{id}/take returns
// the questions WITHOUT correct answers plus the student's previous
// answers; POST /exams/{id}/submit auto-grades and returns the result
// instantly. All questions are required. Re-submit replaces the
// previous attempt (the backend says so, and the UI says so too).
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog'
import { Button, ErrorBox, Spinner } from './ui'
import { apiErrorLabel, fmt, useLang } from '../lib/i18n'
import { cn } from '../lib/utils'
import {
  allQuestionsAnswered,
  buildSubmitAnswers,
  getExamTake,
  submitExam,
  type ExamTake,
  type SubmitResult,
} from '../lib/phase19'

export default function ExamTakeDialog({
  orgId,
  examId,
  examTitle,
  onClose,
  onSubmitted,
}: {
  orgId: string
  examId: string
  examTitle: string
  onClose: () => void
  onSubmitted?: () => void
}) {
  const { t } = useLang()
  const [take, setTake] = useState<ExamTake | null>(null)
  const [answers, setAnswers] = useState<Record<string, number>>({})
  const [result, setResult] = useState<SubmitResult | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [index, setIndex] = useState(0)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const [terminalError, setTerminalError] = useState<string | null>(null)
  const [expiredOnOpen, setExpiredOnOpen] = useState(false)
  const autoSubmitted = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getExamTake(orgId, examId)
      setTake(data)
      setAnswers(data.previous_answers ?? {})
      // Capture expiry at load only. If the deadline passes while the
      // dialog is open, the countdown must still auto-submit normally.
      setExpiredOnOpen(Boolean(
        data.deadline_at && data.attempt_status !== 'submitted' && !data.submitted_at &&
        (data.attempt_status === 'expired' || new Date(data.deadline_at).getTime() <= Date.now()),
      ))
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, examId, t])

  useEffect(() => {
    void load()
  }, [load])

  // Phase 23A exam mode: countdown to the SERVER deadline, no
  // navigation away (beforeunload + dialog close blocked), and
  // auto-submit at zero.
  const deadlineMs = take?.deadline_at ? new Date(take.deadline_at).getTime() : null
  // A deadline already in the past when the dialog opens is a finished
  // attempt, not an active exam at 0:00. Do not auto-submit (the server
  // will reject it) and do not lock the student inside the dialog.
  const submittedTimed = Boolean(
    take?.deadline_at && !result &&
    (take.attempt_status === 'submitted' || take.submitted_at),
  )
  const timed = Boolean(deadlineMs !== null && !result && !expiredOnOpen && !submittedTimed && !terminalError)
  useEffect(() => {
    if (!take?.deadline_at || result || expiredOnOpen || submittedTimed || terminalError) return
    const deadline = new Date(take.deadline_at).getTime()
    const tick = () => setSecondsLeft(Math.max(0, Math.floor((deadline - Date.now()) / 1000)))
    tick()
    const timer = window.setInterval(tick, 1000)
    const block = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', block)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('beforeunload', block)
    }
  }, [take?.deadline_at, result, expiredOnOpen, submittedTimed, terminalError])
  useEffect(() => {
    if (secondsLeft === 0 && timed && !autoSubmitted.current) {
      autoSubmitted.current = true
      void submit(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, timed])

  const submit = async (auto = false) => {
    if (!take) return
    if (!auto && !allQuestionsAnswered(take, answers)) {
      setFormError(t.answerAllQuestions)
      return
    }
    setFormError(null)
    setBusy(true)
    try {
      const payload = auto
        ? take.questions.map((q) => ({
            question_id: q.id,
            selected_option: answers[q.id] ?? -1, // unanswered counts wrong
          }))
        : buildSubmitAnswers(answers)
      const res = await submitExam(orgId, examId, payload)
      setResult(res)
      toast.success(auto ? t.examAutoSubmit : t.examSubmitted)
      onSubmitted?.()
    } catch (err) {
      const message = err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError
      setFormError(message)
      // A failed auto-submit is terminal (expired/already submitted):
      // unlock the dialog instead of trapping the student at 0:00.
      if (auto) setTerminalError(message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(v) => !v && !timed && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{take?.title ?? examTitle}</DialogTitle>
        </DialogHeader>

        {loading ? (
          <Spinner />
        ) : error ? (
          <ErrorBox message={error} onRetry={() => void load()} />
        ) : take ? (
          (expiredOnOpen || submittedTimed || terminalError) && !result ? (
            <div className="space-y-4 text-center" role="alert">
              <p className="rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 font-bold text-warning">
                {terminalError ?? (submittedTimed ? t.examAlreadySubmitted : t.examTimeEnded)}
              </p>
              {take.marks !== null && take.marks !== undefined && (
                <p className="text-3xl font-black text-text ltr" dir="ltr">{take.marks} / {take.total_marks}</p>
              )}
              <Button onClick={onClose}>{t.close}</Button>
            </div>
          ) : result ? (
            <div className="space-y-3 text-center">
              <h3 className="text-lg font-extrabold text-text">{t.examResult}</h3>
              <p className="text-4xl font-black text-text ltr" dir="ltr">
                {result.marks} / {result.total_marks}
              </p>
              <p className="text-sm text-muted">
                {fmt(t.correctCount, { correct: result.correct_count, total: result.total_questions })}
                {' · '}
                <span className="ltr" dir="ltr">{result.percentage}%</span>
              </p>
              <Button onClick={onClose}>{t.close}</Button>
            </div>
          ) : (
            <div className="space-y-5">
              {take.submitted && (
                <p className="rounded-xl border border-warning/30 bg-warning-soft px-3 py-2 text-sm text-warning">
                  {take.submitted ? t.alreadySubmitted : t.previousAnswersKept}
                </p>
              )}
              {timed && secondsLeft !== null && (
                <p className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm font-bold text-danger-soft-text" role="timer">
                  {t.examTimeLeft}: <span dir="ltr">{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</span>
                  {' · '}{t.examNoLeave}
                </p>
              )}
              {formError && (
                <p className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-text">
                  {formError}
                </p>
              )}
              {(() => {
                const q = take.questions[Math.min(index, take.questions.length - 1)]
                const answered = take.questions.filter((x) => answers[x.id] !== undefined).length
                if (!q) return null
                return (
                  <div className="space-y-4">
                    {/* Progress: answered count + bar + tappable dots */}
                    <div>
                      <div className="mb-2 flex items-center justify-between text-xs font-bold text-muted">
                        <span>{fmt(t.questionOf, { n: index + 1, total: take.questions.length })}</span>
                        <span dir="ltr">{answered} / {take.questions.length}</span>
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-valuenow={answered} aria-valuemax={take.questions.length}>
                        <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${take.questions.length ? (answered / take.questions.length) * 100 : 0}%` }} />
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {take.questions.map((x, xi) => {
                          const answeredQ = answers[x.id] !== undefined
                          return (
                          <button key={x.id} type="button" onClick={() => setIndex(xi)}
                            aria-label={`${fmt(t.questionOf, { n: xi + 1, total: take.questions.length })} — ${answeredQ ? t.questionAnswered : t.questionUnanswered}`}
                            aria-current={xi === index}
                            className={cn('relative flex h-12 w-12 items-center justify-center rounded-full text-sm font-extrabold transition', xi === index ? 'bg-accent text-on-accent' : answeredQ ? 'bg-success-soft text-success-soft-text' : 'border border-border-strong bg-surface text-muted')} dir="ltr">
                            {xi + 1}
                            {!answeredQ && xi !== index && (
                              <span aria-hidden="true" className="absolute bottom-1.5 h-1.5 w-1.5 rounded-full bg-warning" />
                            )}
                          </button>
                          )
                        })}
                      </div>
                    </div>
                    {/* One focused question. dir="auto": English questions
                        render LTR even in the Arabic UI, Arabic ones RTL —
                        never mixed into the Arabic label line. */}
                    <fieldset key={q.id} className="rounded-[1.5rem] border border-border bg-surface p-5">
                      <legend className="sr-only">{fmt(t.questionOf, { n: index + 1, total: take.questions.length })}</legend>
                      <p dir="auto" className="text-start text-lg font-extrabold leading-relaxed text-text">{q.question_text}</p>
                      <div className="mt-4 space-y-2.5">
                        {q.options.map((opt, oi) => {
                          const selected = answers[q.id] === oi
                          return (
                            <label key={oi} dir="auto" className={cn('flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-start text-base font-semibold transition', selected ? 'border-accent bg-accent-soft text-text' : 'border-border bg-surface text-text hover:border-accent/50')}>
                              <input type="radio" name={`take-${q.id}`} checked={selected}
                                onChange={() => setAnswers((a) => ({ ...a, [q.id]: oi }))}
                                className="h-5 w-5 shrink-0 accent-accent" />
                              <span dir="ltr" className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black', selected ? 'bg-accent text-on-accent' : 'bg-surface-muted text-muted')}>{String.fromCharCode(65 + oi)}</span>
                              <span dir="auto" className="min-w-0">{opt}</span>
                            </label>
                          )
                        })}
                      </div>
                    </fieldset>
                    <div className="flex items-center gap-2">
                      <Button variant="secondary" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>{t.previous}</Button>
                      {index < take.questions.length - 1 ? (
                        <Button onClick={() => setIndex((i) => Math.min(take.questions.length - 1, i + 1))}>{t.next}</Button>
                      ) : (
                        <Button onClick={() => void submit()} disabled={busy}>{t.submitExam}</Button>
                      )}
                      {index < take.questions.length - 1 && (
                        <Button variant="secondary" onClick={() => void submit()} disabled={busy} className="ms-auto">{t.submitExam}</Button>
                      )}
                      {!timed && index === take.questions.length - 1 && (
                        <Button variant="secondary" onClick={onClose} className="ms-auto">{t.cancel}</Button>
                      )}
                    </div>
                  </div>
                )
              })()}
            </div>
          )
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
