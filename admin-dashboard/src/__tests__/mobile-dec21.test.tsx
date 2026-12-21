// Mobile eye-defects Dec 21 2026: hero wrap, dock fade, permission
// home CTA, assistant title, labeled +, login language switcher.
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { LangProvider } from '../lib/i18n'
import { ErrorState } from '../components/states'
import { ApiError } from '../lib/api'
import { classifyError } from '../lib/errors'
import homeSrc from '../pages/home.tsx?raw'
import shellSrc from '../components/shell.tsx?raw'
import appSrc from '../App.tsx?raw'
// @ts-expect-error node builtin available in vitest, no @types/node in bundle
import { readFileSync } from 'fs'
const cssSrc = readFileSync('src/index.css', 'utf8') as string
import { Login } from '../pages/public'

vi.mock('../lib/auth', () => ({
  useAuth: () => ({ login: vi.fn(async () => null) }),
}))

describe('mobile dec21 defects', () => {
  it('hero attendance segments never wrap the number alone', () => {
    expect(homeSrc).toContain('flex flex-wrap gap-x-2')
    expect(homeSrc).toContain("whitespace-nowrap\">{t('attendanceRate')}")
    expect(homeSrc).toContain("whitespace-nowrap\">· {t('absentCount')}")
    // assistant has no meaningless attendance pill
    expect(homeSrc).toContain("role !== 'ASSISTANT'")
  })
  it('dock fade is taller and matches page background', () => {
    expect(cssSrc).toContain('var(--dock-protrusion) + 56px')
    expect(cssSrc).toContain('linear-gradient(to top,var(--w-bg) 62%,transparent)')
  })
  it('permission error offers home, not retry', () => {
    expect(classifyError(new ApiError(403, 'forbidden', 'x')).actionLabel).toBe('العودة للرئيسية')
    expect(classifyError(new ApiError(403, 'forbidden', 'x'), 'en').actionLabel).toBe('Back to home')
    render(<LangProvider><ErrorState error={new ApiError(403, 'forbidden', 'x')} reload={vi.fn()}/></LangProvider>)
    expect(screen.getByRole('button', { name: 'العودة للرئيسية' })).toBeTruthy()
    expect(appSrc).toContain('permission error="لا تملك صلاحية هذه الصفحة"')
    expect(appSrc).toContain("t('backHome')")
  })
  it('assistant title differs from admin', () => {
    expect(homeSrc).toContain("role === 'ASSISTANT' ? t('homeAssistant')")
  })
  it('quick-add plus carries a visible label; tiles are compact', () => {
    expect(shellSrc).toContain("{t('add')}</button>")
    expect(homeSrc).toContain('min-h-20 h-full')
    expect(homeSrc).not.toContain('min-h-24 h-full')
  })
  it('login shows a language switcher that toggles', () => {
    localStorage.setItem('bb-lang', 'ar')
    render(<LangProvider><MemoryRouter><Login/></MemoryRouter></LangProvider>)
    const btn = screen.getByRole('button', { name: 'Switch to English' })
    expect(btn.textContent).toContain('English')
    fireEvent.click(btn)
    expect(screen.getByRole('button', { name: 'التبديل إلى العربية' })).toBeTruthy()
  })
})
