/**
 * Organization identity form (Phase 22B, white label) — the org
 * owner edits the org's identity ONCE from org settings: logo,
 * colors (or a one-click ready theme), welcome line, login-page
 * style (branded / pull-lamp / cinematic for Be Brand only),
 * teacher signature, public links, and the public page switch.
 * The super admin sees and edits any org's identity from here,
 * including marking the brand org and hiding a public page.
 *
 * HONEST NOTE shown next to the upload: an uploaded logo file
 * lives on ephemeral disk and disappears on redeploy — the hosted
 * link (logo_url) is the durable option. The upload response
 * carries ephemeral: true; the UI never promises otherwise.
 */
import { useState, type FormEvent } from 'react'
import { Lightbulb } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { useLang } from '../lib/i18n'
import type { Organization } from '../lib/types'
import {
  THEME_PRESETS,
  THEME_PRESET_IDS,
  landingUrl,
  logoSrc,
  type ThemePresetId,
} from '../lib/whiteLabel'
import {
  Button,
  Card,
  ErrorBox,
  Field,
  Input,
  Select,
} from '../components/ui'

const LINK_KEYS = [
  'whatsapp',
  'facebook',
  'youtube',
  'telegram',
  'phone',
  'location',
] as const

type LinkKey = (typeof LINK_KEYS)[number]

const LINK_LABEL: Record<LinkKey, string> = {
  whatsapp: 'orgLinkWhatsapp',
  facebook: 'orgLinkFacebook',
  youtube: 'orgLinkYoutube',
  telegram: 'orgLinkTelegram',
  phone: 'orgLinkPhone',
  location: 'orgLinkLocation',
}

/** A small static preview of the login look being picked — the
 * real page is one click away (the preview link below it). */
function LoginThemePreview({
  theme,
  name,
  primary,
  logo,
}: {
  theme: string
  name: string
  primary: string
  logo: string | null
}) {
  if (theme === 'lamp') {
    return (
      <div className="relative flex h-28 items-end justify-center overflow-hidden rounded-xl bg-[#0a0a0c]">
        <span
          className="absolute start-1/2 top-0 h-10 w-px bg-zinc-500"
          aria-hidden="true"
        />
        <span
          className="absolute start-1/2 top-10 h-4 w-4 -translate-x-1/2 rounded-full bg-amber-300 shadow-[0_0_18px_6px_rgba(252,211,77,0.7)]"
          aria-hidden="true"
        />
        <span className="mb-3 flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-xs text-zinc-200">
          <Lightbulb className="h-3.5 w-3.5 text-amber-300" />
          lamp
        </span>
      </div>
    )
  }
  if (theme === 'cinematic') {
    return (
      <div className="flex h-28 flex-col items-center justify-center overflow-hidden rounded-xl bg-[#0a0a0c]">
        <span className="text-2xl font-black tracking-tight text-white">
          BE BRAND<span className="text-[#e8112d]">.</span>
        </span>
        <span className="mt-1 text-xs text-zinc-400">cinema login</span>
      </div>
    )
  }
  return (
    <div className="flex h-28 flex-col items-center justify-center rounded-xl border border-border bg-surface">
      {logo ? (
        <img
          src={logo}
          alt={name}
          className="h-10 w-10 rounded-full object-cover"
        />
      ) : (
        <span
          className="flex h-10 w-10 items-center justify-center rounded-full text-lg font-black text-white"
          style={{ backgroundColor: primary }}
          aria-hidden="true"
        >
          {name.trim().charAt(0) || 'B'}
        </span>
      )}
      <span className="mt-2 text-sm font-bold text-text">{name}</span>
      <span
        className="mt-2 h-2 w-24 rounded-full"
        style={{ backgroundColor: primary }}
        aria-hidden="true"
      />
    </div>
  )
}

