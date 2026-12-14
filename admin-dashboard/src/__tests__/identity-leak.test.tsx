/**
 * Identity-leak fix (owner-approved plan, Dec 14): a student/parent
 * of ANOTHER org must never see Be Brand / Mostafa's photo as their
 * teacher identity — hero watermark + eyebrow, lesson watermark,
 * QR cards (single + bulk), WhatsApp texts and AR/EN title strings
 * all read the current org identity from one source
 * (lib/whiteLabel). The Be Brand org itself stays exactly as-is.
 * Missing identity/logo falls back neutral, never to Be Brand.
 */
// @ts-expect-error no @types/node in this project; fs is node-only
import { readFileSync, readdirSync, statSync } from 'node:fs'
// @ts-expect-error no @types/node in this project; path is node-only
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { OrgBrandHeader } from '../components/OrgBrandHeader'
import { OrgMark } from '../components/OrgIdentityMark'
import {
  orgHeroIdentity,
  orgNameOrNeutral,
  type PublicIdentity,
} from '../lib/whiteLabel'
import { buildParentReportText } from '../lib/phase21b'
import { buildReminderMessage } from '../lib/phase20a'
import { arStrings } from '../lib/strings-ar'
import { enStrings } from '../lib/strings-en'

function identity(overrides: Partial<PublicIdentity>): PublicIdentity {
  return {
    id: 'org-1',
    name: 'سنتر النور',
    slug: 'al-nour',
    logo_url: null,
    primary_color: '#1b5e3b',
    accent_color: '#c9a227',
    welcome_line: null,
    theme_preset: 'heritage',
    login_theme: 'branded',
    is_brand_org: false,
    landing_public: true,
    public_links: {},
    phone: null,
    address: null,
    ...overrides,
  }
}

const BRAND = identity({
  name: 'Be Brand',
  slug: 'be-brand',
  is_brand_org: true,
  login_theme: 'cinematic',
})
const OTHER = identity({})
const OTHER_LOGO = identity({ logo_url: 'https://example.com/logo.png' })

describe('org hero identity (single source)', () => {
  it('Be Brand org stays exactly as-is: BE BRAND word + teacher photo', () => {
    const hero = orgHeroIdentity(BRAND)
    expect(hero.isBrandOrg).toBe(true)
    expect(hero.displayName).toBe('Be Brand')
    expect(hero.watermarkWord).toBe('BE BRAND')
    expect(hero.photoSrc).toBe('/brand/teacher.jpg')
  })

  it('another org sees its own name and logo, never Mostafa', () => {
    const hero = orgHeroIdentity(OTHER_LOGO)
    expect(hero.isBrandOrg).toBe(false)
    expect(hero.displayName).toBe('سنتر النور')
    expect(hero.watermarkWord).toBe('سنتر النور')
    expect(hero.photoSrc).toBe('https://example.com/logo.png')
    expect(hero.photoSrc).not.toContain('teacher.jpg')
  })

  it('another org without a photo gets a neutral initial, no photo', () => {
    const hero = orgHeroIdentity(OTHER)
    expect(hero.photoSrc).toBeNull()
    expect(hero.initial).toBe('س')
    expect(hero.displayName).toBe('سنتر النور')
  })

  it('missing identity is neutral, never Be Brand', () => {
    const hero = orgHeroIdentity(null)
    expect(hero.isBrandOrg).toBe(false)
    expect(hero.displayName).toBeNull()
    expect(hero.watermarkWord).toBeNull()
    expect(hero.photoSrc).toBeNull()
    expect(orgNameOrNeutral(null, 'المنصة التعليمية')).toBe('المنصة التعليمية')
    expect(orgNameOrNeutral(OTHER, 'المنصة التعليمية')).toBe('سنتر النور')
    expect(orgNameOrNeutral(BRAND, 'المنصة التعليمية')).toBe('Be Brand')
  })
})

describe('OrgMark (photo / logo / initial disc)', () => {
  it('brand org hero mark is the teacher photo', () => {
    const { container } = render(
      <OrgMark identity={BRAND} className="h-11 w-11" />,
    )
    expect(container.querySelector('img')?.getAttribute('src')).toBe(
      '/brand/teacher.jpg',
    )
  })

  it('other org without logo renders its initial, no image at all', () => {
    const { container } = render(
      <OrgMark identity={OTHER} className="h-11 w-11" />,
    )
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getByText('س')).toBeInTheDocument()
    expect(container.innerHTML).not.toContain('teacher.jpg')
  })

  it('missing identity does not break the disc (neutral icon)', () => {
    const { container } = render(
      <OrgMark identity={null} className="h-11 w-11" />,
    )
    expect(container.querySelector('img')).toBeNull()
    expect(container.innerHTML).not.toContain('teacher.jpg')
    expect(container.textContent).not.toContain('Be Brand')
  })

  it('logo variant never uses the teacher photo, even for Be Brand', () => {
    const { container } = render(
      <OrgMark identity={BRAND} variant="logo" className="h-8 w-8" />,
    )
    expect(container.innerHTML).not.toContain('teacher.jpg')
    expect(screen.getByText('B')).toBeInTheDocument()
  })
})

