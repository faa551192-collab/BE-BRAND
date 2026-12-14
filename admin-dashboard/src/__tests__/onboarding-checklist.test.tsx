import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { OnboardingChecklist } from '../components/OnboardingChecklist'
import { LanguageProvider } from '../lib/i18n'
import type { HubOnboarding } from '../lib/teacherHub'

const PARTIAL: HubOnboarding = {
  steps: [
    { key: 'create_group', done: true },
    { key: 'add_student', done: false },
    { key: 'record_attendance', done: false },
    { key: 'create_fee', done: false },
    { key: 'assign_homework', done: false },
    { key: 'share_invite_link', done: false },
  ],
  completed: 1,
  total: 6,
  next_step: 'add_student',
  is_complete: false,
}

function renderChecklist(onboarding?: HubOnboarding | null) {
  return render(
    <MemoryRouter>
      <LanguageProvider>
        <OnboardingChecklist onboarding={onboarding} />
      </LanguageProvider>
    </MemoryRouter>,
  )
}

describe('OnboardingChecklist (pilot first-run)', () => {
  it('shows progress, done step struck through, next steps as links', () => {
    renderChecklist(PARTIAL)
    expect(screen.getByText(/1/)).toBeTruthy()
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(5)
    expect(links[0].getAttribute('href')).toBe('/students')
    expect(links[0].getAttribute('aria-current')).toBe('step')
  })

  it('hides when complete or absent (old payload)', () => {
    const { container } = renderChecklist({ ...PARTIAL, is_complete: true, completed: 6, next_step: null })
    expect(container.textContent).toBe('')
    const { container: empty } = renderChecklist(undefined)
    expect(empty.textContent).toBe('')
  })
})