export default function OrgIdentityForm({
  org,
  isSuperAdmin,
  onSaved,
}: {
  org: Organization
  isSuperAdmin: boolean
  onSaved: () => void
}) {
  const { t } = useLang()
  const [logoUrl, setLogoUrl] = useState(org.logo_url ?? '')
  const [primary, setPrimary] = useState(org.primary_color ?? '#e8112d')
  const [accent, setAccent] = useState(org.accent_color ?? '#0a0a0c')
  const [preset, setPreset] = useState<string>(org.theme_preset ?? 'custom')
  const [welcome, setWelcome] = useState(org.welcome_line ?? '')
  const [signatureUrl, setSignatureUrl] = useState(org.signature_url ?? '')
  const [signatureName, setSignatureName] = useState(org.signature_name ?? '')
  const [loginTheme, setLoginTheme] = useState(org.login_theme ?? 'branded')
  const [links, setLinks] = useState<Record<string, string>>({
    ...(org.public_links ?? {}),
  })
  const [landingPublic, setLandingPublic] = useState(
    org.landing_public ?? true,
  )
  const [brandOrg, setBrandOrg] = useState(org.is_brand_org ?? false)
  const [uploading, setUploading] = useState(false)
  const [uploaded, setUploaded] = useState(false)
  // The public logo endpoint for a logo just uploaded in this
  // form (the parent org row reloads only on save).
  const [uploadedLogo, setUploadedLogo] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const canCinematic = brandOrg || org.is_brand_org
  // The effective logo mirrors the backend: the hosted link wins,
  // otherwise the uploaded file (just uploaded here, or the org's
  // stored upload) served from the public logo endpoint.
  const previewLogo = logoSrc(
    logoUrl.trim() ||
      uploadedLogo ||
      (org.logo_upload_path ? `/public/orgs/${org.slug}/logo` : null),
  )

  const applyPreset = (id: ThemePresetId) => {
    setPreset(id)
    setPrimary(THEME_PRESETS[id].primary)
    setAccent(THEME_PRESETS[id].accent)
  }

  const uploadLogo = async (file: File) => {
    setUploading(true)
    setError(null)
    try {
      const form = new FormData()
      form.append('file', file)
      const res = await api<{ logo_url: string | null; ephemeral: boolean }>(
        `/organizations/${org.id}/logo`,
        { method: 'POST', formData: form },
      )
      setUploaded(true)
      // The uploaded file is served from the public logo endpoint;
      // clear the hosted link so the upload is what shows (the
      // link wins when both are set).
      if (res.logo_url) {
        setUploadedLogo(res.logo_url)
        setLogoUrl('')
      }
      toast.success(t.orgLogoUploaded)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setUploading(false)
    }
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const cleanedLinks: Record<string, string> = {}
      for (const key of LINK_KEYS) {
        const v = (links[key] ?? '').trim()
        if (v) cleanedLinks[key] = v
      }
      await api(`/organizations/${org.id}/identity`, {
        method: 'PATCH',
        body: {
          logo_url: logoUrl.trim() || null,
          primary_color: primary,
          accent_color: accent,
          theme_preset: preset === 'custom' ? 'custom' : preset,
          welcome_line: welcome.trim() || null,
          signature_url: signatureUrl.trim() || null,
          signature_name: signatureName.trim() || null,
          login_theme: loginTheme,
          landing_public: landingPublic,
          ...(isSuperAdmin ? { is_brand_org: brandOrg } : {}),
          public_links: cleanedLinks,
        },
      })
      toast.success(t.orgIdentitySaved)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setSaving(false)
    }
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(landingUrl(org.slug))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Card className="mb-6 p-5">
      <h2 className="font-bold text-text">{t.orgIdentityHeading}</h2>
      <p className="mt-1 text-sm text-muted">{t.orgIdentitySubtitle}</p>
      {isSuperAdmin && (
        <p className="mt-2 text-sm text-muted">{t.orgIdentitySuperAdminNote}</p>
      )}
      {!org.landing_public && (
        <p className="mt-2 text-sm text-danger">{t.orgLandingHiddenNote}</p>
      )}

      <form onSubmit={save} className="mt-4 space-y-5">
        {/* Logo */}
        <div>
          <Field label={t.orgLogoUrl}>
            <Input
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://…"
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          <p className="mt-1 text-xs text-muted">{t.orgLogoUrlHint}</p>
          <div className="mt-3">
            <label className="mb-1 block text-sm font-medium text-text">
              {t.orgLogoUpload}
            </label>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={uploading}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void uploadLogo(f)
                e.target.value = ''
              }}
              className="block w-full text-sm text-muted"
            />
            <p className="mt-1 text-xs text-muted">{t.orgLogoUploadNote}</p>
            {uploaded && (
              <p className="mt-1 text-xs text-muted">{t.orgLogoUploaded}</p>
            )}
            {previewLogo && (
              <img
                src={previewLogo}
                alt={org.name}
                className="mt-2 h-14 w-14 rounded-full object-cover"
                onError={(e) => {
                  ;(e.target as HTMLImageElement).style.display = 'none'
                }}
              />
            )}
          </div>
        </div>

        {/* Colors + preset */}
        <div>
          <Field label={t.orgThemePreset}>
            <Select
              value={preset}
              onChange={(e) => {
                const v = e.target.value
                if (v === 'custom') {
                  setPreset('custom')
                } else {
                  applyPreset(v as ThemePresetId)
                }
              }}
            >
              <option value="custom">{t.orgThemeCustom}</option>
              {THEME_PRESET_IDS.map((id) => (
                <option key={id} value={id}>
                  {t[
                    id === 'be-brand'
                      ? 'orgThemeBeBrand'
                      : id === 'heritage'
                        ? 'orgThemeHeritage'
                        : id === 'ocean'
                          ? 'orgThemeOcean'
                          : 'orgThemeSunset'
                  ] ?? id}
                </option>
              ))}
            </Select>
          </Field>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field label={t.orgPrimaryColor}>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={primary}
                  onChange={(e) => {
                    setPrimary(e.target.value)
                    setPreset('custom')
                  }}
                  className="h-10 w-12 cursor-pointer rounded border border-border bg-surface"
                  aria-label={t.orgPrimaryColor}
                />
                <Input
                  value={primary}
                  onChange={(e) => {
                    setPrimary(e.target.value)
                    setPreset('custom')
                  }}
                  dir="ltr"
                  className="ltr text-left font-mono"
                />
              </div>
            </Field>
            <Field label={t.orgAccentColor}>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={accent}
                  onChange={(e) => {
                    setAccent(e.target.value)
                    setPreset('custom')
                  }}
                  className="h-10 w-12 cursor-pointer rounded border border-border bg-surface"
                  aria-label={t.orgAccentColor}
                />
                <Input
                  value={accent}
                  onChange={(e) => {
                    setAccent(e.target.value)
                    setPreset('custom')
                  }}
                  dir="ltr"
                  className="ltr text-left font-mono"
                />
              </div>
            </Field>
          </div>
        </div>

        {/* Welcome line */}
        <Field label={t.orgWelcomeLine}>
          <Input
            value={welcome}
            onChange={(e) => setWelcome(e.target.value)}
            placeholder={t.orgWelcomeLinePlaceholder}
            maxLength={200}
          />
        </Field>

        {/* Login theme */}
        <div>
          <label className="mb-1 block text-sm font-medium text-text">
            {t.orgLoginTheme}
          </label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(
              [
                ['branded', t.orgLoginThemeBranded],
                ['lamp', t.orgLoginThemeLamp],
                ['cinematic', t.orgLoginThemeCinematic],
              ] as const
            ).map(([value, label]) => {
              const disabled = value === 'cinematic' && !canCinematic
              return (
                <label
                  key={value}
                  className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
                    loginTheme === value
                      ? 'border-accent bg-surface-muted font-bold text-text'
                      : 'border-border text-muted'
                  } ${disabled ? 'opacity-50' : ''}`}
                >
                  <input
                    type="radio"
                    name="login-theme"
                    value={value}
                    checked={loginTheme === value}
                    disabled={disabled}
                    onChange={() => setLoginTheme(value)}
                    className="accent-current"
                  />
                  {label}
                </label>
              )
            })}
          </div>
          <div className="mt-3">
            <LoginThemePreview
              theme={loginTheme}
              name={org.name}
              primary={primary}
              logo={previewLogo}
            />
            <a
              href={`/login?org=${org.slug}`}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-block text-sm font-medium text-accent underline"
            >
              {t.orgLoginThemePreview} ↗
            </a>
          </div>
        </div>

        {/* Signature */}
        <div>
          <Field label={t.orgSignatureUrl}>
            <Input
              value={signatureUrl}
              onChange={(e) => setSignatureUrl(e.target.value)}
              placeholder="https://…"
              dir="ltr"
              className="ltr text-left"
            />
          </Field>
          <Field label={t.orgSignatureName}>
            <Input
              value={signatureName}
              onChange={(e) => setSignatureName(e.target.value)}
              maxLength={100}
            />
          </Field>
          <p className="mt-1 text-xs text-muted">{t.orgSignatureHint}</p>
        </div>

        {/* Public links */}
        <div>
          <h3 className="mb-1 font-semibold text-text">
            {t.orgPublicLinksHeading}
          </h3>
          <p className="mb-3 text-xs text-muted">{t.orgPublicLinksHint}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {LINK_KEYS.map((key) => (
              <Field key={key} label={t[LINK_LABEL[key]] ?? key}>
                <Input
                  value={links[key] ?? ''}
                  onChange={(e) =>
                    setLinks((prev) => ({ ...prev, [key]: e.target.value }))
                  }
                  placeholder={
                    key === 'phone'
                      ? '01xxxxxxxxx'
                      : key === 'location'
                        ? ''
                        : 'https://…'
                  }
                  dir="ltr"
                  className="ltr text-left"
                />
              </Field>
            ))}
          </div>
          <div className="mt-3 rounded-xl border border-border bg-surface-muted p-3 text-sm">
            <span className="font-medium text-text">{t.orgLandingLink}: </span>
            <span className="ltr font-mono text-xs" dir="ltr">
              /o/{org.slug}
            </span>
            <Button
              type="button"
              variant="secondary"
              onClick={() => void copyLink()}
              className="ms-3"
            >
              {copied ? t.orgLandingCopied : t.orgLandingCopy}
            </Button>
          </div>
        </div>

        {/* Switches */}
        <div className="space-y-2">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-text">
            <input
              type="checkbox"
              checked={landingPublic}
              onChange={(e) => setLandingPublic(e.target.checked)}
              className="accent-current"
            />
            {t.orgLandingPublic}
          </label>
          {isSuperAdmin && (
            <label className="flex cursor-pointer items-center gap-2 text-sm text-text">
              <input
                type="checkbox"
                checked={brandOrg}
                onChange={(e) => setBrandOrg(e.target.checked)}
                className="accent-current"
              />
              Be Brand — {t.orgLoginThemeCinematic}
            </label>
          )}
        </div>

        {error && <ErrorBox message={error} />}
        <Button type="submit" disabled={saving}>
          {saving ? t.saving ?? t.save : t.save}
        </Button>
      </form>
    </Card>
  )
}
