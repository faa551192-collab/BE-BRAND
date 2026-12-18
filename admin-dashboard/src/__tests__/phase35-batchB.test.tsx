import { describe, it, expect } from 'vitest'
import { validateEditorQuestions } from '../lib/examValidation'
import { statusMeta } from '../components/ui'
// @ts-expect-error node builtin available in vitest, no @types/node in bundle
import { readFileSync } from 'fs'

describe('Phase 3.5 Batch B3 — strict empty-option validation', () => {
  it('old bug payload: correct index 2 with option 1 empty is refused inline', () => {
    const err = validateEditorQuestions([{
      question_text: 'What is 2 + 2?',
      options: ['Three', '', 'Four', 'Five'],
      correct_option: 2,
    }])
    expect(err).toContain('السؤال 1')
    expect(err).toContain('الخيار 2 فارغ')
  })
  it('whitespace-only option refused; filled options pass', () => {
    expect(validateEditorQuestions([{
      question_text: 'Q?', options: ['a', '   '], correct_option: 0,
    }])).toContain('الخيار 2 فارغ')
    expect(validateEditorQuestions([{
      question_text: 'Q?', options: ['a', 'b'], correct_option: 1,
    }])).toBeNull()
  })
  it('english message names question and option', () => {
    expect(validateEditorQuestions([{
      question_text: 'Q?', options: ['a', '', 'c'], correct_option: 2,
    }], 'en')).toContain('Question 1, option 2 is empty')
  })
})

describe('Phase 3.5 Batch B1 — lifecycle badges + actions', () => {
  it('draft/scheduled/published badges are distinct', () => {
    const tones = ['draft', 'scheduled', 'published'].map(s => statusMeta(s)?.tone)
    expect(new Set(tones).size).toBe(3)
    expect(statusMeta('draft')?.label).toBe('مسودة')
    expect(statusMeta('scheduled')?.label).toBe('مجدول')
    expect(statusMeta('published')?.label).toBe('منشور')
  })
  it('editor exposes the three lifecycle actions and never filters options', () => {
    const deep = readFileSync('src/pages/deep.tsx', 'utf8') as string
    for (const label of ['حفظ كمسودة', 'نشر الآن', 'جدولة'])
      expect(deep).toContain(label)
    // The old silent-shift bug: filtering blank options before save.
    expect(deep).not.toContain('filter(o => o.trim())')
    expect(deep).toContain('validateEditorQuestions')
  })
  it('results routes exist for staff and student/parent', () => {
    const app = readFileSync('src/App.tsx', 'utf8') as string
    expect(app).toContain('/exams/:examId/results')
    expect(app).toContain('/my-results')
  })
})