describe('print header fallback', () => {
  it('missing identity falls back neutral, not Be Brand', () => {
    render(
      <OrgBrandHeader
        identity={null}
        subtitle="كشف درجات"
        fallbackName="المنصة التعليمية"
      />,
    )
    expect(screen.getByText('المنصة التعليمية')).toBeInTheDocument()
    expect(screen.queryByText('Be Brand')).not.toBeInTheDocument()
  })
})

describe('WhatsApp texts carry the current org', () => {
  const tAr = {
    parentReportMsg: arStrings.parentReportMsg,
    orgFallbackName: arStrings.orgFallbackName,
  }

  it('parent report: other org name; unknown org is neutral', () => {
    const params = {
      studentName: 'أحمد محمد',
      attendancePct: 90,
      averagePct: 80,
      balanceText: '0 ج.م',
    }
    expect(
      buildParentReportText({ ...params, orgName: 'سنتر النور' }, tAr),
    ).toContain('سنتر النور')
    const fallback = buildParentReportText(params, tAr)
    expect(fallback).not.toContain('Be Brand')
    expect(fallback).toContain(arStrings.orgFallbackName)
  })

  it('fee reminder starts under the org name it is given', () => {
    const msg = buildReminderMessage(
      {
        studentName: 'أحمد محمد',
        amountText: '150 ج.م',
        dueText: null,
        orgName: 'سنتر النور',
      },
      arStrings,
    )
    expect(msg).toContain('سنتر النور')
    expect(msg).not.toContain('Be Brand')
  })
})

describe('AR/EN title strings use the {org} slot, not Be Brand', () => {
  const keys = [
    'appSubtitleStudent',
    'appSubtitleParent',
    'parentSubtitle',
    'studentPageTitle',
  ] as const
  for (const key of keys) {
    it(`${key} is dynamic in both languages`, () => {
      expect(arStrings[key]).toContain('{org}')
      expect(arStrings[key]).not.toContain('Be Brand')
      expect(enStrings[key]).toContain('{org}')
      expect(enStrings[key]).not.toContain('Be Brand')
    })
  }

  it('neutral fallback name exists in both languages', () => {
    expect(arStrings.orgFallbackName).not.toContain('Be Brand')
    expect(enStrings.orgFallbackName).not.toContain('Be Brand')
  })
})

describe('source guard: no hardcoded teacher identity outside its homes', () => {
  function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((name: string) => {
      const path = join(dir, name)
      return statSync(path).isDirectory() ? walk(path) : [path]
    })
  }
  const files = walk('src').filter(
    (f) =>
      /\.(ts|tsx)$/.test(f) &&
      !f.includes('__tests__') &&
      !f.endsWith('strings-ar.ts') &&
      !f.endsWith('strings-en.ts'),
  )
  // Allowed homes: the single identity source itself, the cinematic
  // Be Brand login (gated by is_brand_org), the identity form's
  // cinematic preview + super-admin brand toggle, the platform
  // trial page, and the 2FA recovery file (platform account).
  const ALLOWED = new Set([
    'src/lib/whiteLabel.ts',
    'src/pages/Login.tsx',
    'src/components/OrgIdentityForm.tsx',
    'src/pages/TrialApply.tsx',
    'src/components/TwoFactorCard.tsx',
  ])

  it('teacher.jpg / BE BRAND wordmark / orgName Be Brand appear only in allowed homes', () => {
    const offenders: string[] = []
    for (const file of files) {
      if (ALLOWED.has(file)) continue
      // Comments may name the brand (history/rationale); only
      // rendered code counts as a leak.
      const src = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
      for (const needle of ['teacher.jpg', 'BE BRAND', "orgName: 'Be Brand'", '· Be Brand']) {
        if (src.includes(needle)) offenders.push(`${file}: ${needle}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('student/parent heroes read identity and gate the teacher name', () => {
    for (const file of ['src/pages/StudentHome.tsx', 'src/pages/ParentHome.tsx']) {
      // Comments may name the brand (history/rationale); only
      // rendered code counts as a leak.
      const src = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
      expect(src, file).toContain('orgHeroIdentity')
      expect(src, file).not.toContain('teacher.jpg')
    }
    const student = readFileSync('src/pages/StudentHome.tsx', 'utf8')
    // t.teacherName may only render behind the brand-org gate.
    expect(student).toContain('isBrandOrg')
  })

  it('lesson watermark, bulk QR and WhatsApp callers use the org identity', () => {
    const watch = readFileSync('src/pages/WatchLesson.tsx', 'utf8')
    expect(watch).toContain('useCurrentOrgIdentity')
    const bulk = readFileSync('src/components/QrCardsPrintDialog.tsx', 'utf8')
    expect(bulk).toContain('useCurrentOrgIdentity')
    for (const file of ['src/pages/Students.tsx', 'src/pages/Finance.tsx']) {
      // Comments may name the brand (history/rationale); only
      // rendered code counts as a leak.
      const src = readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
      expect(src, file).toContain('useCurrentOrgIdentity')
      expect(src, file).not.toContain("'Be Brand'")
    }
  })
})
