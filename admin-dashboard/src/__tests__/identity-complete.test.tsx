import { render, screen } from '@testing-library/react'
// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { LanguageProvider } from '../lib/i18n'
import { EmptyState, ErrorBox, PageHeader } from '../components/ui'

describe('cocktail identity complete', () => {
  it('page header: giant title with orange last word on white identity', () => {
    render(<LanguageProvider><PageHeader title="طلاب المنظمة" subtitle="كل طالب في ملفه" /></LanguageProvider>)
    const h = screen.getByRole('heading', { level: 1 })
    expect(h.className).toContain('bb-identity-title')
    expect(h.querySelector('.bb-cocktail-accent')?.textContent).toBe('المنظمة')
    expect(screen.getByText('كل طالب في ملفه')).toBeTruthy()
  })
  it('empty and error states carry identity classes, error in place', () => {
    render(<LanguageProvider><EmptyState message="لا يوجد" /><ErrorBox message="وقع خطأ" onRetry={() => {}} /></LanguageProvider>)
    expect(document.querySelector('.bb-empty')).toBeTruthy()
    expect(document.querySelector('.bb-error')).toBeTruthy()
    expect(screen.getByRole('alert')).toBeTruthy()
  })
  it('css layer: white back all roles, ticket, dock, dialog, table, form', () => {
    const css = readFileSync('src/index.css', 'utf8')
    for (const needle of ['COCKTAIL IDENTITY — COMPLETE', '.bb-identity-head',
      '.role-id-student', 'background:#ffffff!important', '[role="dialog"]',
      'table thead th', '.ui-input:focus', '.bb-dock', '--v7-black:#3b1470'])
      expect(css).toContain(needle)
  })
})
