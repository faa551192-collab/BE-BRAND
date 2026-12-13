import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LanguageProvider } from '../lib/i18n'
import ExamTakeDialog from '../components/ExamTakeDialog'
vi.mock('../lib/phase19', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/phase19')>()
  return { ...actual, getExamTake: vi.fn(), submitExam: vi.fn() }
})
import { getExamTake } from '../lib/phase19'
const mocked = vi.mocked(getExamTake)
describe('Exam UX bidi + focus', () => {
  it('English question is dir=auto, one question at a time, dots navigate', async () => {
    mocked.mockResolvedValue({
      exam_id: 'e1', title: 'اختبار مراجعة', total_marks: 2, group_id: 'g1', group_name: 'أ',
      questions: [
        { id: 'q1', exam_id: 'e1', position: 1, question_text: 'She ___ just finished her homework.', options: ['have', 'has'] },
        { id: 'q2', exam_id: 'e1', position: 2, question_text: 'The window ___ by the wind.', options: ['broke', 'was broken'] },
      ],
      submitted: false, previous_answers: {}, marks: null, percentage: null,
    } as never)
    const user = userEvent.setup()
    render(<LanguageProvider><ExamTakeDialog orgId="o" examId="e1" examTitle="x" onClose={() => {}} /></LanguageProvider>)
    const q = await screen.findByText(/She ___ just finished/)
    expect(q).toHaveAttribute('dir', 'auto')
    expect(screen.queryByText(/The window/)).not.toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'التالي' }))
    expect(await screen.findByText(/The window/)).toHaveAttribute('dir', 'auto')
  })
})
