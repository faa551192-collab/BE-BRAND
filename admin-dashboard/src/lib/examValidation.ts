/** Phase 3.5 Batch B3: strict MCQ option validation.
 * Every option present in the editor must be filled — a blank option
 * is refused with its exact question/option numbers, never filtered
 * out (filtering silently shifted the correct answer). Teachers who
 * want fewer options remove the option row explicitly. */
export interface EditorQuestion {
  question_text: string
  options: string[]
  correct_option: number
}

export function validateEditorQuestions(
  questions: EditorQuestion[],
  lang: 'ar' | 'en' = 'ar',
): string | null {
  if (questions.length === 0)
    return lang === 'en'
      ? 'Add at least one question.'
      : 'أضف سؤالًا واحدًا على الأقل.'
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]
    if (!q.question_text.trim())
      return lang === 'en'
        ? `Question ${i + 1} needs text.`
        : `السؤال ${i + 1} يحتاج إلى نص.`
    if (q.options.length < 2 || q.options.length > 6)
      return lang === 'en'
        ? `Question ${i + 1} needs 2 to 6 options.`
        : `السؤال ${i + 1} يحتاج من خيارين إلى 6 خيارات.`
    for (let k = 0; k < q.options.length; k++) {
      if (!q.options[k].trim())
        return lang === 'en'
          ? `Question ${i + 1}, option ${k + 1} is empty. Fill it or remove the option.`
          : `السؤال ${i + 1}، الخيار ${k + 1} فارغ. املأه أو احذف الخيار.`
    }
    const trimmed = q.options.map(o => o.trim())
    if (new Set(trimmed).size !== trimmed.length)
      return lang === 'en'
        ? `Question ${i + 1} has duplicate options.`
        : `السؤال ${i + 1} فيه خيارات مكررة.`
    if (q.correct_option < 0 || q.correct_option >= q.options.length)
      return lang === 'en'
        ? `Question ${i + 1} needs a correct answer.`
        : `السؤال ${i + 1} يحتاج إلى تحديد الإجابة الصحيحة.`
  }
  return null
}

export const EXAM_STATUSES = ['draft', 'published', 'scheduled'] as const
export type ExamStatus = (typeof EXAM_STATUSES)[number]
