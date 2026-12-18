import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
// @ts-expect-error node builtin available in vitest, no @types/node in bundle
import { readFileSync } from 'fs'
import { MotionBoundary } from '../components/ErrorBoundary'
import { LangProvider, useLang } from '../lib/i18n'
import { useReducedMotion } from '../lib/motion-lite'

const files = import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('fix round 3.1 guards', () => {
  it('only lazy-motion/motion-features import the full motion entry', () => {
    for (const [f, content] of Object.entries(files)) {
      if (f.includes('__tests__')) continue
      if (f.endsWith('lib/lazy-motion.ts') || f.endsWith('lib/motion-features.ts')) continue
      // value imports only; motion-lite's type-only import is erased
      expect(content, f).not.toMatch(/^\s*import\s+(?!type\b)[^;\n]*from 'motion\/react'/m)
    }
    expect(files['../lib/motion-lite.ts']).toContain("from 'motion/react-m'")
  })
  it('index.html has an Arabic boot fallback, never a blank screen', () => {
    const html = readFileSync('index.html', 'utf8') as string
    expect(html).toContain('id="boot-fallback"')
    expect(html).toContain('تعذّر تحميل التطبيق')
    expect(html).toContain("localStorage.getItem('bb-lang')")
  })
  it('MotionBoundary renders the app fallback when motion chunk throws', () => {
    const Boom = () => { throw new Error('chunk failed') }
    render(<MotionBoundary fallback={<p>app without motion</p>}><Boom/></MotionBoundary>)
    expect(screen.getByText('app without motion')).toBeTruthy()
  })
  it('bb-lang=en renders English home/login strings with dir=ltr', () => {
    localStorage.setItem('bb-lang', 'en')
    const Probe = () => { const { t, lang } = useLang()
      return <p>{lang}:{t('homeFinance')}:{t('welcomeBack')}:{t('login')}</p> }
    render(<LangProvider><Probe/></LangProvider>)
    expect(screen.getByText("en:This month's finance:Welcome back:Sign in")).toBeTruthy()
    expect(document.documentElement.dir).toBe('ltr')
    localStorage.removeItem('bb-lang')
  })
  it('useReducedMotion is safe without matchMedia (jsdom)', () => {
    const Probe = () => <p>{String(useReducedMotion())}</p>
    render(<Probe/>)
    expect(screen.getByText('false')).toBeTruthy()
  })
})
