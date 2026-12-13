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
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const autoSubmitted = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await getExamTake(orgId, examId)
      setTake(data)
      setAnswers(data.previous_answers ?? {})
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, examId])

  useEffect(() => {
    void load()
  }, [load])

  // Phase 23A exam mode: countdown to the SERVER deadline, no
  // navigation away (beforeunload + dialog close blocked), and
  // auto-submit at zero.
  const timed = Boolean(take?.deadline_at) && !result
  useEffect(() => {
    if (!take?.deadline_at || result) return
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
  }, [take?.deadline_at, result])
  useEffect(() => {
    if (secondsLeft === 0 && timed && !autoSubmitted.current) {
      autoSubmitted.current = true
      toast.info(t.examAutoSubmit)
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
      toast.success(t.examSubmitted)
      onSubmitted?.()
    } catch (err) {
      setFormError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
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
          result ? (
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
                <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  {take.submitted ? t.alreadySubmitted : t.previousAnswersKept}
                </p>
              )}
              {timed && secondsLeft !== null && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-800" role="timer">
                  {t.examTimeLeft}: {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
                  {' · '}{t.examNoLeave}
                </p>
              )}
              {formError && (
                <p className="rounded-xl border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger-soft-text">
                  {formError}
                </p>
              )}
              {take.questions.map((q, qi) => (
                <fieldset key={q.id} className="rounded-xl border border-border p-4">
                  <legend className="px-1 text-sm font-bold text-text">
                    {fmt(t.questionOf, { n: qi + 1, total: take.questions.length })} — {q.question_text}
                  </legend>
                  <div className="mt-2 space-y-2">
                    {q.options.map((opt, oi) => (
                      <label key={oi} className="flex cursor-pointer items-center gap-2 text-sm text-text">
                        <input
                          type="radio"
                          name={`take-${q.id}`}
                          checked={answers[q.id] === oi}
                          onChange={() => setAnswers((a) => ({ ...a, [q.id]: oi }))}
                          className="h-4 w-4 shrink-0 accent-red-600"
                        />
                        {opt}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
              <div className="flex gap-2">
                <Button onClick={() => void submit()} disabled={busy}>
                  {t.submitExam}
                </Button>
                {!timed && (
                  <Button variant="secondary" onClick={onClose}>
                    {t.cancel}
                  </Button>
                )}
              </div>
            </div>
          )
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
