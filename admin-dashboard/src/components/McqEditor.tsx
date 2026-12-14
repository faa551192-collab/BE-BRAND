// MCQ question editor (Phase 19) — shared by the exam create form
// (mcq mode) and the teacher's edit-questions view. Each question has
// text, 2–6 options, and one correct-answer radio. Validation lives in
// lib/phase19.ts (validateMcqQuestions) so the same rules run in the
// editor, on submit, and in Vitest without rendering.
import { Plus, Trash2, X } from 'lucide-react'
import { Button, Field, Input, Textarea } from './ui'
import { fmt, useLang } from '../lib/i18n'
import { blankQuestion, type McqQuestionInput } from '../lib/phase19'

const MAX_OPTIONS = 6

export default function McqEditor({
  value,
  onChange,
  disabled,
}: {
  value: McqQuestionInput[]
  onChange: (next: McqQuestionInput[]) => void
  disabled?: boolean
}) {
  const { t } = useLang()

  const update = (index: number, patch: Partial<McqQuestionInput>) => {
    const next = value.map((q, i) => (i === index ? { ...q, ...patch } : q))
    onChange(next)
  }

  return (
    <div className="space-y-4">
      {value.map((q, qi) => (
        <div key={qi} className="rounded-xl border border-border bg-surface-muted/50 p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-text">
              {fmt(t.questionOf, { n: qi + 1, total: value.length })}
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={disabled || value.length <= 1}
              onClick={() => onChange(value.filter((_, i) => i !== qi))}
              aria-label={t.mcqRemoveQuestion}
            >
              <Trash2 className="h-4 w-4" /> {t.mcqRemoveQuestion}
            </Button>
          </div>

          <Field label={t.mcqQuestionText}>
            <Textarea
              value={q.question_text}
              onChange={(e) => update(qi, { question_text: e.target.value })}
              rows={2}
              disabled={disabled}
            />
          </Field>

          <div className="mt-3 space-y-2">
            {q.options.map((opt, oi) => (
              <div key={oi} className="flex items-center gap-1">
                {/* >=48px tap target: the bare 16px radio was the
                    hardest tap in the editor on a phone. */}
                <label className="flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center">
                  <input
                    type="radio"
                    name={`mcq-correct-${qi}`}
                    checked={q.correct_option === oi}
                    onChange={() => update(qi, { correct_option: oi })}
                    disabled={disabled}
                    aria-label={`${t.mcqCorrectAnswer}: ${fmt(t.mcqOption, { n: oi + 1 })}`}
                    className="h-5 w-5 shrink-0 accent-success"
                  />
                </label>
                <Input
                  value={opt}
                  onChange={(e) => {
                    const options = q.options.map((o, i) => (i === oi ? e.target.value : o))
                    update(qi, { options })
                  }}
                  placeholder={fmt(t.mcqOption, { n: oi + 1 })}
                  aria-label={fmt(t.mcqOption, { n: oi + 1 })}
                  disabled={disabled}
                />
                <Button
                  type="button"
                  variant="ghost"
                  className="min-w-12 shrink-0"
                  disabled={disabled || q.options.length <= 2}
                  onClick={() => {
                    const options = q.options.filter((_, i) => i !== oi)
                    const correct_option =
                      q.correct_option === oi
                        ? 0
                        : q.correct_option > oi
                          ? q.correct_option - 1
                          : q.correct_option
                    update(qi, { options, correct_option })
                  }}
                  aria-label={t.mcqRemoveOption}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ))}
          </div>

          <div className="mt-2 flex items-center justify-between">
            <span className="text-xs text-muted">{t.mcqCorrectAnswer}</span>
            <Button
              type="button"
              variant="secondary"
              disabled={disabled || q.options.length >= MAX_OPTIONS}
              onClick={() => update(qi, { options: [...q.options, ''] })}
            >
              <Plus className="h-4 w-4" /> {t.mcqAddOption}
            </Button>
          </div>
        </div>
      ))}

      <Button
        type="button"
        variant="secondary"
        disabled={disabled}
        onClick={() => onChange([...value, blankQuestion()])}
      >
        <Plus className="h-4 w-4" /> {t.mcqAddQuestion}
      </Button>
    </div>
  )
}
